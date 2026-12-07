import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const GOOGLE_OAUTH_COOKIE = "novely_google_oauth";
export const GOOGLE_OAUTH_CALLBACK_PATH = "/api/auth/google/callback";
export const GOOGLE_OAUTH_TTL_SECONDS = 600;

export const GOOGLE_AUTH_ERRORS = Object.freeze({
  google_unconfigured: "Đăng nhập bằng Google chưa được cấu hình.",
  google_cancelled: "Bạn đã hủy đăng nhập bằng Google.",
  google_state_invalid: "Phiên xác thực Google đã hết hạn hoặc không hợp lệ, vui lòng thử lại.",
  google_admin_forbidden: "Tài khoản quản trị viên phải đăng nhập bằng mật khẩu.",
  origin_denied: "Origin không được phép truy cập API.",
  google_failed: "Không thể đăng nhập bằng Google lúc này, vui lòng thử lại.",
});

export function safeNext(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/auth")
    ? value
    : "/";
}

export function resolveGoogleOrigin(request, env = process.env) {
  const forwardedHost = request.headers?.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers?.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const raw = forwardedHost && (forwardedProto === "http" || forwardedProto === "https")
    ? `${forwardedProto}://${forwardedHost}`
    : (request.nextUrl?.origin ?? new URL(request.url).origin);
  let origin;
  try {
    const parsed = new URL(raw);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    origin = parsed.origin;
  } catch {
    return null;
  }
  const allowed = (env.CORS_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin) ? origin : null;
}

export function getGoogleOAuthConfig(env = process.env) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() || "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() || "";
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function createGoogleAuthRequest({ clientId, origin, next }) {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const safeTarget = safeNext(next);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", `${origin}${GOOGLE_OAUTH_CALLBACK_PATH}`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  const cookieValue = Buffer.from(JSON.stringify({ state, verifier, next: safeTarget }), "utf8").toString("base64url");
  return { url: url.toString(), cookieValue, state, verifier, next: safeTarget };
}

export function parseGoogleStateCookie(raw) {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const data = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!data || typeof data.state !== "string" || typeof data.verifier !== "string"
      || !data.state || !data.verifier) return null;
    return { state: data.state, verifier: data.verifier, next: safeNext(data.next) };
  } catch {
    return null;
  }
}

export function verifyGoogleState(expected, actual) {
  if (typeof expected !== "string" || typeof actual !== "string" || !expected || !actual) return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function mapGoogleErrorCode(error) {
  const code = error?.code;
  if (code === "GOOGLE_ADMIN_FORBIDDEN") return "google_admin_forbidden";
  if (code === "ORIGIN_DENIED") return "origin_denied";
  if (code === "GOOGLE_AUTH_UNCONFIGURED") return "google_unconfigured";
  return "google_failed";
}

export function authErrorRedirectUrl(origin, errorCode, next = "/") {
  const url = new URL("/auth", origin);
  url.searchParams.set("error", errorCode in GOOGLE_AUTH_ERRORS ? errorCode : "google_failed");
  const target = safeNext(next);
  if (target !== "/") url.searchParams.set("next", target);
  return url;
}
