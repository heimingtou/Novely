import { createRemoteJWKSet, jwtVerify } from "jose";
import { ApiError } from "../../shared/errors/api-error.js";

const GOOGLE_JWKS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
let cachedJwks;

export function buildGoogleUsername(email, suffix = "") {
  const local = String(email ?? "").split("@")[0].toLowerCase().replace(/[^a-z0-9_.]/g, "");
  const cleanSuffix = String(suffix ?? "").replace(/[^a-z0-9_.]/g, "");
  const maxBase = Math.max(1, 50 - cleanSuffix.length);
  let base = local.slice(0, maxBase);
  if (base.length + cleanSuffix.length < 3) base = (base + "user").slice(0, maxBase);
  return `${base}${cleanSuffix}`;
}

export function createGoogleVerifier({ clientId, jwks } = {}) {
  const keySet = jwks ?? (cachedJwks ??= createRemoteJWKSet(GOOGLE_JWKS_URL));
  return Object.freeze({
    async verifyIdToken(idToken) {
      if (!clientId) {
        throw new ApiError(503, "GOOGLE_AUTH_UNCONFIGURED", "Đăng nhập bằng Google chưa được cấu hình.");
      }
      let payload;
      try {
        ({ payload } = await jwtVerify(idToken, keySet, {
          algorithms: ["RS256"],
          issuer: GOOGLE_ISSUERS,
          audience: clientId,
        }));
      } catch {
        throw new ApiError(401, "GOOGLE_TOKEN_INVALID", "Xác thực Google thất bại, vui lòng thử lại.");
      }
      const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
      if (typeof payload.sub !== "string" || !payload.sub || payload.email_verified !== true
        || !email || email.length > 255 || !email.includes("@")) {
        throw new ApiError(401, "GOOGLE_TOKEN_INVALID", "Tài khoản Google chưa xác minh email hợp lệ.");
      }
      return { sub: payload.sub, email };
    },
  });
}
