"use client";
import { startTransition, useEffect, useRef } from "react";
import { useSession } from "@/components/auth/SessionProvider";
import { accountSocial } from "@/app/social/actions";

// This component lives outside the per-account reader subtree. Auth refreshes
// and StrictMode effect replay do not turn into additional accepted events.
export default function ChapterView({ chapterId }) {
  const { user } = useSession();
  const sent = useRef(false);
  const accountId = user?.id ?? null;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const article = document.querySelector(`[data-reader-chapter="${chapterId}"]`);
      if (sent.current || !article?.textContent.trim()) return;
      sent.current = true; // Mark before dispatch; never replay an uncertain POST.
      startTransition(() => { void accountSocial(accountId, "view", chapterId).catch(() => {}); });
    });
    return () => cancelAnimationFrame(frame);
  }, [chapterId, accountId]);
  return null;
}
