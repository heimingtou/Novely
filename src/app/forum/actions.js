"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/server/auth/dal";
import { forumRequest } from "@/server/services/forum";
import { ApiError } from "@/server/http";

const PUBLIC_OPERATIONS = ["categories", "listPosts", "getPost", "listComments"];
const ACCOUNT_OPERATIONS = [
  "createPost",
  "editPost",
  "deletePost",
  "createComment",
  "deleteComment",
  "likePost",
  "unlikePost",
  "savePost",
  "unsavePost",
  "viewPost",
  "reportPost",
];

export async function readForum(operation, target = null, input = {}) {
  return result(async () => {
    if (!PUBLIC_OPERATIONS.includes(operation)) {
      throw new ApiError(400, "BAD_REQUEST", "Thao tác không hợp lệ.");
    }
    const user = await getCurrentUser();
    return forumRequest(operation, target, { ...input, session: Boolean(user) });
  });
}

export async function accountForum(expectedAccountId, operation, target = null, input = {}) {
  return result(async () => {
    if (!ACCOUNT_OPERATIONS.includes(operation)) {
      throw new ApiError(400, "BAD_REQUEST", "Thao tác không hợp lệ.");
    }
    const user = await getCurrentUser();
    if (operation !== "viewPost" && !user) {
      throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập.");
    }
    if ((user?.id ?? null) !== expectedAccountId || (expectedAccountId !== null && !Number.isSafeInteger(expectedAccountId))) {
      throw new ApiError(409, "ACCOUNT_CHANGED", "Tài khoản đã thay đổi. Hãy tải lại trang.");
    }
    // Comparator only. No actor ID or role is sent to Express.
    const data = await forumRequest(operation, target, { ...input, session: Boolean(user) });
    if (["createPost", "editPost", "deletePost", "createComment", "deleteComment"].includes(operation)) {
      revalidatePath("/forum");
      const postId = operation === "createPost" ? data?.id : (operation === "deleteComment" ? input?.postId : target);
      if (postId) revalidatePath(`/forum/${postId}`);
      if (user?.id && ["createPost", "editPost", "deletePost"].includes(operation)) {
        revalidatePath(`/users/${user.id}`);
        if (user.username) revalidatePath(`/users/${user.username}`);
      }
    }
    return data;
  });
}

async function result(work) {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    return {
      ok: false,
      status: error instanceof ApiError ? error.status : 503,
      code: error instanceof ApiError ? error.code : "BACKEND_UNAVAILABLE",
      error: error instanceof ApiError ? error.message : "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại.",
    };
  }
}
