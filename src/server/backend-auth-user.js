import "server-only";
import { cookies, headers } from "next/headers";
import { ApiError } from "@/server/http";
import { SESSION_COOKIE } from "@/server/auth/token";

// Server-only BFF transport. No retries: mutations may already have committed.
export async function authUserRequest(path, { method = "GET", body, session = true, mirrorCookie = false, withMeta = false, origin: explicitOrigin } = {}) {
  const base = process.env.NOVELY_BACKEND_URL;
  const production = process.env.NOVELY_INTEGRATION_PROFILE === 'production';
  let targetAllowed = false;
  if (production) {
    // Server-only operator allowlist, populated only after hosting/origin review.
    // Empty configuration, wildcards, credentials, paths and non-HTTPS fail closed.
    try {
      const allowed = (process.env.NOVELY_BACKEND_ALLOWED_ORIGINS ?? '').split(',').map(s=>s.trim());
      const canonical = allowed.every(value=>{
        const url = new URL(value);
        return url.protocol==='https:' && url.origin===value && !url.username && !url.password
          && !url.hostname.includes('*') && !['localhost','127.0.0.1','[::1]'].includes(url.hostname);
      });
      targetAllowed = canonical && allowed.includes(base)
        && process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://sctbtzvlzrhrhqveceln.supabase.co'
        && process.env.CORS_ORIGINS === 'https://novely-two.vercel.app'
        && process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0'
        && typeof process.env.AUTH_SECRET==='string' && process.env.AUTH_SECRET.length>=32;
    } catch { /* No configuration values in errors. */ }
  } else {
    targetAllowed = ["http://127.0.0.1:4000", "http://localhost:4000"].includes(base)
      && process.env.NEXT_PUBLIC_SUPABASE_URL === "https://bcttdqldlvqtmepxhxwz.supabase.co";
  }
  if (!targetAllowed || typeof path!=='string' || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    throw new ApiError(503, "INTEGRATION_CONFIG", "Cấu hình tích hợp chưa sẵn sàng.");
  }
  const requestHeaders = {};
  if (method !== "GET") {
    const origin = explicitOrigin ?? (await headers()).get("origin");
    const allowed = (process.env.CORS_ORIGINS ?? "").split(",").map(s => s.trim());
    if (!origin || !allowed.includes(origin)) throw new ApiError(403, "ORIGIN_DENIED", "Origin không được phép truy cập API.");
    requestHeaders.Origin = origin;
  }
  if (session) {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (token) requestHeaders.Cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}`;
  }
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) requestHeaders["Content-Type"] = "application/json";
  // Render Free can take about a minute to wake. Bounded transport wait only;
  // the hosting function deadline still applies and no mutation is replayed.
  let response, envelope;
  try {
    response = await fetch(base + "/api/v1" + path, { method, headers: requestHeaders,
      body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(production ? 90000 : 30000) });
    envelope = await response.json();
  } catch {
    throw new ApiError(503, "BACKEND_UNAVAILABLE", method === "GET"
      ? "Không truy vấn được cơ sở dữ liệu" : "Chưa xác định được kết quả thao tác. Hãy tải lại trang trước khi thử lại.");
  }
  if (!response.ok) throw new ApiError(response.status, envelope.error?.code ?? "BACKEND_ERROR", envelope.error?.message ?? "Lỗi máy chủ.");
  if (mirrorCookie) {
    const values = response.headers.getSetCookie().filter(value => value.startsWith(SESSION_COOKIE + "="));
    if (values.length !== 1) throw new ApiError(502, "SESSION_COOKIE", "Không tạo được phiên đăng nhập.");
    const [pair, ...attributes] = values[0].split(";").map(v => v.trim());
    const attrs = new Map(attributes.map(a => { const i = a.indexOf("="); return i < 0 ? [a.toLowerCase(), true] : [a.slice(0,i).toLowerCase(), a.slice(i+1)]; }));
    if (!attrs.has("httponly") || attrs.get("path") !== "/" || attrs.get("samesite")?.toLowerCase() !== "lax" || attrs.has("domain")
      || (production && !attrs.has('secure'))) {
      throw new ApiError(502, "SESSION_COOKIE", "Cookie phiên không hợp lệ.");
    }
    const options = { httpOnly: true, path: "/", sameSite: "lax", secure: attrs.has("secure") };
    if (attrs.has("max-age")) options.maxAge = Number(attrs.get("max-age"));
    if (attrs.has("expires")) options.expires = new Date(attrs.get("expires"));
    (await cookies()).set(SESSION_COOKIE, decodeURIComponent(pair.slice(SESSION_COOKIE.length + 1)), options);
  }
  return withMeta ? envelope : envelope.data;
}
