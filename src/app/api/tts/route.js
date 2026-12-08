import "server-only";
import { AI_VOICE_IDS, DEFAULT_SPEECH_VOICE, normalizeSpeechText } from "@/lib/reader-speech.mjs";
import { consumeRateLimit, getClientIp } from "@/server/security/rate-limit";
import { synthesizeVietnameseSpeech } from "@/server/tts/synthesize.mjs";

export const runtime = "nodejs";

function jsonResponse(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(data, { ...init, headers });
}

function isOriginAllowed(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originUrl;
  let requestUrl;
  try {
    originUrl = new URL(origin);
    requestUrl = new URL(request.url);
  } catch {
    return false;
  }
  if (originUrl.origin === requestUrl.origin) return true;
  const host = request.headers.get("host");
  if (host && originUrl.protocol === requestUrl.protocol && originUrl.host === host) {
    return true;
  }
  const configured = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return configured.includes(origin);
}

export async function POST(request) {
  if (!isOriginAllowed(request)) {
    return jsonResponse({ error: "Origin không được phép truy cập dịch vụ đọc." }, { status: 403 });
  }

  const rateLimit = consumeRateLimit("tts", getClientIp(request.headers), {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return jsonResponse(
      { error: "Bạn yêu cầu đọc quá nhanh. Vui lòng chờ một lát rồi thử lại." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Dữ liệu yêu cầu không hợp lệ." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Dữ liệu yêu cầu không hợp lệ." }, { status: 400 });
  }

  const text = normalizeSpeechText(body.text);
  if (!text || text.length > 1500) {
    return jsonResponse(
      { error: "Đoạn văn bản cần đọc phải có từ 1 đến 1.500 ký tự." },
      { status: 400 },
    );
  }

  let voice = DEFAULT_SPEECH_VOICE;
  if (body.voice !== undefined) {
    if (typeof body.voice !== "string" || !AI_VOICE_IDS.has(body.voice)) {
      return jsonResponse({ error: "Giọng đọc không hợp lệ." }, { status: 400 });
    }
    voice = body.voice;
  }

  try {
    const result = await synthesizeVietnameseSpeech({ text, voice });
    return new Response(result.buffer, {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "X-TTS-Provider": result.provider,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return jsonResponse(
      { error: "Không thể tạo giọng đọc tiếng Việt lúc này." },
      { status: 502 },
    );
  }
}
