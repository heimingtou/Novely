import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";

function positiveIntId(value, label = "Mã định danh") {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) {
    throw new ApiError(400, "VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
  return value;
}

function positiveBigIntId(value, label = "Mã báo cáo") {
  const raw = typeof value === "bigint" ? value.toString() : String(value ?? "").trim();
  if (!/^[1-9]\d*$/.test(raw) || raw.length > 19 || BigInt(raw) > 9223372036854775807n) {
    throw new ApiError(400, "VALIDATION_ERROR", `${label} không hợp lệ.`);
  }
  return raw;
}

function pagingParams(options = {}, extra = {}) {
  const page = Number.isInteger(options.page) && options.page >= 1 ? options.page : 1;
  const limit = Number.isInteger(options.limit) && options.limit >= 1 && options.limit <= 100 ? options.limit : 20;
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  return query;
}

export async function adminRequest(operation, target, input = {}) {
  if (operation === "overview") {
    const days = Number.isInteger(input.days) && input.days >= 7 && input.days <= 90 ? input.days : 30;
    return authUserRequest(`/admin/analytics/overview?days=${days}`, { session: true });
  }
  if (operation === "systemStatus") {
    return authUserRequest("/admin/system/status", { session: true });
  }
  if (operation === "listUsers") {
    const role = ["all", "reader", "author", "admin"].includes(input.role) ? input.role : "all";
    const q = typeof input.q === "string" ? input.q.trim().slice(0, 100) : "";
    const query = pagingParams(input, { role, q });
    return authUserRequest(`/admin/users?${query}`, { session: true, withMeta: true });
  }
  if (operation === "updateUserRole") {
    if (!["reader", "author", "admin"].includes(input.role)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Vai trò không hợp lệ.");
    }
    const id = positiveIntId(target, "Mã người dùng");
    return authUserRequest(`/admin/users/${id}/role`, {
      method: "PATCH",
      body: { role: input.role },
      session: true,
    });
  }
  if (operation === "listNovels") {
    const published = ["all", "true", "false"].includes(input.published) ? input.published : "all";
    const q = typeof input.q === "string" ? input.q.trim().slice(0, 100) : "";
    const query = pagingParams(input, { published, q });
    return authUserRequest(`/admin/novels?${query}`, { session: true, withMeta: true });
  }
  if (operation === "moderateNovel") {
    if (!["publish", "unpublish"].includes(input.action)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Thao tác kiểm duyệt không hợp lệ.");
    }
    const id = positiveIntId(target, "Mã truyện");
    return authUserRequest(`/admin/novels/${id}/moderation`, {
      method: "PATCH",
      body: { action: input.action },
      session: true,
    });
  }
  if (operation === "listReports") {
    const status = ["all", "pending", "resolved", "dismissed"].includes(input.status) ? input.status : "all";
    const query = pagingParams(input, { status });
    return authUserRequest(`/admin/reports?${query}`, { session: true, withMeta: true });
  }
  if (operation === "resolveReport") {
    if (!["resolved", "dismissed"].includes(input.status)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Trạng thái báo cáo không hợp lệ.");
    }
    const id = positiveBigIntId(target, "Mã báo cáo");
    return authUserRequest(`/admin/reports/${id}`, {
      method: "PATCH",
      body: { status: input.status, hidePost: Boolean(input.hidePost) },
      session: true,
    });
  }
  throw new ApiError(400, "BAD_REQUEST", "Thao tác quản trị không hợp lệ.");
}
