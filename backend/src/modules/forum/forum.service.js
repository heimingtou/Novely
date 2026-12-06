import { createTransactionRunner } from "../../database/transaction.js";
import { setActorContext } from "../../database/actor-context.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { forumRepository } from "./forum.repository.js";

const errorStatuses = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  PARENT_DELETED: 409,
  REPLY_DEPTH_UNSUPPORTED: 409,
  ALREADY_REPORTED: 409,
};

function messageFor(code) {
  if (code === "UNAUTHORIZED") return "Bạn cần đăng nhập.";
  if (code === "VALIDATION_ERROR") return "Dữ liệu diễn đàn không hợp lệ.";
  if (code === "NOT_FOUND") return "Không tìm thấy bài viết, bình luận hoặc truyện.";
  if (code === "ALREADY_REPORTED") return "Bạn đã báo cáo bài viết này trước đó.";
  if (code === "PARENT_DELETED") return "Bình luận gốc đã bị xóa.";
  if (code === "REPLY_DEPTH_UNSUPPORTED") return "Chỉ hỗ trợ trả lời một cấp bình luận.";
  return "Bạn không có quyền thực hiện thao tác này hoặc dữ liệu đã thay đổi.";
}

export function createForumService({ getClient, repository = forumRepository } = {}) {
  const transaction = createTransactionRunner({ getClient });
  return async function forum(actor, kind, args = [], mutate = false) {
    let completed = false;
    try {
      return await transaction(async (tx) => {
        if (actor) await setActorContext(tx, actor.id);
        const data = await repository.call(tx, kind, args);
        completed = true;
        return data;
      });
    } catch (error) {
      if (completed && mutate) {
        throw new ApiError(503, "COMMIT_OUTCOME_UNKNOWN", "Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.");
      }
      const cause = error?.meta?.driverAdapterError?.cause;
      const message = cause?.originalMessage ?? error?.meta?.message ?? error?.message ?? "";
      const code = Object.keys(errorStatuses).find((candidate) => new RegExp(`\\b${candidate}\\b`).test(message));
      if (code) throw new ApiError(errorStatuses[code], code, messageFor(code));
      if (["40P01", "40001", "23503", "22003"].includes(cause?.originalCode ?? error?.code)) {
        throw new ApiError(409, "WRITE_CONFLICT", "Thao tác bị xung đột, hãy tải lại trang.");
      }
      throw error;
    }
  };
}
