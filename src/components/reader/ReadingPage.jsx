"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import Link from "next/link";
import localFont from "next/font/local";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSiteTheme } from "@/components/theme/SiteTheme";
import { ArrowLeft, Bookmark, BookmarkCheck, BookOpen, Check, Highlighter, Settings2, X } from "lucide-react";
import { DEFAULT_SETTINGS, READER_FONTS, normalizeAnnotations, normalizeBookmarks, normalizePosition, normalizeSettings, readingPercent, textSegments } from "@/lib/reader-model.mjs";
import { useReaderStorage, useCloudReading } from "./useReaderStorage";
import { useSession } from "@/components/auth/SessionProvider";
import { readingPrefix, guestHistoryKey, normalizeGuestHistory } from "@/lib/reading-sync.mjs";
import { clippingMetaKey } from "@/lib/library-model.mjs";
import { updateLocalStorageState } from "@/lib/useLocalStorageState";
import ChapterNavigation from "./ChapterNavigation";
import ReaderSettings from "./ReaderSettings";
import ReaderSpeech from "./ReaderSpeech";
import ReaderNotebook from "./ReaderNotebook";
import ReaderDiscussion from "./ReaderDiscussion";
import ChapterView from "@/components/social/ChapterView";
import ReaderClippings from "./ReaderClippings";
import ReaderProgress from "./ReaderProgress";
import "./reader.css";

const EMPTY = [];
// Georgia hệ thống có thể thiếu glyph tiếng Việt. Tự host toàn bộ Noto Serif
// để không ghép dấu từ font khác hoặc phụ thuộc kết nối tới Google Fonts.
const readerSerif = localFont({
  src: "./fonts/NotoSerif-Variable.ttf",
  variable: "--font-reader-serif",
  weight: "100 900",
  style: "normal",
  display: "swap",
  fallback: ["Times New Roman", "serif"],
});
const readerVietnam = localFont({
  src: "./fonts/BeVietnamPro-Regular.ttf", variable: "--font-reader-vietnam",
  weight: "400", style: "normal", display: "swap", fallback: ["Arial", "sans-serif"],
});
const readerMontserrat = localFont({
  src: "./fonts/Montserrat-Variable.ttf", variable: "--font-reader-montserrat",
  weight: "100 900", style: "normal", display: "swap", fallback: ["Arial", "sans-serif"],
});
const FONTS = Object.fromEntries(READER_FONTS.map((font) => [font.value, font.family]));

function readingAnchor() {
  const speech = document.querySelector('.reader-speech[data-playing="true"]');
  const toolbarHeight = document.querySelector(".reader-toolbar")?.offsetHeight || 68;
  const navigationHeight = document.querySelector('.reader-chapter-nav[data-sticky="true"]')?.offsetHeight || 0;
  return Math.max(Math.min(160, window.innerHeight * 0.25), toolbarHeight + navigationHeight + (speech ? speech.offsetHeight : 0) + 16);
}

export default function ReadingPage(props) {
  const { user } = useSession();
  return <><ChapterView key={`${props.novelId}:${props.chapterId}`} chapterId={props.chapterId} /><AccountReading key={`${user?.id ?? 'guest'}:${props.novelId}:${props.chapterId}`} {...props} accountId={user?.id ?? null} /></>;
}
function AccountReading({ novel, chapter, novelId, chapterId, chapterIds, accountId }) {
  const { t, locale } = useI18n();
  const { theme: siteTheme } = useSiteTheme();
  const settingsFallback = useMemo(() => ({ ...DEFAULT_SETTINGS, theme: siteTheme === "dark" ? "dark" : "sepia" }), [siteTheme]);
  const chapterIndex = novel.chapters.findIndex((item) => item.number === chapter.number);
  const prefix = readingPrefix(accountId, novelId);
  const chapterKey = `${prefix}:chapter:${chapterId}`;
  const cloud = useCloudReading(accountId, novelId);
  const { queue: queueCloud, flush: flushCloud, paused: cloudPaused } = cloud;
  const validatePosition = useCallback((value) => normalizePosition(value, novel.chapters), [novel.chapters]);
  const validateBookmarks = useCallback((value) => normalizeBookmarks(value, chapter.paragraphs), [chapter.paragraphs]);
  const validateAnnotations = useCallback((value) => normalizeAnnotations(value, chapter.paragraphs), [chapter.paragraphs]);
  const [settings, setSettings, ready, storageFailed] = useReaderStorage("novely:v1:settings", settingsFallback, normalizeSettings);
  const [savedPosition, savePosition] = useReaderStorage(`${chapterKey}:position`, null, validatePosition);
  const [, saveLastPosition] = useReaderStorage(`${prefix}:last-position`, null, validatePosition);
  const [bookmarks, setBookmarks] = useReaderStorage(`${chapterKey}:bookmarks`, EMPTY, validateBookmarks);
  const [annotations, setAnnotations] = useReaderStorage(`${chapterKey}:annotations`, EMPTY, validateAnnotations);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [clippingsOpen, setClippingsOpen] = useState(false);
  const [location, setLocation] = useState({ index: 0, percent: 0 });
  const [selection, setSelection] = useState(null);
  const [note, setNote] = useState("");
  const [notice, setNotice] = useState("");
  const articleRef = useRef(null);
  const readerRef = useRef(null);
  const restored = useRef(false);
  const latestPosition = useRef(null);
  const latestMeasured = useRef(null);
  const readingIntent = useRef(false);
  const reflowPosition = useRef(null);
  const settingsButton = useRef(null);
  const words = chapter.paragraphs.reduce((total, paragraph) => total + paragraph.text.split(/\s+/).length, 0);

  useEffect(() => {
    if (!ready || annotations.length === 0) return;
    try {
      window.localStorage?.setItem(
        clippingMetaKey(accountId, novelId, chapterId),
        JSON.stringify({
          novelId,
          novelSlug: novel.id,
          novelTitle: novel.title,
          author: novel.author,
          chapterId,
          chapterNumber: chapter.number,
          chapterTitle: chapter.title,
        }),
      );
    } catch { /* Ignore blocked or full Storage for clipping metadata. */ }
  }, [ready, annotations.length, accountId, novelId, chapterId, novel.id, novel.title, novel.author, chapter.number, chapter.title]);

  useEffect(() => {
    const reader = readerRef.current;
    const toolbar = reader.querySelector(".reader-toolbar");
    const navigation = reader.querySelector('.reader-chapter-nav[data-sticky="true"]');
    const measure = () => {
      reader.style.setProperty("--reader-toolbar-height", `${toolbar.offsetHeight}px`);
      reader.style.setProperty("--reader-navigation-height", `${navigation.offsetHeight}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(toolbar);
    observer.observe(navigation);
    measure();
    return () => observer.disconnect();
  }, []);

  const scrollToPosition = useCallback((position) => {
    const element = document.getElementById(`paragraph-${position.paragraphId}`);
    if (!element) return;
    const anchor = readingAnchor();
    window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top + element.offsetHeight * position.fraction - anchor, behavior: "instant" });
  }, []);

  useEffect(() => {
    if (!ready || !cloud.ready || restored.current) return;
    let canceled = false;
    let frame;
    // Đợi font và bố cục của route mới trước khi khôi phục vị trí.
    document.fonts.ready.then(() => {
      if (canceled) return;
      frame = requestAnimationFrame(() => {
        if (canceled) return;
        const hash = window.location.hash.slice(1);
        const hashParagraph = chapter.paragraphs.find((p) => `paragraph-${p.id}` === hash);
        if (hashParagraph) {
          scrollToPosition({ paragraphId: hashParagraph.id, fraction: 0 });
          window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
        }
        else if (accountId != null && cloud.progress?.chapterId === chapterId && cloud.progress.canResume) {
          window.scrollTo({ top: Math.max(0, Math.min(cloud.progress.scrollPosition, document.documentElement.scrollHeight - window.innerHeight)), behavior: "instant" });
        }
        else if (accountId == null && savedPosition?.chapterNumber === chapter.number) scrollToPosition(savedPosition);
        restored.current = true;
        window.dispatchEvent(new Event("scroll"));
      });
    });
    return () => { canceled = true; cancelAnimationFrame(frame); };
  }, [ready, cloud.ready, cloud.progress, accountId, chapterId, savedPosition, chapter, scrollToPosition]);

  useEffect(() => {
    if (!ready) return;
    let frame = 0;
    let timer;
    function save() {
      if (!latestPosition.current || !restored.current || cloudPaused) return;
      savePosition(latestPosition.current);
      saveLastPosition(latestPosition.current);
      if (accountId == null) {
        const row = { id: novelId, slug: novel.id, title: novel.title, author: novel.author, cover: novel.coverImage,
          category: novel.tags.join(", "), currentChapter: chapter.number, totalChapters: novel.chapters.length,
          progress: latestPosition.current.percent, lastReadAt: new Date().toISOString(), detailHref: `/novels/${novel.id}`,
          resumeHref: `/novels/${novel.id}/chapters/${chapter.number}` };
        updateLocalStorageState(guestHistoryKey, current => [row, ...current.filter(item => item.id !== novelId)], EMPTY, normalizeGuestHistory);
      } else if (readingIntent.current && latestMeasured.current) queueCloud(latestMeasured.current);
    }
    function measure() {
      frame = 0;
      if (!restored.current || !articleRef.current) return;
      const elements = [...articleRef.current.querySelectorAll("[data-reader-paragraph]")];
      if (!elements.length) return;
      const anchor = readingAnchor();
      let index = elements.findIndex((element) => element.getBoundingClientRect().bottom > anchor);
      if (index === -1) index = elements.length - 1;
      const rect = elements[index].getBoundingClientRect();
      const fraction = Math.min(1, Math.max(0, (anchor - rect.top) / Math.max(1, rect.height)));
      const percent = readingPercent(index, fraction, elements.length);
      latestPosition.current = { chapterNumber: chapter.number, paragraphId: chapter.paragraphs[index].id, fraction, percent };
      latestMeasured.current = { chapterId, progress: Math.min(1, Math.max(0, (index + fraction) / elements.length)), scrollPosition: Math.min(2147483647, Math.max(0, Math.round(window.scrollY))) };
      setLocation((current) => current.index === index && current.percent === percent ? current : { index, percent });
      clearTimeout(timer);
      timer = setTimeout(save, 250);
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(measure); }
    function flush() { measure(); clearTimeout(timer); save(); if (readingIntent.current) flushCloud(); }
    function intent(event) { if (event.isTrusted && restored.current) readingIntent.current = true; }
    function onVisibility() { if (document.visibilityState === "hidden") flush(); }
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("pagehide", flush);
    for (const name of ["wheel", "touchmove", "keydown", "pointerdown"]) window.addEventListener(name, intent, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      save();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pagehide", flush);
      for (const name of ["wheel", "touchmove", "keydown", "pointerdown"]) window.removeEventListener(name, intent);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ready, chapter, novel, novelId, chapterId, accountId, savePosition, saveLastPosition, queueCloud, flushCloud, cloudPaused]);

  useEffect(() => {
    if (!reflowPosition.current) return;
    let canceled = false;
    let frame;
    document.fonts.ready.then(() => {
      if (canceled) return;
      frame = requestAnimationFrame(() => {
        if (!reflowPosition.current) return;
        scrollToPosition(reflowPosition.current);
        reflowPosition.current = null;
      });
    });
    return () => { canceled = true; cancelAnimationFrame(frame); };
  }, [settings, scrollToPosition]);

  const jumpToParagraph = useCallback((id) => {
    scrollToPosition({ paragraphId: id, fraction: 0 });
    document.getElementById(`paragraph-${id}`)?.focus({ preventScroll: true });
  }, [scrollToPosition]);
  const onSpokenParagraph = useCallback((index) => jumpToParagraph(chapter.paragraphs[index].id), [chapter.paragraphs, jumpToParagraph]);

  function toggleBookmark(id) {
    setBookmarks((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    setNotice(bookmarks.includes(id) ? t("Đã bỏ đánh dấu đoạn văn.") : t("Đã đánh dấu đoạn văn trong sổ tay."));
  }

  const captureSelection = useCallback(() => {
    const browserSelection = window.getSelection();
    if (!browserSelection || browserSelection.isCollapsed || browserSelection.rangeCount !== 1) { setSelection(null); return; }
    const range = browserSelection.getRangeAt(0);
    const getParagraph = (node) => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest("[data-reader-paragraph]");
    const startParagraph = getParagraph(range.startContainer);
    const endParagraph = getParagraph(range.endContainer);
    if (!startParagraph || startParagraph !== endParagraph || !articleRef.current.contains(startParagraph)) {
      setSelection(null);
      setNotice(t("Hãy chọn văn bản trong một đoạn để tô sáng hoặc ghi chú."));
      return;
    }
    const prefixRange = range.cloneRange();
    prefixRange.selectNodeContents(startParagraph);
    prefixRange.setEnd(range.startContainer, range.startOffset);
    const start = prefixRange.toString().length;
    const text = range.toString();
    if (!text.trim()) return;
    setSelection({ paragraphId: startParagraph.dataset.readerParagraph, start, end: start + text.length, quote: text });
    setNote("");
    setNotice("");
  }, [t]);

  useEffect(() => {
    let timer;
    function onSelectionChange() {
      // Tay nắm chọn chữ trên điện thoại không luôn phát pointerup trong đoạn.
      // Không ghi đè bản nháp khi người đọc đang nhập ghi chú vào textarea.
      if (document.activeElement?.matches("input, textarea, select")) return;
      const current = window.getSelection();
      if (current?.isCollapsed || !articleRef.current?.contains(current?.anchorNode)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!document.activeElement?.matches("input, textarea, select")) captureSelection();
      }, 160);
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => { clearTimeout(timer); document.removeEventListener("selectionchange", onSelectionChange); };
  }, [captureSelection]);

  function addAnnotation(withNote) {
    if (!selection) return;
    if (annotations.some((item) => item.paragraphId === selection.paragraphId && item.start < selection.end && selection.start < item.end)) {
      setNotice(t("Vùng này đã có highlight. Bạn có thể sửa ghi chú trong My Clipping hoặc chọn phần văn bản khác."));
      return;
    }
    setAnnotations((current) => [...current, { ...selection, id: crypto.randomUUID(), note: withNote ? note.trim() : "" }]);
    setSelection(null);
    setNote("");
    window.getSelection()?.removeAllRanges();
    setNotice(withNote ? t("Đã lưu highlight và ghi chú vào My Clipping.") : t("Đã highlight và tự động lưu vào My Clipping."));
  }

  return (
    <div ref={readerRef} className={`novely-reader ${readerSerif.variable} ${readerVietnam.variable} ${readerMontserrat.variable}`} data-theme={settings.theme} style={{ "--reader-width": `${settings.width}px`, "--reader-font": FONTS[settings.font], "--reader-size": `${settings.fontSize}px`, "--reader-leading": settings.lineHeight }} lang={locale} onKeyDown={(event) => {
      if (event.target.closest("dialog")) return;
      if (event.key === "Escape") { setSelection(null); setSettingsOpen(false); settingsButton.current?.focus(); }
    }}>
      <div className="reader-toolbar">
        <Link href={`/novels/${novel.id}`} className="reader-back"><ArrowLeft size={18} /><span className="reader-back-label"><span>{novel.title}</span><small>{t("Chương")} {chapter.number}</small></span></Link>
        <div className="reader-toolbar-actions">
          <button type="button" disabled={!ready} className="reader-icon-button" aria-label={t("Đánh dấu đoạn đang đọc")} aria-pressed={bookmarks.includes(chapter.paragraphs[location.index].id)} onClick={() => toggleBookmark(chapter.paragraphs[location.index].id)}><Bookmark size={19} /></button>
          <button type="button" className="reader-button" aria-label={t("My Clipping")} onClick={() => { setSelection(null); setSettingsOpen(false); setClippingsOpen(true); }}><Highlighter size={18} /><span>{t("My Clipping")}</span></button>
          <button ref={settingsButton} type="button" disabled={!ready} className={`reader-button ${settingsOpen ? "is-selected" : ""}`} aria-label={t("Cài đặt đọc")} aria-expanded={settingsOpen} aria-controls="reader-settings" onClick={() => setSettingsOpen(!settingsOpen)}><Settings2 size={18} /><span>{t("Cài đặt đọc")}</span></button>
        </div>
        {settingsOpen && <ReaderSettings settings={settings} onChange={(next) => { reflowPosition.current = latestPosition.current; setSettings(next); }} onClose={() => { setSettingsOpen(false); settingsButton.current?.focus(); }} />}
      </div>

      <div className="reader-shell">
        {storageFailed && <p className="reader-warning" role="alert">{t("Trình duyệt không cho phép lưu dữ liệu hoặc đã hết dung lượng. Thay đổi mới chỉ được giữ trong phiên này.")}</p>}
        <header className="reader-heading">
          <span className="reader-eyebrow"><BookOpen size={15} /> {t("THƯ VIỆN CỦA NHỮNG CÂU CHUYỆN")}</span>
          <Link className="reader-novel-title" href={`/novels/${novel.id}`}>{novel.title}</Link>
          <h1><span>{t("Chương")} {chapter.number}</span>{chapter.title}</h1>
          <p className="reader-meta">{novel.author}<span aria-hidden="true">·</span>{chapter.date}<span aria-hidden="true">·</span>{t("Khoảng")} {Math.max(1, Math.ceil(words / 200))} {t("phút đọc")}</p>
        </header>

        <ChapterNavigation sticky novelId={novel.id} chapters={novel.chapters} currentChapter={chapter.number} previous={novel.chapters[chapterIndex - 1]} next={novel.chapters[chapterIndex + 1]} label={t("Điều hướng đầu chương")} />
        <ReaderSpeech paragraphs={chapter.paragraphs} startIndex={location.index} onParagraph={onSpokenParagraph} />
        <div className="reader-status"><span><Check size={14} /> {storageFailed ? t("Vị trí đang được giữ trong phiên này") : ready ? t("Tự lưu vị trí đọc trên trình duyệt") : t("Đang tải thiết lập đọc…")}</span></div>
        <p className="reader-caption reader-selection-tip">{t("Chọn văn bản → Highlight để tự động lưu vào My Clipping. Dùng bookmark bên lề để giữ lại một đoạn.")}</p>

        <article lang="vi" ref={articleRef} className="reader-prose" data-reader-chapter={chapterId} aria-label={t("Nội dung chương {0}", [chapter.number])} style={{ filter: `brightness(${settings.brightness}%)` }} onPointerUp={captureSelection} onKeyUp={captureSelection}>
          {chapter.paragraphs.map((paragraph, index) => <div key={paragraph.id} className="reader-paragraph-row">
            <p id={`paragraph-${paragraph.id}`} data-reader-paragraph={paragraph.id} tabIndex={-1}>
              {textSegments(paragraph.text, annotations.filter((item) => item.paragraphId === paragraph.id)).map((segment, segmentIndex) => segment.annotation
                ? <mark key={segment.annotation.id} title={segment.annotation.note || t("Highlight cá nhân")}>{segment.text}</mark>
                : <span key={`text-${segmentIndex}`}>{segment.text}</span>)}
            </p>
            <button type="button" disabled={!ready} className={`reader-paragraph-bookmark reader-icon-button ${bookmarks.includes(paragraph.id) ? "is-selected" : ""}`} aria-label={t("Đánh dấu đoạn {0}", [index + 1])} aria-pressed={bookmarks.includes(paragraph.id)} onClick={() => toggleBookmark(paragraph.id)}>{bookmarks.includes(paragraph.id) ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}</button>
          </div>)}
          <div className="reader-end" aria-label={t("Hết chương")}><span />✦<span /></div>
        </article>

        <p className="reader-notice" role="status">{t(cloud.error || (cloud.paused ? "Tiến độ đã thay đổi. Hãy tải lại trang để đồng bộ." : notice))}</p>
        <ChapterNavigation novelId={novel.id} chapters={novel.chapters} currentChapter={chapter.number} previous={novel.chapters[chapterIndex - 1]} next={novel.chapters[chapterIndex + 1]} label={t("Điều hướng cuối chương")} />
        {chapterIndex === novel.chapters.length - 1 && <p className="reader-last-chapter">{t("Bạn đã đến chương mới nhất. Hẹn gặp lại ở câu chuyện tiếp theo.")}</p>}
        <div id="reader-notebook"><ReaderNotebook paragraphs={chapter.paragraphs} bookmarks={bookmarks} annotations={annotations} onJump={jumpToParagraph} onBookmark={toggleBookmark} onAnnotations={setAnnotations} /></div>
        <ReaderDiscussion chapterId={chapterId} />
      </div>

      {settings.showProgress && <ReaderProgress percent={location.percent} />}
      {clippingsOpen && <ReaderClippings novel={novel} storagePrefix={prefix} chapterIds={chapterIds} currentChapter={chapter.number} onJump={jumpToParagraph} onClose={() => setClippingsOpen(false)} />}

      {selection && <section className="reader-selection-panel reader-panel" aria-label={t("Tô sáng và ghi chú văn bản đã chọn")}>
        <div className="reader-section-heading"><strong><Highlighter size={17} /> {t("Highlight đoạn văn")}</strong><button type="button" className="reader-icon-button" aria-label={t("Đóng văn bản đã chọn")} onClick={() => setSelection(null)}><X size={18} /></button></div>
        <blockquote>{selection.quote}</blockquote>
        <p className="reader-caption">{t("Highlight sẽ tự động được thêm vào My Clipping.")}</p>
        <form onSubmit={(event) => { event.preventDefault(); if (note.trim()) addAnnotation(true); }}>
          <label className="reader-sr-only" htmlFor="selection-note">{t("Ghi chú cho văn bản đã chọn")}</label><textarea id="selection-note" rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} placeholder={t("Thêm ghi chú cá nhân (không bắt buộc)…")} />
          <div className="reader-selection-actions"><button type="button" className="reader-button" aria-label={t("Tô sáng")} onClick={() => addAnnotation(false)}><Highlighter size={16} /> {t("Highlight")}</button><button type="submit" className="reader-button reader-button-primary" disabled={!note.trim()}>{t("Lưu ghi chú")}</button></div>
          {notice && <p className="reader-caption" role="status">{t(notice)}</p>}
        </form>
      </section>}
    </div>
  );
}
