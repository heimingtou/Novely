import { createTransactionRunner } from "../../database/transaction.js";
import { setActorContext } from "../../database/actor-context.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { adminRepository } from "./admin.repository.js";

const errorStatuses = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  SELF_DEMOTION_FORBIDDEN: 409,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
};

function messageFor(code) {
  if (code === "UNAUTHORIZED") return "Bạn cần đăng nhập.";
  if (code === "FORBIDDEN") return "Chỉ quản trị viên mới có quyền truy cập.";
  if (code === "SELF_DEMOTION_FORBIDDEN") return "Không thể tự hạ quyền quản trị của chính bạn.";
  if (code === "NOT_FOUND") return "Không tìm thấy người dùng, truyện hoặc báo cáo.";
  if (code === "VALIDATION_ERROR") return "Dữ liệu quản trị không hợp lệ.";
  return "Không thể thực hiện thao tác quản trị.";
}

export function createAdminService({ getClient, repository = adminRepository } = {}) {
  const transaction = createTransactionRunner({ getClient });
  return async function admin(actor, kind, args = [], mutate = false) {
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
