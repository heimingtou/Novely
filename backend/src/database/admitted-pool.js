// One pg pool, not a second scheduler. pg itself gates every new connection
// through onConnect before adapter-pg can lease it.
export const ADMISSION_TIMEOUT_MS = 6_000;
// TCP/TLS (5s) + bounded admission (6s) + 1s headroom, not SQL execution time.
export const ACQUISITION_MAX_WAIT_MS = 12_000;
const clients = new WeakMap();
export const acquisitionMaxWait = client => clients.has(client) ? ACQUISITION_MAX_WAIT_MS : 2_000;
export const admissionReady = client => clients.get(client)?.ready() ?? true;
export const bindAdmission = (client, state) => clients.set(client, state);

export function createAdmittedPool(Pool, options, admit) {
  if (typeof admit !== 'function' || !Number.isInteger(options.max) || options.max < 1 || options.max > 5) throw new TypeError('Invalid admitted pool configuration');
  const admitted = new Set();
  let initializing;
  const pool = new Pool({ ...options, min: options.max, async onConnect(client) {
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(() => admit(client)),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Database admission deadline exceeded')), ADMISSION_TIMEOUT_MS); }),
      ]);
      admitted.add(client);
    } finally { clearTimeout(timer); }
    // On rejection pg-pool destroys the socket; it is never leased to Prisma.
  } });
  pool.on('remove', client => admitted.delete(client));
  // remove can arrive only after socket.end's callback. Invalidate at release /
  // idle error too, so readiness never counts a dying connection as capacity.
  pool.on('release', (error, client) => { if (error) admitted.delete(client); });
  pool.on('error', (_error, client) => admitted.delete(client));
  const ready = () => !pool.ending && admitted.size === options.max && pool.totalCount === options.max;
  return {
    pool,
    ready,
    initialize() {
      if (ready()) return Promise.resolve();
      return initializing ??= (async () => {
        // Hold leases until all settle: releasing one early could reuse the same
        // connection five times instead of actually admitting five sockets.
        const results = await Promise.allSettled(Array.from({ length: options.max }, () => pool.connect()));
        for (const result of results) if (result.status === 'fulfilled') result.value.release();
        if (results.some(r => r.status === 'rejected') || !ready()) throw new Error('Database pool admission incomplete');
      })().finally(() => { initializing = undefined; });
    },
  };
}
