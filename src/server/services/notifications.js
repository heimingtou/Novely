import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";

function positiveBigIntId(value) {
  const raw = typeof value === "bigint" ? value.toString() : String(value ?? "").trim();
  if (!/^[1-9]\d*$/.test(raw) || raw.length > 19 || BigInt(raw) > 9223372036854775807n) {
    throw new ApiError(400, "VALIDATION_ERROR", "Mã thông báo không hợp lệ.");
  }
  return raw;
}

function positivePage(value = 1) {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new ApiError(400, "VALIDATION_ERROR", "Trang không hợp lệ.");
  }
  return value;
}

function positiveLimit(value = 20) {
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new ApiError(400, "VALIDATION_ERROR", "Giới hạn trang không hợp lệ.");
  }
  return value;
}

export async function notificationsRequest(operation, target, options = {}) {
  if (operation === "list") {
    const query = new URLSearchParams({
      page: String(positivePage(options.page ?? 1)),
      limit: String(positiveLimit(options.limit ?? 20)),
    });
    if (options.unreadOnly) query.set("unreadOnly", "1");
    return authUserRequest(`/notifications?${query}`, { session: true, withMeta: true });
  }
  if (operation === "markRead") {
    return authUserRequest(`/notifications/${positiveBigIntId(target)}/read`, {
      method: "PATCH",
      body: {},
      session: true,
    });
  }
  if (operation === "markAllRead") {
    return authUserRequest("/notifications/read-all", {
      method: "POST",
      body: {},
      session: true,
    });
  }
  if (operation === "delete") {
    return authUserRequest(`/notifications/${positiveBigIntId(target)}`, {
      method: "DELETE",
      body: {},
      session: true,
    });
  }
  throw new ApiError(400, "BAD_REQUEST", "Thao tác thông báo không hợp lệ.");
}
