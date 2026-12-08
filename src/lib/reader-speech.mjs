export const SPEECH_STORAGE_KEY = "novely:v1:speech";

export const SPEECH_RATES = [0.75, 1, 1.25, 1.5];

export const VI_FEMALE_VOICE = {
  id: "vi-VN-HoaiMyNeural",
  label: "Hoài My (Nữ)",
  mode: "ai",
  lang: "vi-VN",
  googleLang: "vi",
};

export const DEVICE_VOICE = {
  id: "browser",
  label: "Giọng thiết bị",
  mode: "browser",
};

export const SPEECH_VOICES = [VI_FEMALE_VOICE, DEVICE_VOICE];

export const DEFAULT_SPEECH_VOICE = VI_FEMALE_VOICE.id;

export const AI_VOICE_IDS = new Set([VI_FEMALE_VOICE.id]);

export function getSpeechVoicesForLocale() {
  return SPEECH_VOICES;
}

export function resolveSpeechVoice(storedVoice) {
  return storedVoice === DEVICE_VOICE.id ? DEVICE_VOICE : VI_FEMALE_VOICE;
}

export function normalizeSpeechPrefs(raw) {
  if (!raw || typeof raw !== "object") {
    return { voice: "ai", rate: 1 };
  }
  const voice = raw.voice === DEVICE_VOICE.id ? DEVICE_VOICE.id : "ai";
  const parsedRate = Number(raw.rate);
  const rate = SPEECH_RATES.includes(parsedRate) ? parsedRate : 1;
  return { voice, rate };
}

export function normalizeSpeechText(rawText) {
  if (typeof rawText !== "string") return "";

  const text = rawText
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|\s)\*([^*\n]+)\*(?=$|[\s.,!?;:…"'”’)])/gm, "$1$2")
    .replace(/[*_~=\-─━•✦❖※]{3,}/g, " ")
    .replace(/[✦❖※•]+/g, " ")
    .replace(/\.{3,}/g, "…")
    .replace(/…{2,}/g, "…")
    .replace(/([,.!?;:…])\s*[—–]+\s*/g, "$1 ")
    .replace(/(^|\n)\s*[—–]+\s*/g, "$1")
    .replace(/(\S)\s*[—–]+\s*(\S)/g, "$1, $2")
    .replace(/[—–]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!text || !/[\p{L}\p{N}]/u.test(text)) return "";
  return text;
}

function splitLongSegment(segment, limit) {
  const result = [];
  let remaining = segment.trim();

  while (remaining.length > limit) {
    let cut = -1;
    const commaSlice = remaining.slice(0, limit + 1);
    const lastComma = Math.max(commaSlice.lastIndexOf(", "), commaSlice.lastIndexOf("、"));
    if (lastComma >= Math.floor(limit * 0.4)) {
      cut = lastComma + 1;
    } else {
      const lastSpace = commaSlice.lastIndexOf(" ");
      cut = lastSpace > 0 ? lastSpace : limit;
    }

    const part = remaining.slice(0, cut).trim();
    if (part) result.push(part);
    remaining = remaining.slice(cut).trim();
  }

  if (remaining) result.push(remaining);
  return result;
}

export function splitSpeechChunks(rawText, maxLength = 500) {
  const text = normalizeSpeechText(rawText);
  if (!text) return [];

  const limit = Math.max(10, Number.isFinite(maxLength) ? Math.floor(maxLength) : 500);
  if (text.length <= limit) return [text];

  const rawSentences = text.match(/[^.!?…;:]+(?:[.!?…;:]+["”’»)]*|$)/gu) || [text];
  const sentences = rawSentences.map((item) => item.trim()).filter(Boolean);

  const chunks = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > limit) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(...splitLongSegment(sentence, limit));
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= limit) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = sentence;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function scoreVietnameseVoice(voice) {
  const lang = String(voice?.lang || "").toLowerCase();
  const name = String(voice?.name || "").toLowerCase();
  const isViLang = /^vi([-_]|$)/i.test(lang);
  const isViName = name.includes("vietnam") || name.includes("tiếng việt") || name.includes("hoaimy");
  if (!isViLang && !isViName) return -1;

  let score = 1;
  if (name.includes("natural") || name.includes("neural")) score += 100;
  if (name.includes("google")) score += 60;
  if (name.includes("online") || voice?.localService === false) score += 40;
  if (name.includes("hoaimy")) score += 20;
  if (lang === "vi-vn" || lang === "vi_vn") score += 10;
  return score;
}

export function pickVietnameseVoice(voices) {
  if (!Array.isArray(voices) || !voices.length) {
    return { voice: null, isVietnamese: false };
  }

  let bestVoice = null;
  let bestScore = -1;

  for (const voice of voices) {
    const score = scoreVietnameseVoice(voice);
    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  return { voice: bestVoice, isVietnamese: Boolean(bestVoice) };
}
