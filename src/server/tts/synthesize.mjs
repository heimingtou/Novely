import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  AI_VOICE_IDS,
  DEFAULT_SPEECH_VOICE,
  VI_FEMALE_VOICE,
  normalizeSpeechText,
  splitSpeechChunks,
} from "../../lib/reader-speech.mjs";

const EDGE_TIMEOUT_MS = 10_000;
const GOOGLE_TIMEOUT_MS = 8_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_CACHE_BYTES = 15 * 1024 * 1024;

export async function defaultEdgeSynthesize({ text }) {
  const { EdgeTTS } = await import("node-edge-tts");
  const tts = new EdgeTTS({
    voice: VI_FEMALE_VOICE.id,
    lang: VI_FEMALE_VOICE.lang,
    outputFormat: "audio-24khz-48kbitrate-mono-mp3",
    timeout: EDGE_TIMEOUT_MS,
  });

  const tempFile = path.join(os.tmpdir(), `novely-tts-${randomUUID()}.mp3`);
  try {
    await tts.ttsPromise(text, tempFile);
    const buffer = await fs.readFile(tempFile);
    if (!buffer || buffer.length === 0) {
      throw new Error("Edge Neural TTS returned empty audio");
    }
    return buffer;
  } finally {
    await fs.unlink(tempFile).catch(() => {});
  }
}

export async function defaultGoogleSynthesize({ text }) {
  const chunks = splitSpeechChunks(text, 180);
  if (!chunks.length) {
    throw new Error("Google TTS received empty text");
  }

  const buffers = [];
  for (const chunk of chunks) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(VI_FEMALE_VOICE.googleLang)}&q=${encodeURIComponent(chunk)}`;
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Referer: "https://translate.google.com/",
      },
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
      cache: "no-store",
    });

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!response.ok || !contentType.includes("audio")) {
      throw new Error(`Google TTS failed with status ${response.status}`);
    }

    const part = Buffer.from(await response.arrayBuffer());
    if (!part.length) {
      throw new Error("Google TTS returned empty chunk");
    }
    buffers.push(part);
  }

  return Buffer.concat(buffers);
}

export function createSynthesizer({
  edgeSynthesize = defaultEdgeSynthesize,
  googleSynthesize = defaultGoogleSynthesize,
  maxCacheEntries = MAX_CACHE_ENTRIES,
  maxCacheBytes = MAX_CACHE_BYTES,
  edgeCooldownMs = 0,
} = {}) {
  const cache = new Map();
  const inFlight = new Map();
  let totalBytes = 0;
  let edgeBlockedUntil = 0;

  function setCache(key, entry) {
    if (entry.buffer.length > maxCacheBytes || maxCacheEntries <= 0) return;

    if (cache.has(key)) {
      totalBytes -= cache.get(key).buffer.length;
      cache.delete(key);
    }

    cache.set(key, entry);
    totalBytes += entry.buffer.length;

    while (cache.size > maxCacheEntries || totalBytes > maxCacheBytes) {
      const oldestKey = cache.keys().next().value;
      const oldest = cache.get(oldestKey);
      cache.delete(oldestKey);
      totalBytes -= oldest.buffer.length;
    }
  }

  async function runSynthesis(normalizedText, selectedVoice) {
    let buffer = null;
    let provider = null;

    const edgeAllowed = edgeCooldownMs <= 0 || Date.now() >= edgeBlockedUntil;
    if (edgeAllowed) {
      try {
        const edgeAudio = await edgeSynthesize({ text: normalizedText, voice: selectedVoice });
        const edgeBuffer = Buffer.isBuffer(edgeAudio) ? edgeAudio : Buffer.from(edgeAudio || []);
        if (edgeBuffer.length > 0) {
          buffer = edgeBuffer;
          provider = "edge-neural";
          edgeBlockedUntil = 0;
        }
      } catch (error) {
        if (edgeCooldownMs > 0) {
          edgeBlockedUntil = Date.now() + edgeCooldownMs;
        }
        console.error("[tts] Edge Neural failed:", error?.message || "unknown error");
      }
    }

    if (!buffer) {
      try {
        const googleAudio = await googleSynthesize({ text: normalizedText, voice: selectedVoice });
        const googleBuffer = Buffer.isBuffer(googleAudio) ? googleAudio : Buffer.from(googleAudio || []);
        if (googleBuffer.length > 0) {
          buffer = googleBuffer;
          provider = "google-tts";
        }
      } catch (error) {
        console.error("[tts] Google TTS fallback failed:", error?.message || "unknown error");
      }
    }

    if (!buffer || !provider) {
      throw new Error("Không thể tạo giọng đọc tiếng Việt lúc này.");
    }

    return {
      buffer,
      contentType: "audio/mpeg",
      provider,
    };
  }

  return async function synthesizeSpeech({ text, voice }) {
    const normalizedText = normalizeSpeechText(text);
    if (!normalizedText) {
      throw new Error("Văn bản đọc không hợp lệ.");
    }

    const selectedVoice = typeof voice === "string" && AI_VOICE_IDS.has(voice)
      ? voice
      : DEFAULT_SPEECH_VOICE;
    const key = `${selectedVoice}\0${normalizedText}`;

    const cached = cache.get(key);
    if (cached) {
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }

    if (inFlight.has(key)) {
      return inFlight.get(key);
    }

    const task = runSynthesis(normalizedText, selectedVoice)
      .then((entry) => {
        setCache(key, entry);
        return entry;
      })
      .finally(() => {
        inFlight.delete(key);
      });

    inFlight.set(key, task);
    return task;
  };
}

export const synthesizeSpeech = createSynthesizer({ edgeCooldownMs: 120_000 });
export const synthesizeVietnameseSpeech = synthesizeSpeech;
