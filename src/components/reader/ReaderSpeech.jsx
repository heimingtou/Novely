"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Headphones, Loader2, Pause, Play } from "lucide-react";
import { useI18n } from "@/components/i18n/LocaleProvider";
import { useLocalStorageState } from "@/lib/useLocalStorageState";
import {
  DEVICE_VOICE,
  SPEECH_RATES,
  SPEECH_STORAGE_KEY,
  SPEECH_VOICES,
  normalizeSpeechPrefs,
  pickVietnameseVoice,
  resolveSpeechVoice,
  splitSpeechChunks,
} from "@/lib/reader-speech.mjs";

const DEFAULT_PREFS = { voice: "ai", rate: 1 };
const MAX_BLOB_CACHE = 10;

const subscribeNoop = () => () => {};
const browserSpeechSupported = () => (
  typeof window !== "undefined"
  && typeof window.speechSynthesis !== "undefined"
  && typeof window.SpeechSynthesisUtterance !== "undefined"
);
const unsupported = () => false;
const emptyVoicesSignature = () => "";

function subscribeVoices(listener) {
  if (!browserSpeechSupported()) return () => {};
  const speech = window.speechSynthesis;
  if (typeof speech.addEventListener === "function") {
    speech.addEventListener("voiceschanged", listener);
    return () => speech.removeEventListener("voiceschanged", listener);
  }
  return () => {};
}

function getVoicesSignature() {
  if (!browserSpeechSupported()) return "";
  try {
    return window.speechSynthesis
      .getVoices()
      .map((item) => `${item.name}:${item.lang}`)
      .join("|");
  } catch {
    return "";
  }
}

export default function ReaderSpeech({ paragraphs, startIndex, onParagraph, onSpeakingChange }) {
  const { t } = useI18n();
  const voiceControlId = useId();
  const rateControlId = useId();
  const browserSpeechAvailable = useSyncExternalStore(subscribeNoop, browserSpeechSupported, unsupported);
  const voicesSignature = useSyncExternalStore(subscribeVoices, getVoicesSignature, emptyVoicesSignature);
  const [prefs, setPrefs] = useLocalStorageState(SPEECH_STORAGE_KEY, DEFAULT_PREFS, normalizeSpeechPrefs);
  const { voice: storedVoice, rate } = prefs;

  const voiceMeta = useMemo(() => resolveSpeechVoice(storedVoice), [storedVoice]);

  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [activeEngine, setActiveEngine] = useState(null);

  const generationRef = useRef(0);
  const audioRef = useRef(null);
  const abortRef = useRef(null);
  const prefetchAbortRef = useRef(null);
  const blobCacheRef = useRef(new Map());
  const utteranceRef = useRef(null);
  const currentParagraphRef = useRef(startIndex);
  const rateRef = useRef(rate);

  useEffect(() => {
    rateRef.current = rate;
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
      audioRef.current.preservesPitch = true;
    }
  }, [rate]);

  useEffect(() => {
    if (status === "idle") {
      currentParagraphRef.current = startIndex;
    }
  }, [startIndex, status]);

  const browserVoiceInfo = useMemo(() => {
    if (!browserSpeechAvailable) return { voice: null, isVietnamese: false };
    try {
      return pickVietnameseVoice(window.speechSynthesis.getVoices());
    } catch {
      return { voice: null, isVietnamese: false };
    }
    // Re-evaluate whenever voiceschanged updates voicesSignature.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [browserSpeechAvailable, voicesSignature]);

  const cleanupPlayback = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    prefetchAbortRef.current?.abort();
    prefetchAbortRef.current = null;

    if (audioRef.current) {
      const audio = audioRef.current;
      audio.onloadedmetadata = null;
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }

    if (browserSpeechSupported()) {
      window.speechSynthesis.cancel();
    }
    utteranceRef.current = null;
  }, []);

  useEffect(() => () => {
    cleanupPlayback();
    for (const url of blobCacheRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    blobCacheRef.current.clear();
  }, [cleanupPlayback]);

  function buildQueue(fromIndex, maxChunkLength) {
    const safeStart = Math.max(0, Math.min(fromIndex, Math.max(0, paragraphs.length - 1)));
    const queue = [];
    for (let index = safeStart; index < paragraphs.length; index += 1) {
      const chunks = splitSpeechChunks(paragraphs[index]?.text, maxChunkLength);
      for (const text of chunks) {
        queue.push({ paragraphIndex: index, text });
      }
    }
    return queue;
  }

  function playBrowserFrom(fromIndex, keepMessage = false) {
    cleanupPlayback();
    const token = generationRef.current;

    if (!browserSpeechSupported()) {
      setStatus("idle");
      setActiveEngine(null);
      onSpeakingChange?.(null);
      setMessage(t("Trình duyệt này chưa hỗ trợ nghe văn bản."));
      return;
    }

    const speech = window.speechSynthesis;
    const { voice: viVoice, isVietnamese } = pickVietnameseVoice(speech.getVoices());
    if (!keepMessage) {
      setMessage(
        isVietnamese
          ? ""
          : t("Thiết bị chưa có giọng tiếng Việt; hãy chọn giọng Hoài My (Nữ) để đọc chuẩn."),
      );
    }

    const queue = buildQueue(fromIndex, 200);
    if (!queue.length) {
      setStatus("idle");
      setActiveEngine(null);
      onSpeakingChange?.(null);
      return;
    }

    setActiveEngine("browser");
    setStatus("speaking");
    let lastNotifiedParagraph = -1;

    function speakChunk(queueIndex) {
      if (generationRef.current !== token) return;
      if (queueIndex >= queue.length) {
        setStatus("idle");
        setActiveEngine(null);
        onSpeakingChange?.(null);
        return;
      }

      const item = queue[queueIndex];
      const utterance = new SpeechSynthesisUtterance(item.text);
      utterance.lang = "vi-VN";
      utterance.rate = rateRef.current;
      if (viVoice) utterance.voice = viVoice;
      utteranceRef.current = utterance;

      utterance.onstart = () => {
        if (generationRef.current !== token) return;
        currentParagraphRef.current = item.paragraphIndex;
        if (lastNotifiedParagraph !== item.paragraphIndex) {
          lastNotifiedParagraph = item.paragraphIndex;
          onParagraph(item.paragraphIndex);
        }
        onSpeakingChange?.(item.paragraphIndex);
      };

      utterance.onend = () => {
        if (generationRef.current === token) {
          speakChunk(queueIndex + 1);
        }
      };

      utterance.onerror = (event) => {
        if (generationRef.current !== token) return;
        setStatus("idle");
        setActiveEngine(null);
        onSpeakingChange?.(null);
        if (event?.error !== "canceled" && event?.error !== "interrupted") {
          setMessage(t("Không thể phát giọng đọc. Hãy kiểm tra giọng đọc trên thiết bị rồi thử lại."));
        }
      };

      speech.speak(utterance);
    }

    speakChunk(0);
  }

  async function fetchAiAudioUrl(item, voiceId, signal, token) {
    const cacheKey = `${voiceId}\0${item.text}`;
    const existing = blobCacheRef.current.get(cacheKey);
    if (existing) {
      blobCacheRef.current.delete(cacheKey);
      blobCacheRef.current.set(cacheKey, existing);
      return existing;
    }

    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: item.text, voice: voiceId }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`TTS request failed (${response.status})`);
    }

    const blob = await response.blob();
    if (generationRef.current !== token) {
      return null;
    }

    const url = URL.createObjectURL(blob);
    blobCacheRef.current.set(cacheKey, url);
    while (blobCacheRef.current.size > MAX_BLOB_CACHE) {
      const oldestKey = blobCacheRef.current.keys().next().value;
      const oldestUrl = blobCacheRef.current.get(oldestKey);
      blobCacheRef.current.delete(oldestKey);
      URL.revokeObjectURL(oldestUrl);
    }
    return url;
  }

  function playAiFrom(fromIndex, voiceId) {
    cleanupPlayback();
    const token = generationRef.current;

    const queue = buildQueue(fromIndex, 550);
    if (!queue.length) {
      setStatus("idle");
      setActiveEngine(null);
      onSpeakingChange?.(null);
      return;
    }

    if (!audioRef.current) {
      audioRef.current = new Audio();
    }

    setActiveEngine("ai");
    setMessage("");
    let lastNotifiedParagraph = -1;

    function handleAiFailure(failedParagraphIndex) {
      if (generationRef.current !== token) return;
      if (browserSpeechSupported()) {
        setMessage(t("Không kết nối được giọng AI; đang chuyển sang giọng đọc thiết bị."));
        playBrowserFrom(failedParagraphIndex, true);
      } else {
        cleanupPlayback();
        setStatus("idle");
        setActiveEngine(null);
        onSpeakingChange?.(null);
        setMessage(t("Không thể phát giọng đọc. Hãy kiểm tra kết nối mạng hoặc giọng đọc trên thiết bị rồi thử lại."));
      }
    }

    async function playQueueItem(queueIndex) {
      if (generationRef.current !== token) return;
      if (queueIndex >= queue.length) {
        setStatus("idle");
        setActiveEngine(null);
        onSpeakingChange?.(null);
        return;
      }

      const item = queue[queueIndex];
      currentParagraphRef.current = item.paragraphIndex;
      if (lastNotifiedParagraph !== item.paragraphIndex) {
        lastNotifiedParagraph = item.paragraphIndex;
        onParagraph(item.paragraphIndex);
      }
      onSpeakingChange?.(item.paragraphIndex);
      setStatus("loading");

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const url = await fetchAiAudioUrl(item, voiceId, controller.signal, token);
        if (!url || generationRef.current !== token) return;

        const audio = audioRef.current;
        const applyRate = () => {
          audio.playbackRate = rateRef.current;
          audio.preservesPitch = true;
        };

        audio.onloadedmetadata = applyRate;
        audio.onplay = () => {
          if (generationRef.current !== token) return;
          applyRate();
          setStatus("speaking");
        };
        audio.onended = () => {
          if (generationRef.current !== token) return;
          playQueueItem(queueIndex + 1);
        };
        audio.onerror = () => {
          handleAiFailure(item.paragraphIndex);
        };

        audio.src = url;
        applyRate();
        await audio.play();
        if (generationRef.current !== token) return;
        setStatus("speaking");

        const nextItem = queue[queueIndex + 1];
        if (nextItem) {
          prefetchAbortRef.current?.abort();
          const prefetchController = new AbortController();
          prefetchAbortRef.current = prefetchController;
          fetchAiAudioUrl(nextItem, voiceId, prefetchController.signal, token).catch(() => {});
        }
      } catch (error) {
        if (error?.name === "AbortError" || generationRef.current !== token) return;
        handleAiFailure(item.paragraphIndex);
      }
    }

    playQueueItem(0);
  }

  function startWithVoice(targetStoredVoice, fromIndex) {
    const meta = resolveSpeechVoice(targetStoredVoice);
    if (meta.mode === "browser") {
      playBrowserFrom(fromIndex);
    } else {
      playAiFrom(fromIndex, meta.id);
    }
  }

  function handlePrimaryToggle() {
    if (status === "speaking") {
      if (activeEngine === "ai" && audioRef.current) {
        audioRef.current.pause();
        setStatus("paused");
      } else if (activeEngine === "browser" && browserSpeechSupported()) {
        window.speechSynthesis.pause();
        setStatus("paused");
      }
      return;
    }

    if (status === "paused") {
      if (activeEngine === "ai" && audioRef.current) {
        audioRef.current.playbackRate = rateRef.current;
        audioRef.current.preservesPitch = true;
        audioRef.current.play().then(() => {
          setStatus("speaking");
        }).catch(() => {
          startWithVoice(storedVoice, currentParagraphRef.current);
        });
      } else if (activeEngine === "browser" && browserSpeechSupported()) {
        window.speechSynthesis.resume();
        setStatus("speaking");
      }
      return;
    }

    startWithVoice(storedVoice, startIndex);
  }

  function handleVoiceChange(event) {
    const nextVoice = event.target.value;
    const nextStored = nextVoice === DEVICE_VOICE.id ? DEVICE_VOICE.id : "ai";
    setPrefs((current) => ({ ...current, voice: nextStored }));
    setMessage("");
    if (status !== "idle") {
      startWithVoice(nextStored, currentParagraphRef.current);
    }
  }

  function handleRateChange(event) {
    const nextRate = Number(event.target.value);
    rateRef.current = nextRate;
    setPrefs((current) => ({ ...current, rate: nextRate }));
    if (activeEngine === "ai" && audioRef.current) {
      audioRef.current.playbackRate = nextRate;
      audioRef.current.preservesPitch = true;
    }
  }

  const playDisabled = (voiceMeta.mode === "browser" && !browserSpeechAvailable) || status === "loading";

  const summaryStatus = status === "loading"
    ? t("Đang tải giọng…")
    : status === "speaking"
      ? t("Đang nghe")
      : status === "paused"
        ? t("Đã tạm dừng")
        : voiceMeta.mode === "ai"
          ? ""
          : t("Giọng thiết bị");

  const statusText = voiceMeta.mode === "browser" && !browserSpeechAvailable
    ? t("Trình duyệt này chưa hỗ trợ nghe văn bản.")
    : message
      || (status === "loading"
        ? t("Đang chuẩn bị giọng đọc tiếng Việt…")
        : status === "speaking"
          ? t("Đang đọc · {0}", [
            activeEngine === "browser" ? t("Giọng thiết bị") : t(voiceMeta.label),
          ])
          : status === "paused"
            ? t("Đã tạm dừng")
            : voiceMeta.mode === "ai" || browserVoiceInfo.isVietnamese
              ? ""
              : t("Thiết bị chưa có giọng tiếng Việt; hãy chọn giọng Hoài My (Nữ) để đọc chuẩn."));

  return (
    <details className="reader-speech" data-playing={status !== "idle"}>
      <summary>
        <span className="reader-speech-title"><Headphones size={20} /> {t("Nghe truyện")}</span>
        <span className="reader-caption">{summaryStatus}<ChevronDown size={15} /></span>
      </summary>
      <div className="reader-speech-body" role="region" aria-label={t("Nghe chương")}>
        <div className="reader-speech-controls">
          <button
            type="button"
            className="reader-button"
            disabled={playDisabled}
            onClick={handlePrimaryToggle}
          >
            {status === "loading"
              ? <Loader2 size={16} className="reader-speech-spin" />
              : status === "speaking"
                ? <Pause size={16} />
                : <Play size={16} />}
            {status === "loading"
              ? t("Đang tải giọng…")
              : status === "speaking"
                ? t("Tạm dừng")
                : status === "paused"
                  ? t("Tiếp tục nghe")
                  : t("Nghe từ đoạn hiện tại")}
          </button>
          <div className="reader-voice">
            <label htmlFor={voiceControlId}>{t("Giọng đọc")}</label>
            <select id={voiceControlId} value={voiceMeta.id} onChange={handleVoiceChange}>
              {SPEECH_VOICES.map((item) => (
                <option key={item.id} value={item.id}>{t(item.label)}</option>
              ))}
            </select>
          </div>
          <div className="reader-rate">
            <label htmlFor={rateControlId}>{t("Tốc độ")}</label>
            <select id={rateControlId} value={rate} onChange={handleRateChange}>
              {SPEECH_RATES.map((value) => (
                <option key={value} value={value}>{value}×</option>
              ))}
            </select>
          </div>
        </div>
        {statusText && <p className="reader-caption" role="status">{statusText}</p>}
      </div>
    </details>
  );
}
