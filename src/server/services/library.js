import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";

function segment(id) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw new ApiError(400, "BAD_ID", "ID không hợp lệ.");
  return String(id);
}
export async function libraryList(kind, options = {}) {
  if (!["bookshelves", "history"].includes(kind)) throw new ApiError(400, "BAD_REQUEST", "Danh sách không hợp lệ.");
  if (Object.keys(options).some(k => !["q", "readingStatus"].includes(k))) throw new ApiError(400, "BAD_REQUEST", "Bộ lọc không hợp lệ.");
  const rows = new Map();
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ page: String(page), limit: "100" });
    for (const [key, value] of Object.entries(options)) if (value !== undefined) query.set(key, value);
    const envelope = await authUserRequest(`${kind === "bookshelves" ? "/library/bookshelves" : "/reading/history"}?${query}`, { withMeta: true });
    for (const item of envelope.data) rows.set(item.novel.novelId, item);
    if (page >= envelope.meta.totalPages || !envelope.data.length) break;
  }
  return [...rows.values()];
}
export async function libraryRequest(operation, novelId, body) {
  const paths = {
    book: ["GET", "/library/bookshelves/"], save: ["PUT", "/library/bookshelves/"],
    status: ["PATCH", "/library/bookshelves/"], unsave: ["DELETE", "/library/bookshelves/"],
    progress: ["GET", "/reading/progress/"], write: ["PUT", "/reading/progress/"], remove: ["DELETE", "/reading/progress/"],
    clear: ["DELETE", "/reading/history"],
  };
  const entry = paths[operation];
  if (!entry) throw new ApiError(400, "BAD_REQUEST", "Thao tác không hợp lệ.");
  return authUserRequest(entry[1] + (operation === "clear" ? "" : segment(novelId)), { method: entry[0], body });
}
