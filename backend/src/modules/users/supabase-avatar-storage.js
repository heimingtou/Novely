import { ApiError } from "../../shared/errors/api-error.js";
import { AVATAR_MAX_BYTES, sniffAvatarType, unavailableAvatarStorage } from "./avatar.js";
import { PRODUCTION_PROFILE } from '../../config/production.js';

const PRODUCTION_PROJECT = "sctbtzvlzrhrhqveceln";
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const KEY = /^([1-9]\d*)\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(png|jpg|webp)$/;
const validActor = (value) => Number.isInteger(value) && value > 0 && value <= 2147483647;

export function createSupabaseAvatarStorage(settings = {}, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const { projectRef, url, secretKey, deleteOldAfterCommit = false } = settings;
  if (!projectRef || !url || !secretKey) return unavailableAvatarStorage;
  // Explicit Production mode cannot address Staging; all old modes still deny Production.
  if (!/^[a-z]{20}$/.test(projectRef) || (settings.mode === PRODUCTION_PROFILE
      ? projectRef !== PRODUCTION_PROJECT || deleteOldAfterCommit : projectRef === PRODUCTION_PROJECT)
    || url !== `https://${projectRef}.supabase.co`
    || !/^sb_secret_[A-Za-z0-9_-]{20,}$/.test(secretKey)
    || process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new Error("Cấu hình Storage yêu cầu project Staging riêng, origin canonical và server secret key hợp lệ.");
  }
  const prefix = `${url}/storage/v1/object/public/avatars/`;
  async function send(path, method, body, contentType, upload = false) {
    try {
      const response = await fetchImpl(`${url}/storage/v1/${path}`, {
        method, headers: { apikey: secretKey, "Content-Type": contentType,
          ...(upload ? { "x-upsert": "false", "cache-control": "max-age=3600" } : {}) },
        body, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      });
      const ok = response.ok;
      await response.body?.cancel(); // Never expose provider error payloads.
      if (!ok) throw new Error();
    } catch {
      throw new ApiError(502, upload ? "UPLOAD_FAILED" : "STORAGE_CLEANUP_FAILED",
        upload ? "Không tải được ảnh lên, vui lòng thử lại." : "Chưa dọn được ảnh, cần đối soát Storage.");
    }
  }
  return Object.freeze({
    deleteOldAfterCommit,
    async upload({ bucket, key, bytes, contentType }) {
      const match = KEY.exec(key ?? "");
      if (bucket !== "avatars" || !match || !validActor(Number(match[1]))
        || !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > AVATAR_MAX_BYTES
        || contentType !== MIME[match[3]] || sniffAvatarType(bytes) !== contentType) {
        throw new ApiError(400, "BAD_FILE", "Dữ liệu avatar không hợp lệ.");
      }
      await send(`object/avatars/${key}`, "POST", bytes, contentType, true);
      return prefix + key; // Do not trust provider response URLs/keys.
    },
    async removeOwned(publicUrl, actorId) {
      if (!validActor(actorId) || typeof publicUrl !== "string" || !publicUrl.startsWith(prefix)) return;
      const key = publicUrl.slice(prefix.length), match = KEY.exec(key);
      if (!match || Number(match[1]) !== actorId || `${actorId}` !== match[1]) return;
      // Anchored key rejects query/hash, encoding, traversal and alternate buckets.
      await send("object/avatars", "DELETE", JSON.stringify({ prefixes: [key] }), "application/json");
    },
  });
}
