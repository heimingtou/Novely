// One pg pool, not a second scheduler. pg itself gates every new connection
// through onConnect before adapter-pg can lease it.
export const ADMISSION_TIMEOUT_MS = 6_000;
// TCP/TLS (5s) + bounded admission (6s) + 1s headroom, not SQL execution time.
export const ACQUISITION_MAX_WAIT_MS = 12_000;
const clients = new WeakMap();
function incomplete(cause) {
  const error = new Error('Database pool admission incomplete', {cause});
  error.code = 'DATABASE_ADMISSION_FAILED';
  return error;
}
export const acquisitionMaxWait = client => clients.has(client) ? ACQUISITION_MAX_WAIT_MS : 2_000;
export const admissionReady = client => clients.get(client)?.ready() ?? true;
export const bindAdmission = (client, state) => clients.set(client, state);

export function createAdmittedPool(Pool, options, admit) {
  if (typeof admit !== 'function' || !Number.isInteger(options.max) || options.max < 1 || options.max > 5) throw new TypeError('Invalid admitted pool configuration');
  const admitted = new Set();
  let initializing, initializationDeadline;
  const pool = new Pool({ ...options, min: options.max, async onConnect(client) {
    const started=performance.now();
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(() => admit(client)),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Database admission deadline exceeded')),
          Math.min(ADMISSION_TIMEOUT_MS, Math.max(0, (initializationDeadline ?? Infinity) - Date.now()))); }),
      ]);
      admitted.add(client);
    } catch(error) {
      error.admissionElapsedMs=Math.round(performance.now()-started);
      throw error;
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
        const deadline = Date.now() + ACQUISITION_MAX_WAIT_MS;
        initializationDeadline = deadline;
        while (!ready()) {
          if (pool.ending || Date.now() >= deadline) throw incomplete();
          const held = [];
          try {
            // pg prefers idle sockets. Drain ONLY idle leases momentarily so
            // missing sockets enter newClient directly, without a queued 5s
            // checkout timer surviving into their (bounded 6s) admission.
            while (pool.idleCount) {
              const leases = await Promise.allSettled(Array.from({length:pool.idleCount},()=>pool.connect()));
              held.push(...leases.filter(r=>r.status==='fulfilled').map(r=>r.value));
              const failed=leases.find(r=>r.status==='rejected');if(failed)throw incomplete(failed.reason);
            }
            const missing = Math.max(0, options.max - pool.totalCount);
            const opening = Array.from({length:missing},()=>pool.connect().then(c=>c.release()));
            // Healthy connections are available during admission. Never borrow
            // busy transaction leases or hold four healthy sockets for seconds.
            held.splice(0).forEach(c=>c.release());
            const results=await Promise.allSettled(opening),failed=results.find(r=>r.status==='rejected');
            if(failed)throw incomplete(failed.reason);
            // A connection already opening through adapter-pg may not belong to
            // this repair. Wait within the SAME budget; no query/mutation retry.
            if(!ready())await new Promise(resolve=>setTimeout(resolve,Math.min(25,Math.max(0,deadline-Date.now()))));
          } finally { held.forEach(c=>c.release()); }
        }
      })().finally(() => { initializing = undefined; initializationDeadline = undefined; });
    },
  };
}
