"use server";

import { getCurrentUser } from "@/server/auth/dal";
import { ApiError } from "@/server/http";
import { notificationsRequest } from "@/server/services/notifications";

async function asAccount(expectedAccountId, work) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    if (!Number.isSafeInteger(expectedAccountId) || expectedAccountId !== user.id) {
      throw new ApiError(409, "ACCOUNT_CHANGED", "Tài khoản đã thay đổi. Hãy tải lại trang.");
    }
    return { ok: true, data: await work() };
  } catch (error) {
    return {
      ok: false,
      status: error instanceof ApiError ? error.status : 503,
      code: error instanceof ApiError ? error.code : "BACKEND_UNAVAILABLE",
      error: error instanceof ApiError ? error.message : "Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.",
    };
  }
}

export async function getNotifications(expectedAccountId, options = {}) {
  return asAccount(expectedAccountId, () => notificationsRequest("list", null, options));
}

export async function markNotificationRead(expectedAccountId, id) {
  return asAccount(expectedAccountId, () => notificationsRequest("markRead", id));
}

export async function markAllNotificationsRead(expectedAccountId) {
  return asAccount(expectedAccountId, () => notificationsRequest("markAllRead"));
}

export async function deleteNotification(expectedAccountId, id) {
  return asAccount(expectedAccountId, () => notificationsRequest("delete", id));
}
