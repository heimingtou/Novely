import "server-only";
import { cache } from "react";
import { authUserRequest } from "@/server/backend-auth-user";
import { badRequest } from "@/server/http";

export const NOVEL_STATUSES = ["ongoing", "completed"];

export function toSearchSlug(value = "") {
  return String(value).normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, letter => letter === "đ" ? "d" : "D")
    .toLocaleLowerCase("vi").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// Preserve the legacy inclusive range while Express uses page/limit (max 100).
export async function listNovels({ from = 0, to = 19, status, genre, q, slugQuery, authorQuery, sort = "latest" } = {}) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to < from) {
    throw badRequest("Phân trang không hợp lệ");
  }
  const limit = Math.min(100, to - from + 1);
  const firstPage = Math.floor(from / limit) + 1;
  const offset = from % limit;
  const items = [];
  let total = 0, authors;
  for (let page = firstPage; ; page += 1) {
    const query = new URLSearchParams({ page: String(page), limit: String(limit), sort });
    for (const [key, value] of Object.entries({ status, genre, q, slugQuery, authorQuery })) {
      if (value) query.set(key, value);
    }
    const result = await authUserRequest(`/novels?${query}`, { session: false, withMeta: true });
    total = result.meta.total;
    authors = result.meta.authors;
    items.push(...result.data);
    if (items.length >= offset + to - from + 1 || page * limit >= total || !result.data.length) break;
  }
  return { items: items.slice(offset, offset + to - from + 1), total, ...(authors ? { authors } : {}) };
}

export const getNovel = cache(async (idOrSlug) => {
  if (!/^[a-z0-9-]+$/.test(String(idOrSlug))) throw badRequest("Slug không hợp lệ");
  return authUserRequest(`/novels/${encodeURIComponent(idOrSlug)}`, { session: false });
});
