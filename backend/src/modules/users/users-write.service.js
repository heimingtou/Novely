import { getPrisma } from "../../database/prisma.js";
import { createTransactionRunner } from "../../database/transaction.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { mapDatabaseError } from "../../shared/errors/database-error.js";
import { duplicateField } from "../auth/auth.service.js";
import { prepareAvatar, unavailableAvatarStorage } from "./avatar.js";
import { usersWriteRepository as repository } from "./users-write.repository.js";

export function createUsersWriteService({ getClient = getPrisma, avatarStorage = unavailableAvatarStorage, logger = console } = {}) {
  const withTransaction = createTransactionRunner({ getClient });
  async function removeOwned(url, actorId) {
    if (!url) return;
    try { await avatarStorage.removeOwned(url, actorId); }
    catch { logger.error("[avatar] Cleanup pending; inspect Storage before deleting objects."); }
  }
  return Object.freeze({
    async updateProfile(actor, input) {
      const image = await prepareAvatar(input.avatar, actor.id);
      let uploaded;
      if (image) {
        try { uploaded = await avatarStorage.upload(image); }
        catch (error) {
          if (error instanceof ApiError) throw error;
          throw new ApiError(500, "UPLOAD_FAILED", "Không tải được ảnh lên, vui lòng thử lại.");
        }
        if (typeof uploaded !== "string" || !uploaded) throw new ApiError(500, "UPLOAD_FAILED", "Không tải được ảnh lên, vui lòng thử lại.");
      }
      let callbackSucceeded = false;
      let oldAvatar;
      try {
        await withTransaction(async (tx) => {
          // All backend profile writers lock before reading the current avatar.
          const rows = await repository.lockUsers(tx, actor.id);
          if (!rows.length) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập để thực hiện thao tác này.");
          const current = await repository.currentAvatar(tx, actor.id);
          oldAvatar = current?.avatar ?? null;
          await repository.updateProfile(tx, actor.id, input, uploaded ?? oldAvatar);
          callbackSucceeded = true;
        });
      } catch (error) {
        // If work returned successfully, COMMIT may have reached PostgreSQL. Never
        // delete the new image or auto-retry in that case, even on network error.
        if (uploaded && !callbackSucceeded) await removeOwned(uploaded, actor.id);
        if (callbackSucceeded) {
          logger.error("[profile] Commit outcome requires reconciliation; images retained.");
          throw new ApiError(503, "COMMIT_OUTCOME_UNKNOWN", "Chưa xác định được kết quả lưu hồ sơ. Hãy tải lại hồ sơ trước khi thử lại.");
        }
        if (error instanceof ApiError) throw error;
        const field = duplicateField(error);
        if (field) throw new ApiError(409, field === "email" ? "EMAIL_EXISTS" : "USERNAME_EXISTS",
          field === "email" ? "Email này đã được dùng cho tài khoản khác." : "Username đã có người dùng.");
        const unavailable = mapDatabaseError(error)?.status === 503;
        throw new ApiError(unavailable ? 503 : 500, unavailable ? "DATABASE_UNAVAILABLE" : "INTERNAL_ERROR",
          "Không thể lưu hồ sơ lúc này, vui lòng thử lại.");
      }
      // UUIDs are never reused or accepted from the client. A later writer can only
      // preserve this image or replace it with another fresh UUID under the same lock.
      if (uploaded && oldAvatar && uploaded !== oldAvatar && avatarStorage.deleteOldAfterCommit !== false) await removeOwned(oldAvatar, actor.id);
      return { ok: true, message: "Cập nhật hồ sơ thành công!" };
    },
    async toggleFollow(actor, rawTarget) {
      const target = Number(rawTarget);
      if (!/^\d+$/.test(rawTarget) || !Number.isSafeInteger(target) || target <= 0 || target > 2147483647) {
        throw new ApiError(400, "VALIDATION_ERROR", "Người dùng không hợp lệ.");
      }
      if (target === actor.id) throw new ApiError(400, "VALIDATION_ERROR", "Không thể tự theo dõi chính mình.");
      let callbackSucceeded = false;
      try {
        return await withTransaction(async (tx) => {
          // Trigger updates both users' counters; consistent ordering avoids reciprocal
          // follows deadlocking. This serializes all toggles involving these users.
          const rows = await repository.lockUsers(tx, actor.id, target);
          if (!rows.some((r) => r.user_id === actor.id)) throw new ApiError(401, "UNAUTHORIZED", "Bạn cần đăng nhập để thực hiện thao tác này.");
          if (!rows.some((r) => r.user_id === target)) throw new ApiError(404, "NOT_FOUND", "Người dùng không tồn tại.");
          const current = await repository.findFollow(tx, actor.id, target);
          await repository.changeFollow(tx, actor.id, target, Boolean(current));
          callbackSucceeded = true;
          return { ok: true, following: !current };
        });
      } catch (error) {
        if (callbackSucceeded) throw new ApiError(503, "COMMIT_OUTCOME_UNKNOWN", "Chưa xác định được kết quả theo dõi. Hãy tải lại hồ sơ trước khi thử lại.");
        if (["P2002", "P2034"].includes(error?.code)) throw new ApiError(409, "FOLLOW_CONFLICT", "Thao tác theo dõi bị xung đột, hãy tải lại hồ sơ.");
        if (error?.code === "P2003") throw new ApiError(404, "NOT_FOUND", "Người dùng không tồn tại.");
        throw error;
      }
    },
  });
}
