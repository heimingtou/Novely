"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { socialBoundary } from "@/lib/social-model.mjs";
import { subscribeAccount } from "@/lib/reading-client";

export function useSocialScope(accountId, target) {
  const boundary = useMemo(() => socialBoundary(accountId, target), [accountId, target]);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    boundary.activate();
    const stop = subscribeAccount(accountId, () => boundary.invalidate());
    return () => { boundary.invalidate(); stop(); };
  }, [boundary, accountId]);
  const read = useCallback(work => boundary.read(work), [boundary]);
  const mutate = useCallback(work => boundary.mutate(async () => {
    setPending(true);
    try { return await work(); }
    finally { if (boundary.valid()) setPending(false); }
  }), [boundary]);
  return { read, mutate, pending, valid: boundary.valid };
}
