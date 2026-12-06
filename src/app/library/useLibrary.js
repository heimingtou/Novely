"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocalStorageState, updateLocalStorageState } from "@/lib/useLocalStorageState";
import { guestHistoryKey, guestBooksKey, normalizeGuestBooks, normalizeGuestHistory } from "@/lib/reading-sync.mjs";
import { collectAccountClippings, READING_STATUSES } from "@/lib/library-model.mjs";
import { subscribeReading, subscribeAccount, notifyReading, clearLocalPosition } from "@/lib/reading-client";
import { loadLibrary, removeBook, deleteProgress, clearHistory, updateReadingStatus } from "./actions";

const empty = [];
const serverSnapshot = () => "";
const view = (novel) => ({
  id: novel.novelId,
  title: novel.title,
  author: novel.author.username,
  cover: novel.coverUrl,
  category: novel.genres.map((g) => g.name).join(", "),
  totalChapters: novel.publishedChapterCount,
  latestChapter: novel.publishedChapterCount,
  detailHref: novel.detailHref,
});

function subscribeClippingStorage(listener) {
  window.addEventListener("storage", listener);
  window.addEventListener("novely-local-storage-change", listener);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("novely-local-storage-change", listener);
    window.removeEventListener("focus", listener);
  };
}

function readClippingsFingerprint(accountId) {
  try {
    const scopePrefix = `novely:v2:${accountId == null ? "guest" : `user:${accountId}`}:novel:`;
    const parts = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (typeof key === "string" && key.startsWith(scopePrefix) && (key.endsWith(":annotations") || key.endsWith(":meta"))) {
        parts.push(`${key}=${window.localStorage.getItem(key) || ""}`);
      }
    }
    return parts.sort().join("|");
  } catch {
    return "";
  }
}

export function useLibrary(accountId) {
  const [localHistory, setLocalHistory, ready] = useLocalStorageState(guestHistoryKey, empty, normalizeGuestHistory);
  const [localBooks, setLocalBooks] = useLocalStorageState(guestBooksKey, empty, normalizeGuestBooks);
  const [state, setState] = useState({ history: [], books: [], pending: accountId != null, error: "" });
  const [updatingStatusId, setUpdatingStatusId] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const generation = useRef(0);
  const loadVersion = useRef(0);
  const aliveRef = useRef(true);

  const getClippingsSnapshot = useCallback(() => readClippingsFingerprint(accountId), [accountId]);
  const clippingsFingerprint = useSyncExternalStore(subscribeClippingStorage, getClippingsSnapshot, serverSnapshot);

  useEffect(() => {
    aliveRef.current = true;
    generation.current = 0;
    if (accountId == null) return () => { aliveRef.current = false; generation.current = -1; };
    let alive = true;
    const load = async () => {
      const gen = generation.current;
      const sequence = ++loadVersion.current;
      let result;
      try {
        result = await loadLibrary(accountId);
      } catch {
        result = { ok: false, error: "Không truy vấn được tiến độ. Hãy tải lại trang." };
      }
      if (!alive || !aliveRef.current || gen !== generation.current || sequence !== loadVersion.current) return;
      if (!result.ok) {
        setState((current) => ({ ...current, pending: false, error: result.error }));
        return;
      }
      setState({
        pending: false,
        error: "",
        books: result.data.bookshelves.map((item) => ({
          ...view(item.novel),
          readingStatus: item.readingStatus,
          savedAt: item.savedAt,
          updatedAt: item.updatedAt,
        })),
        history: result.data.history.map((item) => ({
          ...view(item.novel),
          currentChapter: item.position.chapterNumber,
          progress: Math.round(item.position.progress * 100),
          lastReadAt: item.position.lastReadAt,
          resumeHref: item.position.resumeHref,
          version: item.position.version,
        })),
      });
    };
    load();
    const unsubscribe = subscribeReading((message) => {
      if (message?.accountId === accountId && message.type !== "clear") load();
    });
    const account = subscribeAccount(accountId, () => {
      generation.current++;
      setState({ history: [], books: [], pending: true, error: "" });
    });
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      aliveRef.current = false;
      generation.current = -1;
      unsubscribe();
      account();
      window.removeEventListener("focus", load);
    };
  }, [accountId, refreshNonce]);

  const historyList = accountId == null ? (ready ? localHistory : empty) : state.history;
  const bookmarkList = accountId == null ? (ready ? localBooks : empty) : state.books;

  const clippings = useMemo(() => {
    if (!clippingsFingerprint) return empty;
    try {
      return collectAccountClippings(window.localStorage, accountId, [...historyList, ...bookmarkList]);
    } catch {
      return empty;
    }
  }, [clippingsFingerprint, accountId, historyList, bookmarkList]);

  async function remove(id, history) {
    const gen = generation.current;
    const rows = history ? state.history : state.books;
    if (accountId == null) {
      if (history) {
        clearLocalPosition(null, id);
        setLocalHistory((current) => current.filter((row) => row.id !== id));
      } else {
        setLocalBooks((current) => current.filter((row) => row.id !== id));
      }
      return { ok: true };
    }
    if (history) notifyReading(accountId, id, "clear");
    let result;
    try {
      result = history
        ? await deleteProgress(accountId, id, rows.find((row) => row.id === id)?.version)
        : await removeBook(accountId, id);
    } catch {
      result = { ok: false, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." };
    }
    if (gen !== generation.current) return { ok: false };
    if (!result.ok) {
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: result.error };
    }
    loadVersion.current++;
    if (history) clearLocalPosition(accountId, id);
    setState((current) => ({
      ...current,
      [history ? "history" : "books"]: current[history ? "history" : "books"].filter((row) => row.id !== id),
    }));
    notifyReading(accountId, id, "library");
    return { ok: true };
  }

  async function clear() {
    const gen = generation.current;
    if (accountId == null) {
      for (const row of localHistory) clearLocalPosition(null, row.id);
      setLocalHistory([]);
      return { ok: true };
    }
    notifyReading(accountId, null, "clear");
    let result;
    try {
      result = await clearHistory(accountId);
    } catch {
      result = { ok: false, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." };
    }
    if (gen !== generation.current) return { ok: false };
    if (!result.ok) {
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: result.error };
    }
    loadVersion.current++;
    for (const row of state.history) clearLocalPosition(accountId, row.id);
    setState((current) => ({ ...current, history: [] }));
    notifyReading(accountId, null, "library");
    return { ok: true };
  }

  async function updateStatus(novelId, nextStatus) {
    const normalized = READING_STATUSES.includes(nextStatus) ? nextStatus : null;
    if (accountId == null) {
      const now = new Date().toISOString();
      setLocalBooks((current) => current.map((row) => (row.id === novelId ? { ...row, readingStatus: normalized, updatedAt: now } : row)));
      return { ok: true };
    }
    const gen = generation.current;
    setUpdatingStatusId(novelId);
    let result;
    try {
      result = await updateReadingStatus(accountId, novelId, normalized);
    } catch {
      result = { ok: false, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." };
    } finally {
      if (aliveRef.current) setUpdatingStatusId((current) => (current === novelId ? null : current));
    }
    if (gen !== generation.current) return { ok: false };
    if (!result.ok) {
      setState((current) => ({ ...current, error: result.error }));
      return { ok: false, error: result.error };
    }
    loadVersion.current++;
    const updatedAt = result.data?.updatedAt || new Date().toISOString();
    setState((current) => ({
      ...current,
      books: current.books.map((row) => (
        row.id === novelId
          ? { ...row, readingStatus: result.data?.readingStatus ?? normalized, updatedAt }
          : row
      )),
    }));
    notifyReading(accountId, novelId, "library");
    return { ok: true };
  }

  function removeClipping(storageKey, clippingId) {
    updateLocalStorageState(
      storageKey,
      (current) => current.filter((item) => item?.id !== clippingId),
      empty,
      (value) => (Array.isArray(value) ? value : empty),
    );
  }

  function updateClippingNote(storageKey, clippingId, nextNote) {
    const trimmed = String(nextNote || "").slice(0, 1000);
    updateLocalStorageState(
      storageKey,
      (current) => current.map((item) => (item?.id === clippingId ? { ...item, note: trimmed } : item)),
      empty,
      (value) => (Array.isArray(value) ? value : empty),
    );
  }

  function reload() {
    setState((current) => ({ ...current, pending: true, error: "" }));
    setRefreshNonce((current) => current + 1);
  }

  return {
    historyList,
    bookmarkList,
    clippings,
    pending: state.pending,
    error: state.error,
    updatingStatusId,
    reload,
    remove,
    clear,
    updateStatus,
    removeClipping,
    updateClippingNote,
  };
}
