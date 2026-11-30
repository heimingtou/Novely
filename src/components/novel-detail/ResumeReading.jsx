"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { getProgress } from "@/app/library/actions";
import { readingPrefix } from "@/lib/reading-sync.mjs";
import { subscribeReading, subscribeAccount } from "@/lib/reading-client";
import { BookOpen, History } from "lucide-react";
import { chapterHref } from "@/data/novels.mjs";
import { normalizePosition } from "@/lib/reader-model.mjs";
import { useReaderStorage } from "@/components/reader/useReaderStorage";

export default function ResumeReading(props) {
  const { user } = useSession();
  return <AccountResume key={`${user?.id ?? 'guest'}:${props.novelId}`} {...props} accountId={user?.id ?? null} />;
}
function AccountResume({ novel, novelId, accountId }) {
  const { t } = useI18n();
  const validate = useCallback((value) => normalizePosition(value, novel.chapters), [novel.chapters]);
  const [localPosition] = useReaderStorage(`${readingPrefix(accountId, novelId)}:last-position`, null, validate);
  const [cloud, setCloud] = useState(null);
  useEffect(() => {
    if (accountId == null) return;
    let active = true, generation = 0;
    const load = async () => { const gen = ++generation; const result = await getProgress(accountId, novelId).catch(() => ({ ok: false })); if (active && gen === generation) setCloud(result.ok ? result.data : null); };
    load(); window.addEventListener('focus', load);
    const stop = subscribeReading(message => { if (message?.accountId === accountId && (message.novelId == null || message.novelId === novelId) && message.type !== 'clear') load(); });
    const account = subscribeAccount(accountId, () => { generation++; setCloud(null); });
    return () => { active = false; generation++; stop(); account(); window.removeEventListener('focus', load); };
  }, [accountId, novelId]);
  const position = accountId == null ? localPosition : cloud?.canResume ? cloud : null;
  const first = novel.chapters[0];
  if (!first) return null;
  // Danh sách chương từ database không kèm nội dung; khi có đoạn văn thì nhảy tới đoạn đầu.
  const firstParagraph = first.paragraphs?.[0]?.id;
  return (
    <div className="mt-6 flex flex-wrap gap-3">
      <Link className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FF5454] px-4 font-semibold text-white transition hover:opacity-90 sm:w-60" href={`${chapterHref(novel.id, first.number)}${firstParagraph ? `#paragraph-${firstParagraph}` : ""}`}><BookOpen size={18} /> {t("Đọc từ đầu")}</Link>
      {position && (
        <Link
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FF5454] px-4 font-semibold text-white transition hover:opacity-90 sm:w-60"
          href={accountId == null ? chapterHref(novel.id, position.chapterNumber) : cloud.resumeHref}
        >
          <History size={20} />
          {t("Đọc tiếp chương")} {position.chapterNumber}
        </Link>
      )}   </div>
  );
}
