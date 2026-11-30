
"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import { useState, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/auth/SessionProvider";
import { getBook, saveBook, removeBook } from "@/app/library/actions";
import { notifyReading, subscribeAccount } from "@/lib/reading-client";
import {
  BookmarkPlus,
  BookmarkCheck,
  Share2,
} from "lucide-react";

export default function NovelActions(props) {
  const { user } = useSession();
  return <AccountNovelActions key={`${user?.id ?? 'guest'}:${props.novelId}`} {...props} accountId={user?.id ?? null} />;
}
function AccountNovelActions({ novelTitle, novelId, accountId }) {
  const { t } = useI18n();
  // Trạng thái lưu truyện
  const [isSaved, setIsSaved] = useState(false);
  const [loaded, setLoaded] = useState(accountId == null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const alive = useRef(true), router = useRouter();
  useEffect(() => {
    alive.current = true;
    if (accountId != null) getBook(accountId, novelId).then(result => {
      if (!alive.current) return;
      if (result.ok) setIsSaved(result.data.saved);
      else setMessage(result.error);
    }).catch(() => { if (alive.current) setMessage("Không truy vấn được tiến độ. Hãy tải lại trang."); })
      .finally(() => { if (alive.current) setLoaded(true); });
    const stop = subscribeAccount(accountId, () => { alive.current = false; setIsSaved(false); });
    return () => { alive.current = false; stop(); };
  }, [accountId, novelId]);

  // Xử lý Add to Library
  function handleLibrary() {
    if (accountId == null) { router.push(`/auth?next=${encodeURIComponent(window.location.pathname)}`); return; }
    const nextValue = !isSaved;
    startTransition(async () => {
      let result;
      try { result = await (nextValue ? saveBook(accountId, novelId) : removeBook(accountId, novelId)); }
      catch { result = { ok: false, error: "Chưa xác định được kết quả. Hãy tải lại trang trước khi thử lại." }; }
      if (!alive.current) return;
      if (!result.ok) {
        setMessage(result.error);
        const current = await getBook(accountId, novelId).catch(() => ({ ok: false }));
        if (alive.current && current.ok) setIsSaved(current.data.saved);
        return;
      }
      setIsSaved(nextValue); notifyReading(accountId, novelId, "library");
      setMessage(
      nextValue
        ? t("Đã thêm truyện vào Library!")
        : t("Đã xóa truyện khỏi Library!")
      );
    });
  }

  // Xử lý Share
  async function handleShare() {
    const url = window.location.href;

    try {
      if (navigator.share) {
        await navigator.share({
          title: novelTitle,
          url: url,
        });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setMessage(t("Đã sao chép link truyện!"));
      } else {
        setMessage(t("Hãy sao chép URL trên thanh địa chỉ."));
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        setMessage(t("Không thể chia sẻ. Vui lòng thử lại."));
      }
    }
  }

  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-3">

        {/* Nút Library */}
        <button
          type="button"
          aria-pressed={isSaved}
          disabled={pending || !loaded}
          onClick={handleLibrary}
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FF5454] px-5 font-semibold text-white transition hover:opacity-90 sm:w-60"
        >
          {isSaved ? (
            <BookmarkCheck size={20} />
          ) : (
            <BookmarkPlus size={20} />
          )}

          {isSaved ? t("Đã thêm vào Library") : t("Add to Library")}
        </button>

        {/* Nút Share */}
        <button
          type="button"
          onClick={handleShare}
          className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-border px-5 font-semibold transition hover:bg-secondary-bg sm:w-60"
        >
          <Share2 size={20} />{t("Share")} </button>
      </div>

      {message && (
        <p className="mt-3 text-sm text-green-600" role="status">
          {t(message)}
        </p>
      )}
    </div>
  );
}
