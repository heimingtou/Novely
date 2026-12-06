import test from "node:test";
import assert from "node:assert/strict";
import {
  clippingMetaKey,
  collectAccountClippings,
  countBookmarkStatuses,
  filterAndSortBookmarks,
  filterAndSortHistory,
  filterClippings,
  foldSearchText,
  splitCategories,
} from "../src/lib/library-model.mjs";
import { createTranslator } from "../src/lib/i18n/messages.mjs";

function makeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
  };
}

test("foldSearchText and splitCategories handle Vietnamese diacritics and category lists", () => {
  assert.equal(foldSearchText("Tiên Thần Vực · Đời Thường"), "tien than vuc · doi thuong");
  assert.deepEqual(splitCategories("Huyền Huyễn, Đời Thường, "), ["Huyền Huyễn", "Đời Thường"]);
  assert.deepEqual(splitCategories(""), []);
});

test("filterAndSortHistory searches diacritic-insensitively across titles, authors, and translated genres", () => {
  const en = createTranslator("en");
  const history = [
    { id: 1, title: "Thư Viện Ánh Trăng", author: "minhan", category: "Huyền Huyễn, Đời Thường", progress: 40, lastReadAt: "2026-12-01T10:00:00Z" },
    { id: 2, title: "Ánh Sáng Đêm", author: "Linh", category: "Trinh Thám", progress: 85, lastReadAt: "2026-12-03T10:00:00Z" },
    { id: 3, title: "Bình Minh", author: "An", category: "Ngôn Tình", progress: 15, lastReadAt: "2026-12-02T10:00:00Z" },
  ];

  assert.deepEqual(filterAndSortHistory(history, { query: "thu vien", translate: en }).map((n) => n.id), [1]);
  assert.deepEqual(filterAndSortHistory(history, { query: "Mystery", translate: en }).map((n) => n.id), [2]);
  assert.deepEqual(filterAndSortHistory(history, { sort: "recent" }).map((n) => n.id), [2, 3, 1]);
  assert.deepEqual(filterAndSortHistory(history, { sort: "progress" }).map((n) => n.id), [2, 1, 3]);
  assert.deepEqual(filterAndSortHistory(history, { sort: "title" }).map((n) => n.id), [2, 3, 1]);
});

test("countBookmarkStatuses and filterAndSortBookmarks filter status (including unknown) and sort correctly", () => {
  const books = [
    { id: 1, title: "Truyện C", author: "A", category: "Tiên Hiệp", readingStatus: "reading", latestChapter: 12, updatedAt: "2026-12-02T00:00:00Z" },
    { id: 2, title: "Truyện A", author: "B", category: "Đô Thị", readingStatus: "plan_to_read", latestChapter: 35, updatedAt: "2026-12-01T00:00:00Z" },
    { id: 3, title: "Truyện B", author: "C", category: "Hài Hước", readingStatus: null, latestChapter: 5, updatedAt: "2026-12-03T00:00:00Z" },
  ];

  assert.deepEqual(countBookmarkStatuses(books), {
    all: 3,
    plan_to_read: 1,
    reading: 1,
    completed: 0,
    dropped: 0,
    unknown: 1,
  });

  assert.deepEqual(filterAndSortBookmarks(books, { status: "unknown" }).map((b) => b.id), [3]);
  assert.deepEqual(filterAndSortBookmarks(books, { status: "reading" }).map((b) => b.id), [1]);
  assert.deepEqual(filterAndSortBookmarks(books, { sort: "chapters" }).map((b) => b.id), [2, 1, 3]);
  assert.deepEqual(filterAndSortBookmarks(books, { sort: "title" }).map((b) => b.id), [2, 3, 1]);
});

test("collectAccountClippings isolates accounts, resolves metadata/fallback, and handles blocked/malformed storage", () => {
  const guestKey = "novely:v2:guest:novel:1:chapter:10:annotations";
  const userKey = "novely:v2:user:5:novel:2:chapter:20:annotations";
  const storage = makeStorage({
    [guestKey]: JSON.stringify([
      { id: "c1", paragraphId: "p2", start: 0, end: 12, quote: "Ánh trăng bạc", note: "Ghi chú 1" },
      { id: "bad", paragraphId: "p1", start: 5, end: 2, quote: "invalid", note: "" },
    ]),
    [clippingMetaKey(null, 1, 10)]: JSON.stringify({
      novelSlug: "thu-vien-anh-trang",
      novelTitle: "Thư Viện Ánh Trăng",
      author: "minhan",
      chapterNumber: 1,
      chapterTitle: "Chương 1: Mở cửa",
    }),
    [userKey]: JSON.stringify([
      { id: "u1", paragraphId: "p1", start: 0, end: 10, quote: "User quote", note: "" },
    ]),
    "novely:v2:guest:novel:9:chapter:99:annotations": "{broken json",
  });

  const guestClippings = collectAccountClippings(storage, null);
  assert.equal(guestClippings.length, 1);
  assert.equal(guestClippings[0].novelTitle, "Thư Viện Ánh Trăng");
  assert.equal(guestClippings[0].jumpHref, "/novels/thu-vien-anh-trang/chapters/1#paragraph-p2");

  const userClippings = collectAccountClippings(storage, 5, [
    { id: 2, title: "Truyện User", author: "Tác giả U", detailHref: "/novels/truyen-user" },
  ]);
  assert.equal(userClippings.length, 1);
  assert.equal(userClippings[0].novelTitle, "Truyện User");
  assert.equal(userClippings[0].jumpHref, "/novels/truyen-user");
  assert.equal(filterClippings(guestClippings, "anh trang").length, 1);
  assert.equal(filterClippings(guestClippings, "khong co").length, 0);

  const blockedStorage = {
    get length() {
      throw new Error("Blocked");
    },
    key() {
      throw new Error("Blocked");
    },
    getItem() {
      throw new Error("Blocked");
    },
  };
  assert.deepEqual(collectAccountClippings(blockedStorage, null), []);
});
