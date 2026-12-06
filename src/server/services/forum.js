import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";
import {
  forumBigIntId,
  forumCommentInput,
  forumPostInput,
  forumReactionType,
  forumReportInput,
  normalizeForumFilters,
} from "@/lib/forum-api-model.mjs";

function positivePage(value = 1) {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new Error("Trang không hợp lệ.");
  }
  return value;
}

export async function forumRequest(operation, target, input = {}) {
  let request;
  try {
    let path;
    let method = "GET";
    let body;
    let session = false;
    let withMeta = false;

    if (operation === "categories") {
      path = "/forum/categories";
      session = Boolean(input.session);
    } else if (operation === "listPosts") {
      const filters = normalizeForumFilters(input);
      const query = new URLSearchParams({
        sort: filters.sort,
        category: filters.category,
        page: String(filters.page),
        limit: String(input.limit && Number.isInteger(input.limit) && input.limit >= 1 && input.limit <= 100 ? input.limit : 20),
      });
      if (filters.query) query.set("q", filters.query);
      if (filters.saved) query.set("saved", "1");
      path = `/forum/posts?${query}`;
      session = Boolean(input.session || filters.saved);
      withMeta = true;
    } else if (operation === "getPost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}`;
      session = Boolean(input.session);
    } else if (operation === "createPost") {
      path = "/forum/posts";
      method = "POST";
      session = true;
      body = forumPostInput(input);
    } else if (operation === "editPost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}`;
      method = "PATCH";
      session = true;
      body = forumPostInput(input);
    } else if (operation === "deletePost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}`;
      method = "DELETE";
      session = true;
    } else if (operation === "listComments") {
      const page = positivePage(input.page ?? 1);
      const query = new URLSearchParams({ page: String(page), limit: "20" });
      if (input.parentId != null) query.set("parentId", forumBigIntId(input.parentId, "Mã bình luận gốc"));
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/comments?${query}`;
      session = Boolean(input.session);
      withMeta = true;
    } else if (operation === "createComment") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/comments`;
      method = "POST";
      session = true;
      body = forumCommentInput(input);
    } else if (operation === "deleteComment") {
      path = `/forum/comments/${forumBigIntId(target, "Mã bình luận")}`;
      method = "DELETE";
      session = true;
    } else if (operation === "likePost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/reaction`;
      method = "PUT";
      session = true;
      body = { reactionType: forumReactionType(input.reactionType ?? "like") };
    } else if (operation === "unlikePost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/reaction`;
      method = "DELETE";
      session = true;
    } else if (operation === "savePost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/save`;
      method = "PUT";
      session = true;
      body = {};
    } else if (operation === "unsavePost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/save`;
      method = "DELETE";
      session = true;
    } else if (operation === "viewPost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/views`;
      method = "POST";
      session = Boolean(input.session);
      body = {};
    } else if (operation === "reportPost") {
      path = `/forum/posts/${forumBigIntId(target, "Mã bài viết")}/reports`;
      method = "POST";
      session = true;
      body = forumReportInput(input);
    } else {
      throw new Error("Thao tác diễn đàn không hợp lệ.");
    }

    request = { path, options: { method, body, session, withMeta } };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "VALIDATION_ERROR", error.message);
  }
  return authUserRequest(request.path, request.options);
}

export async function listForumNovelOptions() {
  const result = await authUserRequest("/novels?page=1&limit=100", { session: false, withMeta: true });
  return (result?.data || []).map((novel) => ({
    id: novel.novel_id,
    slug: novel.slug,
    title: novel.title,
    author: novel.author?.username ?? "",
    description: novel.description ?? "",
  }));
}
