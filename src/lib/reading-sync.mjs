// Pure, testable coordinator. No browser globals or network until start/queue.
export const readingPrefix = (accountId, novelId) => `novely:v2:${accountId == null ? "guest" : `user:${accountId}`}:novel:${novelId}`;
export const guestHistoryKey = "novely:v2:guest:library-history";
export const guestBooksKey = "novely:v2:guest:library-books";
export function normalizeGuestBooks(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(row => row && Number.isSafeInteger(row.id) && row.id > 0 && typeof row.slug === "string"
    && /^[a-z0-9-]+$/.test(row.slug) && typeof row.title === "string" && typeof row.author === "string")
    .map(row => ({ ...row, cover: typeof row.cover === "string" ? row.cover : "/CardStory.jpg", category: typeof row.category === "string" ? row.category : "",
      detailHref: `/novels/${row.slug}` }));
}
export function normalizeGuestHistory(value) {
  return normalizeGuestBooks(value).filter(row => typeof row.lastReadAt === "string" && Number.isFinite(Date.parse(row.lastReadAt)))
    .map(row => ({ ...row, progress: Number.isFinite(row.progress) ? Math.min(100, Math.max(0, row.progress)) : 0,
      resumeHref: Number.isSafeInteger(row.currentChapter) && row.currentChapter > 0 ? `/novels/${row.slug}/chapters/${row.currentChapter}` : null }));
}
const active = new Map(), flights = new Map();
export function createReadingSync({ accountId, novelId, read, write, delay = 1000 }) {
  let alive = false, generation = 0, pending, timer, version = null;
  let state = { ready: accountId == null, progress: null, paused: false, error: null };
  const initial = state, listeners = new Set();
  const emit = patch => { state = { ...state, ...patch }; for (const listener of listeners) listener(); };
  const current = gen => alive && generation === gen && active.get(novelId) === controller;
  const clear = () => { clearTimeout(timer); timer = undefined; pending = undefined; };
  async function refresh(gen, pause) {
    let result;
    try { result = await read(accountId, novelId); }
    catch { result = { ok: false, error: "Không truy vấn được tiến độ. Hãy tải lại trang." }; }
    if (!current(gen)) return;
    if (result.ok) { version = result.data?.version ?? null; emit({ ready: true, progress: result.data, paused: pause, error: pause ? state.error : null }); }
    else emit({ ready: true, paused: true, error: result.error });
  }
  async function send() {
    clearTimeout(timer); timer = undefined;
    const gen = generation;
    if (!current(gen) || !state.ready || state.paused || !pending || flights.has(novelId)) return;
    const measured = pending; pending = undefined;
    const request = Promise.resolve().then(() => write(accountId, novelId, { ...measured, expectedVersion: version }));
    flights.set(novelId, request);
    let result;
    try { result = await request; } catch { result = { ok: false, status: 503, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." }; }
    if (flights.get(novelId) === request) flights.delete(novelId);
    if (!current(gen)) return;
    if (result.ok) { version = result.data.version; emit({ progress: result.data }); }
    else {
      clear(); emit({ paused: true, error: result.error });
      // Read once to reconcile; never replay the failed or coalesced mutation.
      await refresh(gen, true); return;
    }
    if (pending) timer = setTimeout(send, delay);
  }
  const controller = {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot: () => state, serverSnapshot: () => initial,
    async start() {
      active.get(novelId)?.stop(); alive = true; const gen = ++generation; active.set(novelId, controller);
      if (accountId == null) return;
      await flights.get(novelId)?.catch(() => {});
      if (current(gen)) await refresh(gen, false);
    },
    stop() { alive = false; generation++; clear(); if (active.get(novelId) === controller) active.delete(novelId); },
    queue(measured) {
      if (accountId == null || !current(generation) || !state.ready || state.paused) return;
      pending = measured; clearTimeout(timer); timer = setTimeout(send, delay);
    },
    flush: send,
    pause() { clear(); emit({ paused: true }); },
    accountId, novelId,
  };
  return controller;
}
export function pauseReading(accountId, novelId) {
  for (const c of active.values()) if (c.accountId === accountId && (novelId == null || c.novelId === novelId)) c.pause();
}
