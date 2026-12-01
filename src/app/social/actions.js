"use server";
import { getCurrentUser } from "@/server/auth/dal";
import { socialRequest } from "@/server/services/social";
import { ApiError } from "@/server/http";

const publicOperations = ["novelCount", "chapterCount", "comments", "reviews"];
const accountOperations = ["novelOwn", "chapterOwn", "novelLike", "novelUnlike", "chapterLike", "chapterUnlike", "createComment", "editComment", "deleteComment", "ownReview", "saveReview", "deleteReview", "view"];
export async function readSocial(operation, target, input = {}) {
  return result(async () => {
    if (!publicOperations.includes(operation)) throw new ApiError(400, "BAD_REQUEST", "Thao tác không hợp lệ.");
    return socialRequest(operation, target, input);
  });
}
export async function accountSocial(expectedAccountId, operation, target, input = {}) {
  return result(async () => {
    if (!accountOperations.includes(operation)) throw new ApiError(400, "BAD_REQUEST", "Thao tác không hợp lệ.");
    const user = await getCurrentUser();
    if (operation !== "view" && !user) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    if ((user?.id ?? null) !== expectedAccountId || (expectedAccountId !== null && !Number.isSafeInteger(expectedAccountId))) {
      throw new ApiError(409, "ACCOUNT_CHANGED", "Tài khoản đã thay đổi. Hãy tải lại trang.");
    }
    // Comparator only. No actor ID or role is sent to Express.
    return socialRequest(operation, target, input);
  });
}
async function result(work) {
  try { return { ok: true, data: await work() }; }
  catch (error) {
    return { ok: false, status: error instanceof ApiError ? error.status : 503,
      code: error instanceof ApiError ? error.code : "BACKEND_UNAVAILABLE",
      error: error instanceof ApiError ? error.message : "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." };
  }
}
