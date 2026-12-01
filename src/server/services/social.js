import "server-only";
import { authUserRequest } from "@/server/backend-auth-user";
import { ApiError } from "@/server/http";
import { socialId, commentId, commentText, reviewInput } from "@/lib/social-model.mjs";

export async function socialRequest(operation, target, input = {}) {
  let request;
  try {
    let path, method = "GET", body, session = false, withMeta = false;
    if (["novelCount", "novelOwn", "novelLike", "novelUnlike", "chapterCount", "chapterOwn", "chapterLike", "chapterUnlike"].includes(operation)) {
      const own = !operation.endsWith("Count"), kind = operation.startsWith("novel") ? "novels" : "chapters";
      path = `/${kind}/${socialId(target)}/likes${own ? "/me" : ""}`;
      session = own;
      if (operation.endsWith("Unlike")) method = "DELETE";
      else if (operation.endsWith("Like")) { method = "PUT"; body = {}; }
    } else if (operation === "comments" || operation === "reviews") {
      const page = input.page ?? 1;
      if (!Number.isInteger(page) || page < 1 || page > 2147483647) throw new Error("Trang không hợp lệ.");
      const query = new URLSearchParams({ page: String(page), limit: "20" });
      if (operation === "comments" && input.parentId != null) query.set("parentId", commentId(input.parentId));
      path = `/${operation === "comments" ? "chapters" : "novels"}/${socialId(target)}/${operation}?${query}`;
      withMeta = true;
    } else if (operation === "createComment") {
      path = `/chapters/${socialId(target)}/comments`; method = "POST"; session = true;
      body = { content: commentText(input.content), parentId: input.parentId == null ? null : commentId(input.parentId) };
    } else if (operation === "editComment" || operation === "deleteComment") {
      path = `/comments/${commentId(target)}`; session = true;
      method = operation === "editComment" ? "PATCH" : "DELETE";
      body = method === "PATCH" ? { content: commentText(input.content) } : undefined;
    } else if (["ownReview", "saveReview", "deleteReview"].includes(operation)) {
      path = `/novels/${socialId(target)}/reviews/me`; session = true;
      if (operation === "saveReview") { method = "PUT"; body = reviewInput(input); }
      if (operation === "deleteReview") method = "DELETE";
    } else if (operation === "view") {
      path = `/chapters/${socialId(target)}/views`; method = "POST"; body = {}; session = true;
    } else throw new Error("Thao tác không hợp lệ.");
    request = { path, options: { method, body, session, withMeta } };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "VALIDATION_ERROR", error.message);
  }
  return authUserRequest(request.path, request.options);
}
