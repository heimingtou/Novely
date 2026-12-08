import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SPEECH_VOICE,
  SPEECH_VOICES,
  getSpeechVoicesForLocale,
  normalizeSpeechPrefs,
  normalizeSpeechText,
  pickVietnameseVoice,
  resolveSpeechVoice,
  splitSpeechChunks,
} from "../src/lib/reader-speech.mjs";
import { createSynthesizer } from "../src/server/tts/synthesize.mjs";

test("normalizeSpeechText chuẩn hóa Unicode NFC, xóa ký tự trang trí và markdown", () => {
  const nfd = "Tie\u0302\u0301ng Vie\u0323\u0302t".normalize("NFD");
  const normalized = normalizeSpeechText(
    `${nfd}\u200B **in đậm** *in nghiêng* \`code\` — thật đẹp... ✦ ***`,
  );
  assert.equal(normalized, "Tiếng Việt in đậm in nghiêng code, thật đẹp…");
  assert.equal(normalizeSpeechText("*** --- ✦ •••"), "");
  assert.equal(normalizeSpeechText("— Chào buổi sáng."), "Chào buổi sáng.");
});

test("splitSpeechChunks tách câu tự nhiên và không cắt giữa từ", () => {
  const text = "Con phố cũ đã ngủ yên. Những ngọn đèn vàng soi lên vỉa hè còn ướt, kéo chiếc bóng của cô dài đến tận góc đường.";
  const chunks = splitSpeechChunks(text, 55);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => chunk.length <= 55));
  assert.equal(chunks.join(" "), text);
  assert.deepEqual(splitSpeechChunks("   ***   "), []);
});

test("chỉ giữ giọng nữ tiếng Việt Hoài My và giọng thiết bị cho mọi ngôn ngữ giao diện", () => {
  assert.deepEqual(
    SPEECH_VOICES.map((item) => item.id),
    ["vi-VN-HoaiMyNeural", "browser"],
  );
  assert.deepEqual(getSpeechVoicesForLocale("vi"), SPEECH_VOICES);
  assert.deepEqual(getSpeechVoicesForLocale("en"), SPEECH_VOICES);
});

test("pickVietnameseVoice ưu tiên giọng Natural/Neural và Google tiếng Việt", () => {
  const voices = [
    { name: "Microsoft David - English (United States)", lang: "en-US", localService: true },
    { name: "Microsoft An - Vietnamese (Vietnam)", lang: "vi-VN", localService: true },
    { name: "Google tiếng Việt", lang: "vi-VN", localService: false },
    { name: "Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)", lang: "vi-VN", localService: false },
  ];

  const pickedVi = pickVietnameseVoice(voices);
  assert.equal(pickedVi.isVietnamese, true);
  assert.equal(pickedVi.voice.name, "Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)");

  const onlyEnglish = pickVietnameseVoice([voices[0]]);
  assert.equal(onlyEnglish.isVietnamese, false);
  assert.equal(onlyEnglish.voice, null);
});

test("normalizeSpeechPrefs và resolveSpeechVoice luôn trỏ về giọng tiếng Việt", () => {
  assert.deepEqual(normalizeSpeechPrefs(null), { voice: "ai", rate: 1 });
  assert.deepEqual(normalizeSpeechPrefs({ voice: "vi-VN-NamMinhNeural", rate: 99 }), {
    voice: "ai",
    rate: 1,
  });
  assert.deepEqual(normalizeSpeechPrefs({ voice: "browser", rate: 1.25 }), {
    voice: "browser",
    rate: 1.25,
  });

  assert.equal(resolveSpeechVoice("ai", "vi").id, DEFAULT_SPEECH_VOICE);
  assert.equal(resolveSpeechVoice("ai", "en").id, DEFAULT_SPEECH_VOICE);
  assert.equal(resolveSpeechVoice("browser", "en").id, "browser");
});

test("createSynthesizer dùng giọng Hoài My tiếng Việt, bỏ giọng khác và fallback Google TTS khi Edge lỗi", async () => {
  let edgeCalls = 0;
  let googleCalls = 0;

  const synthesize = createSynthesizer({
    edgeSynthesize: async ({ text, voice }) => {
      edgeCalls += 1;
      if (text.includes("lỗi")) throw new Error("Simulated Edge 403");
      return Buffer.from(`edge:${voice}:${text}`);
    },
    googleSynthesize: async ({ text }) => {
      googleCalls += 1;
      if (text.includes("hỏng hết")) throw new Error("Simulated Google error");
      return Buffer.from(`google:${text}`);
    },
    maxCacheEntries: 2,
  });

  const first = await synthesize({ text: "Xin chào Việt Nam.", voice: DEFAULT_SPEECH_VOICE });
  assert.equal(first.provider, "edge-neural");
  assert.equal(first.contentType, "audio/mpeg");
  assert.equal(edgeCalls, 1);

  const cached = await synthesize({ text: "Xin chào Việt Nam.", voice: DEFAULT_SPEECH_VOICE });
  assert.equal(cached.buffer.toString(), first.buffer.toString());
  assert.equal(edgeCalls, 1);

  const fallbackDefault = await synthesize({ text: "Xin chào.", voice: "en-US-JennyNeural" });
  assert.equal(fallbackDefault.buffer.toString(), `edge:${DEFAULT_SPEECH_VOICE}:Xin chào.`);

  const fallback = await synthesize({ text: "Đoạn lỗi cần fallback.", voice: DEFAULT_SPEECH_VOICE });
  assert.equal(fallback.provider, "google-tts");
  assert.equal(fallback.buffer.toString(), "google:Đoạn lỗi cần fallback.");
  assert.equal(googleCalls, 1);

  await assert.rejects(
    () => synthesize({ text: "Đoạn lỗi hỏng hết.", voice: DEFAULT_SPEECH_VOICE }),
    /Không thể tạo giọng đọc tiếng Việt/,
  );

  let cooldownEdgeCalls = 0;
  const synthesizeWithCooldown = createSynthesizer({
    edgeSynthesize: async () => {
      cooldownEdgeCalls += 1;
      throw new Error("Edge down");
    },
    googleSynthesize: async ({ text }) => Buffer.from(`google:${text}`),
    edgeCooldownMs: 60_000,
  });
  await synthesizeWithCooldown({ text: "Đoạn một.", voice: DEFAULT_SPEECH_VOICE });
  await synthesizeWithCooldown({ text: "Đoạn hai.", voice: DEFAULT_SPEECH_VOICE });
  assert.equal(cooldownEdgeCalls, 1);
});
