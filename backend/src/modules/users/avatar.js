import { randomUUID } from "node:crypto";
import { ApiError } from "../../shared/errors/api-error.js";

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
// Port of src/server/storage.js magic-byte/business rules, independent of Next.
export function sniffAvatarType(bytes) {
  let type;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) type = "image/png";
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) type = "image/jpeg";
  else if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") type = "image/webp";
  return type ?? null;
}
export async function prepareAvatar(file, actorId) {
  if (!file) return null;
  if (file.size > AVATAR_MAX_BYTES) throw new ApiError(400, "FILE_TOO_LARGE", "Ảnh không được lớn hơn 2048 KB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffAvatarType(bytes);
  if (!type) throw new ApiError(400, "BAD_FILE", "Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.");
  return { bucket: "avatars", key: `${actorId}/${randomUUID()}.${TYPES[type]}`, bytes, contentType: type };
}

// The adapter must upload with upsert:false and return a canonical public URL;
// removeOwned must verify its OWN project origin/bucket/actor UUID key before removal.
// No implicit production credential loading. Real Storage wiring needs review.
export const unavailableAvatarStorage = Object.freeze({
  async upload() { throw new ApiError(503, "STORAGE_UNAVAILABLE", "Storage chưa được cấu hình cho backend."); },
  async removeOwned() {},
});
