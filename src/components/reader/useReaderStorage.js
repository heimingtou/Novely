"use client";

// Giữ nguyên API và các khóa lưu của Trang đọc khi dùng chung adapter với Forum.
export { useLocalStorageState as useReaderStorage } from "@/lib/useLocalStorageState";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { createReadingSync } from "@/lib/reading-sync.mjs";
import { notifyReading, subscribeReading, subscribeAccount } from "@/lib/reading-client";
import { getProgress, saveProgress } from "@/app/library/actions";
export function useCloudReading(accountId, novelId) {
  const controller = useMemo(() => createReadingSync({ accountId, novelId, read: getProgress,
    async write(account, id, input) {
      const result = await saveProgress(account, id, input);
      if (result.ok) notifyReading(account, id);
      return result;
    } }), [accountId, novelId]);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.serverSnapshot);
  useEffect(() => {
    controller.start();
    const unsubscribe = subscribeReading(message => {
      if (message?.type === "clear" && message.accountId === accountId && (message.novelId == null || message.novelId === novelId)) controller.pause();
    });
    const account = subscribeAccount(accountId, () => { controller.pause(); controller.stop(); });
    return () => { controller.stop(); unsubscribe(); account(); };
  }, [controller, accountId, novelId]);
  return { ...state, queue: controller.queue, flush: controller.flush };
}
