"use client";
import { useEffect, useRef, useState } from "react";
import { useLocalStorageState } from "@/lib/useLocalStorageState";
import { guestHistoryKey, guestBooksKey, normalizeGuestBooks, normalizeGuestHistory } from "@/lib/reading-sync.mjs";
import { subscribeReading, subscribeAccount, notifyReading, clearLocalPosition } from "@/lib/reading-client";
import { loadLibrary, removeBook, deleteProgress, clearHistory } from "./actions";
const empty = [];
const view = novel => ({ id: novel.novelId, title: novel.title, author: novel.author.username,
  cover: novel.coverUrl, category: novel.genres.map(g => g.name).join(", "), totalChapters: novel.publishedChapterCount,
  latestChapter: novel.publishedChapterCount, detailHref: novel.detailHref });
export function useLibrary(accountId) {
  const [localHistory, setLocalHistory, ready] = useLocalStorageState(guestHistoryKey, empty, normalizeGuestHistory);
  const [localBooks, setLocalBooks] = useLocalStorageState(guestBooksKey, empty, normalizeGuestBooks);
  const [state, setState] = useState({ history: [], books: [], pending: accountId != null, error: "" });
  const generation = useRef(0);
  const loadVersion = useRef(0);
  useEffect(() => {
    if (accountId == null) return;
    let alive = true;
    const load = async () => {
      const gen = generation.current, sequence = ++loadVersion.current;
      let result;
      try { result = await loadLibrary(accountId); }
      catch { result = { ok: false, error: "Không truy vấn được tiến độ. Hãy tải lại trang." }; }
      if (!alive || gen !== generation.current || sequence !== loadVersion.current) return;
      if (!result.ok) { setState({ history: [], books: [], pending: false, error: result.error }); return; }
      setState({ pending: false, error: "", books: result.data.bookshelves.map(item => ({ ...view(item.novel), readingStatus: item.readingStatus, savedAt: item.savedAt })),
        history: result.data.history.map(item => ({ ...view(item.novel), currentChapter: item.position.chapterNumber,
          progress: Math.round(item.position.progress * 100), lastReadAt: item.position.lastReadAt, resumeHref: item.position.resumeHref,
          version: item.position.version })) });
    };
    load();
    const unsubscribe = subscribeReading(message => { if (message?.accountId === accountId && message.type !== "clear") load(); });
    const account = subscribeAccount(accountId, () => { generation.current++; setState({ history: [], books: [], pending: true, error: "" }); });
    window.addEventListener("focus", load);
    return () => { alive = false; generation.current = -1; unsubscribe(); account(); window.removeEventListener("focus", load); };
  }, [accountId]);
  async function remove(id, history) {
    const gen = generation.current;
    const rows = history ? state.history : state.books;
    if (accountId == null) {
      if (history) { clearLocalPosition(null, id); setLocalHistory(current => current.filter(row => row.id !== id)); }
      else setLocalBooks(current => current.filter(row => row.id !== id));
      return;
    }
    if (history) notifyReading(accountId, id, "clear");
    let result;
    try { result = history ? await deleteProgress(accountId, id, rows.find(row => row.id === id)?.version) : await removeBook(accountId, id); }
    catch { result = { ok: false, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." }; }
    if (gen !== generation.current) return;
    if (!result.ok) { setState(current => ({ ...current, error: result.error })); return; }
    loadVersion.current++;
    if (history) clearLocalPosition(accountId, id);
    setState(current => ({ ...current, [history ? "history" : "books"]: current[history ? "history" : "books"].filter(row => row.id !== id) }));
    notifyReading(accountId, id, "library");
  }
  async function clear() {
    const gen = generation.current;
    if (accountId == null) { for (const row of localHistory) clearLocalPosition(null, row.id); setLocalHistory([]); return; }
    notifyReading(accountId, null, "clear");
    let result;
    try { result = await clearHistory(accountId); }
    catch { result = { ok: false, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." }; }
    if (gen !== generation.current) return;
    if (!result.ok) { setState(current => ({ ...current, error: result.error })); return; }
    loadVersion.current++;
    for (const row of state.history) clearLocalPosition(accountId, row.id);
    setState(current => ({ ...current, history: [] })); notifyReading(accountId, null, "library");
  }
  return { historyList: accountId == null ? ready ? localHistory : empty : state.history,
    bookmarkList: accountId == null ? ready ? localBooks : empty : state.books,
    pending: state.pending, error: state.error, remove, clear };
}
