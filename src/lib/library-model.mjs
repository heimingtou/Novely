import { readingPrefix } from "./reading-sync.mjs";

export const READING_STATUSES = Object.freeze(["plan_to_read", "reading", "completed", "dropped"]);

export const READING_STATUS_LABELS = Object.freeze({
  plan_to_read: "Muốn đọc",
  reading: "Đang đọc",
  completed: "Hoàn thành",
  dropped: "Tạm ngưng",
  unknown: "Chưa phân loại",
});

export function foldSearchText(value = "") {
  return String(value)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, (char) => (char === "đ" ? "d" : "D"))
    .toLocaleLowerCase("vi");
}

export function splitCategories(category = "") {
  if (typeof category !== "string") return [];
  return category
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function matchesSearch(item, foldedQuery, translate) {
  if (!foldedQuery) return true;
  const categories = splitCategories(item?.category);
  const translatedCategories = translate ? categories.map((name) => translate(name)) : [];
  const haystack = foldSearchText([
    item?.title || "",
    item?.author || "",
    categories.join(" "),
    translatedCategories.join(" "),
  ].join(" "));
  return haystack.includes(foldedQuery);
}

function timestampValue(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

export function filterAndSortHistory(items, { query = "", sort = "recent", translate } = {}) {
  if (!Array.isArray(items)) return [];
  const foldedQuery = foldSearchText(query.trim());
  const filtered = items.filter((item) => matchesSearch(item, foldedQuery, translate));
  return [...filtered].sort((left, right) => {
    if (sort === "progress") {
      const diff = (right?.progress ?? 0) - (left?.progress ?? 0);
      if (diff !== 0) return diff;
    } else if (sort === "title") {
      const diff = String(left?.title || "").localeCompare(String(right?.title || ""), "vi");
      if (diff !== 0) return diff;
    }
    return timestampValue(right?.lastReadAt) - timestampValue(left?.lastReadAt);
  });
}

export function countBookmarkStatuses(items) {
  const counts = { all: 0, plan_to_read: 0, reading: 0, completed: 0, dropped: 0, unknown: 0 };
  if (!Array.isArray(items)) return counts;
  counts.all = items.length;
  for (const item of items) {
    const status = item?.readingStatus;
    if (status && READING_STATUSES.includes(status)) counts[status] += 1;
    else counts.unknown += 1;
  }
  return counts;
}

export function filterAndSortBookmarks(items, { query = "", status = "all", sort = "recent", translate } = {}) {
  if (!Array.isArray(items)) return [];
  const foldedQuery = foldSearchText(query.trim());
  const filtered = items.filter((item) => {
    if (status === "unknown") {
      if (item?.readingStatus != null) return false;
    } else if (status !== "all" && item?.readingStatus !== status) {
      return false;
    }
    return matchesSearch(item, foldedQuery, translate);
  });
  return [...filtered].sort((left, right) => {
    if (sort === "chapters") {
      const diff = (right?.latestChapter ?? 0) - (left?.latestChapter ?? 0);
      if (diff !== 0) return diff;
    } else if (sort === "title") {
      const diff = String(left?.title || "").localeCompare(String(right?.title || ""), "vi");
      if (diff !== 0) return diff;
    }
    return timestampValue(right?.updatedAt || right?.savedAt) - timestampValue(left?.updatedAt || left?.savedAt);
  });
}

export function clippingMetaKey(accountId, novelId, chapterId) {
  return `${readingPrefix(accountId, novelId)}:chapter:${chapterId}:meta`;
}

const ANNOTATIONS_KEY_RE = /^novely:v2:(?:guest|user:\d+):novel:(\d+):chapter:(\d+):annotations$/;
const SLUG_PATH_RE = /^\/novels\/([a-z0-9-]+)$/;

function readStorageKeys(storage) {
  if (typeof storage.length === "number" && typeof storage.key === "function") {
    const keys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (typeof key === "string") keys.push(key);
    }
    return keys;
  }
  return Object.keys(storage);
}

export function collectAccountClippings(storage, accountId, knownNovels = []) {
  if (!storage || typeof storage.getItem !== "function") return [];
  const scopePrefix = `novely:v2:${accountId == null ? "guest" : `user:${accountId}`}:novel:`;
  const novelsById = new Map();
  for (const novel of Array.isArray(knownNovels) ? knownNovels : []) {
    if (Number.isSafeInteger(novel?.id) && novel.id > 0 && !novelsById.has(novel.id)) {
      novelsById.set(novel.id, novel);
    }
  }

  let keys;
  try {
    keys = readStorageKeys(storage);
  } catch {
    return [];
  }

  const clippings = [];
  for (const key of keys) {
    if (!key.startsWith(scopePrefix)) continue;
    const match = key.match(ANNOTATIONS_KEY_RE);
    if (!match) continue;

    const novelId = Number(match[1]);
    const chapterId = Number(match[2]);
    let parsed;
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!Array.isArray(parsed) || parsed.length === 0) continue;

    let meta = null;
    try {
      const rawMeta = storage.getItem(clippingMetaKey(accountId, novelId, chapterId));
      const parsedMeta = rawMeta ? JSON.parse(rawMeta) : null;
      if (parsedMeta && typeof parsedMeta === "object" && !Array.isArray(parsedMeta)) meta = parsedMeta;
    } catch {
      meta = null;
    }

    const fallback = novelsById.get(novelId) || null;
    const fallbackSlug = typeof fallback?.detailHref === "string"
      ? fallback.detailHref.match(SLUG_PATH_RE)?.[1] || ""
      : "";
    const novelSlug = typeof meta?.novelSlug === "string" && /^[a-z0-9-]+$/.test(meta.novelSlug)
      ? meta.novelSlug
      : fallbackSlug;
    const novelTitle = typeof meta?.novelTitle === "string" && meta.novelTitle.trim()
      ? meta.novelTitle.trim()
      : (typeof fallback?.title === "string" ? fallback.title : "");
    const author = typeof meta?.author === "string" && meta.author.trim()
      ? meta.author.trim()
      : (typeof fallback?.author === "string" ? fallback.author : "");
    const chapterNumber = Number.isInteger(meta?.chapterNumber) && meta.chapterNumber > 0
      ? meta.chapterNumber
      : null;
    const chapterTitle = typeof meta?.chapterTitle === "string" ? meta.chapterTitle.trim() : "";

    for (const item of parsed) {
      if (!item || typeof item !== "object"
        || typeof item.id !== "string" || !item.id
        || typeof item.paragraphId !== "string" || !item.paragraphId
        || typeof item.quote !== "string" || !item.quote.trim()
        || !Number.isInteger(item.start) || !Number.isInteger(item.end)
        || item.start < 0 || item.start >= item.end) {
        continue;
      }
      const jumpHref = novelSlug && chapterNumber
        ? `/novels/${novelSlug}/chapters/${chapterNumber}#paragraph-${item.paragraphId}`
        : novelSlug
          ? `/novels/${novelSlug}`
          : null;
      clippings.push({
        storageKey: key,
        id: item.id,
        novelId,
        chapterId,
        novelTitle,
        novelSlug,
        author,
        chapterNumber,
        chapterTitle,
        paragraphId: item.paragraphId,
        quote: item.quote.slice(0, 2000),
        note: typeof item.note === "string" ? item.note.slice(0, 1000) : "",
        jumpHref,
      });
    }
  }

  return clippings.sort((left, right) =>
    left.novelId - right.novelId
    || (left.chapterNumber ?? left.chapterId) - (right.chapterNumber ?? right.chapterId)
    || left.paragraphId.localeCompare(right.paragraphId));
}

export function filterClippings(clippings, query = "") {
  if (!Array.isArray(clippings)) return [];
  const foldedQuery = foldSearchText(query.trim());
  if (!foldedQuery) return clippings;
  return clippings.filter((item) => foldSearchText([
    item?.quote || "",
    item?.note || "",
    item?.novelTitle || "",
    item?.chapterTitle || "",
    item?.author || "",
  ].join(" ")).includes(foldedQuery));
}
