"use server";

import { getCurrentUser } from "@/server/auth/dal";
import { libraryList, libraryRequest } from "@/server/services/library";
import { ApiError } from "@/server/http";

// expectedAccountId is a stale-request guard, NEVER the actor sent to Express.
async function asAccount(expectedAccountId, work) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    if (!Number.isSafeInteger(expectedAccountId) || expectedAccountId !== user.id) {
      throw new ApiError(409, "ACCOUNT_CHANGED", "Tài khoản đã thay đổi. Hãy tải lại trang.");
    }
    return { ok: true, data: await work() };
  } catch (error) {
    return { ok: false, status: error instanceof ApiError ? error.status : 503,
      code: error instanceof ApiError ? error.code : "BACKEND_UNAVAILABLE",
      error: error instanceof ApiError ? error.message : "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." };
  }
}
export async function loadLibrary(accountId, options = {}) {
  return asAccount(accountId, async () => {
    const [bookshelves, history] = await Promise.all([libraryList("bookshelves", options), libraryList("history", options.q === undefined ? {} : { q: options.q })]);
    return { bookshelves, history };
  });
}
export async function getBook(accountId, novelId) { return asAccount(accountId, () => libraryRequest("book", novelId)); }
export async function saveBook(accountId, novelId) { return asAccount(accountId, () => libraryRequest("save", novelId, {})); }
export async function updateReadingStatus(accountId, novelId, readingStatus) { return asAccount(accountId, () => libraryRequest("status", novelId, { readingStatus })); }
export async function removeBook(accountId, novelId) { return asAccount(accountId, () => libraryRequest("unsave", novelId)); }
export async function getProgress(accountId, novelId) { return asAccount(accountId, () => libraryRequest("progress", novelId)); }
export async function saveProgress(accountId, novelId, input) { return asAccount(accountId, () => libraryRequest("write", novelId, input)); }
export async function deleteProgress(accountId, novelId, expectedVersion) { return asAccount(accountId, () => libraryRequest("remove", novelId, { expectedVersion })); }
export async function clearHistory(accountId) { return asAccount(accountId, () => libraryRequest("clear")); }
