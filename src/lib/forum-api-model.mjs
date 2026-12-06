export const FORUM_REACTION_TYPES = ["like", "love", "wow"];

const BIGINT_PATTERN = /^[1-9]\d*$/;
const MAX_BIGINT = 9223372036854775807n;
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function forumBigIntId(value, label = "Mã bài viết") {
  if (typeof value !== "string" || !BIGINT_PATTERN.test(value) || value.length > 19 || BigInt(value) > MAX_BIGINT) {
    throw new Error(`${label} không hợp lệ.`);
  }
  return value;
}

export function forumNovelId(value) {
  if (value === null || value === undefined || value === "") return null;
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) {
    throw new Error("Truyện được chọn không hợp lệ.");
  }
  return value;
}

export function forumCategorySlug(value) {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean || clean.length > 64 || !SLUG_PATTERN.test(clean)) {
    throw new Error("Chọn một chủ đề hợp lệ.");
  }
  return clean;
}

export function forumBoundedText(value, max, emptyMessage, lengthMessage) {
  if (typeof value !== "string") throw new Error(emptyMessage);
  const text = value.trim();
  const len = [...text].length;
  if (!len) throw new Error(emptyMessage);
  if (len > max) throw new Error(lengthMessage);
  return text;
}

export function forumPostInput(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Dữ liệu bài viết không hợp lệ.");
  }
  return {
    category: forumCategorySlug(input.category),
    novelId: forumNovelId(input.novelId ?? null),
    title: forumBoundedText(input.title, 150, "Nhập tiêu đề bài viết.", "Tiêu đề tối đa 150 ký tự."),
    content: forumBoundedText(input.content, 5000, "Nhập nội dung bài viết.", "Nội dung tối đa 5.000 ký tự."),
    spoiler: input.spoiler === true,
  };
}

export function forumCommentInput(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Dữ liệu bình luận không hợp lệ.");
  }
  return {
    content: forumBoundedText(input.content, 2000, "Vui lòng nhập nội dung bình luận.", "Bình luận tối đa 2.000 ký tự."),
    parentId: input.parentId == null || input.parentId === "" ? null : forumBigIntId(input.parentId, "Mã bình luận gốc"),
    spoiler: input.spoiler === true,
  };
}

export function forumReportInput(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Dữ liệu báo cáo không hợp lệ.");
  }
  return {
    reason: forumBoundedText(input.reason, 2000, "Vui lòng nhập lý do báo cáo.", "Lý do báo cáo tối đa 2.000 ký tự."),
  };
}

export function forumReactionType(value = "like") {
  const type = typeof value === "string" ? value.trim() : "";
  if (!FORUM_REACTION_TYPES.includes(type)) {
    throw new Error("Cảm xúc không hợp lệ.");
  }
  return type;
}

export function normalizeForumFilters(params = {}) {
  const sort = params.sort === "latest" ? "latest" : "trending";
  const rawCategory = typeof params.category === "string" ? params.category.trim() : "";
  const category = rawCategory && rawCategory.length <= 64 && SLUG_PATTERN.test(rawCategory) ? rawCategory : "all";
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const saved = params.saved === "1" || params.saved === "true" || params.saved === true;
  const parsedPage = Number(params.page);
  const page = Number.isInteger(parsedPage) && parsedPage >= 1 && parsedPage <= 2147483647 ? parsedPage : 1;
  return { sort, category, query, saved, page };
}

export function forumApiHref(filters = {}) {
  const params = new URLSearchParams();
  if (filters.sort === "latest") params.set("sort", "latest");
  if (filters.category && filters.category !== "all" && SLUG_PATTERN.test(filters.category)) {
    params.set("category", filters.category);
  }
  if (filters.query?.trim()) params.set("q", filters.query.trim().slice(0, 100));
  if (filters.saved) params.set("saved", "1");
  if (Number.isInteger(filters.page) && filters.page > 1) params.set("page", String(filters.page));
  return `/forum${params.size ? `?${params}` : ""}`;
}
