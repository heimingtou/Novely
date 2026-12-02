import { ApiError } from "../../shared/errors/api-error.js";

export function positiveId(value, name = "ID") {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)
    || !Number.isSafeInteger(Number(value)) || Number(value) > 2147483647) {
    throw new ApiError(400, "BAD_REQUEST", `${name} phải là số nguyên dương`);
  }
  return Number(value);
}
export function novelLocator(value) {
  if (/^\d+$/.test(value)) return { id: positiveId(value), slug: null };
  if (!/^[a-z0-9-]+$/.test(value)) throw new ApiError(400, "BAD_REQUEST", "Slug không hợp lệ");
  return { id: null, slug: value };
}
export function listInput(query) {
  const scalar = (name) => {
    if (query[name] !== undefined && typeof query[name] !== "string") throw new ApiError(400, "BAD_REQUEST", "Tham số không hợp lệ.");
    return query[name];
  };
  const page = Math.max(1, Number.parseInt(scalar("page") ?? "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(scalar("limit") ?? "20", 10) || 20));
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip) || !Number.isSafeInteger(skip + limit)) throw new ApiError(400, "BAD_REQUEST", "Trang không hợp lệ.");
  const status = scalar("status") || null;
  if (status && !["ongoing", "completed"].includes(status)) throw new ApiError(400, "BAD_REQUEST", "status phải là: ongoing, completed");
  const q = scalar("q")?.trim() || null;
  if (q?.length > 100) throw new ApiError(400, "BAD_REQUEST", "Từ khóa tối đa 100 ký tự.");
  const slugQuery = scalar("slugQuery") || null;
  const authorQuery = scalar("authorQuery") || null;
  for (const value of [slugQuery, authorQuery]) {
    if (value && (value.length > 100 || !/^[a-z0-9-]+$/.test(value))) {
      throw new ApiError(400, "BAD_REQUEST", "Từ khóa tìm kiếm không hợp lệ.");
    }
  }
  const sort = scalar("sort");
  return { page, limit, skip, status, genre: scalar("genre") || null,
    q: q?.replace(/[%_,()]/g, " ") ?? null,
    slugQuery, authorQuery,
    sort: ["latest", "newest", "popular", "title"].includes(sort) ? sort : "latest" };
}
