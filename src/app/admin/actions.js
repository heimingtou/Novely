"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/server/auth/dal";
import { ApiError } from "@/server/http";
import { adminRequest } from "@/server/services/admin";

const ALLOWED_OPERATIONS = new Set([
  "overview",
  "systemStatus",
  "listUsers",
  "updateUserRole",
  "listNovels",
  "moderateNovel",
  "listReports",
  "resolveReport",
]);

const MUTATION_OPERATIONS = new Set(["updateUserRole", "moderateNovel", "resolveReport"]);

export async function adminAction(expectedAccountId, operation, target = null, input = {}) {
  try {
    if (!ALLOWED_OPERATIONS.has(operation)) {
      throw new ApiError(400, "BAD_REQUEST", "Thao tác quản trị không hợp lệ.");
    }
    const user = await getCurrentUser();
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    if (!Number.isSafeInteger(expectedAccountId) || expectedAccountId !== user.id) {
      throw new ApiError(409, "ACCOUNT_CHANGED", "Tài khoản đã thay đổi. Hãy tải lại trang.");
    }
    if (user.role !== "admin") {
      throw new ApiError(403, "FORBIDDEN", "Chỉ quản trị viên mới có quyền truy cập.");
    }

    const data = await adminRequest(operation, target, input);
    if (MUTATION_OPERATIONS.has(operation)) {
      revalidatePath("/admin");
      if (operation === "resolveReport") revalidatePath("/forum");
    }
    return { ok: true, data };
  } catch (error) {
    return {
      ok: false,
      status: error instanceof ApiError ? error.status : 503,
      code: error instanceof ApiError ? error.code : "BACKEND_UNAVAILABLE",
      error: error instanceof ApiError ? error.message : "Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.",
    };
  }
}
