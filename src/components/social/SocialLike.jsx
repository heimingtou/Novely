"use client";
import { useEffect, useState } from "react";
import { Heart } from "lucide-react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/auth/SessionProvider";
import { useI18n } from "@/components/i18n/LocaleProvider";
import { readSocial, accountSocial } from "@/app/social/actions";
import { useSocialScope } from "./useSocialScope";
import { socialResult } from "@/lib/social-model.mjs";

export default function SocialLike(props) {
  const { user } = useSession();
  return <AccountLike key={`${user?.id ?? "guest"}:${props.kind}:${props.target}`} {...props} accountId={user?.id ?? null} />;
}
function AccountLike({ kind, target, initialCount = 0, className, accountId }) {
  const { t } = useI18n(), router = useRouter();
  const [state, setState] = useState({ count: initialCount, liked: false, ready: false });
  const [error, setError] = useState("");
  const { read, mutate, pending } = useSocialScope(accountId, target);
  const load = () => read(async () => {
    const [count, own] = await Promise.all([readSocial(kind + "Count", target), accountId == null ? null : accountSocial(accountId, kind + "Own", target)]);
    return { count, own };
  });
  function apply(result) {
    if (!result) return;
    if (result.count?.ok && (!result.own || result.own.ok)) setState({ count: result.count.data.count, liked: result.own?.data.liked ?? false, ready: true });
    else setError(result.count?.error || result.own?.error || result.error);
  }
  useEffect(() => {
    read(async () => {
      const [count, own] = await Promise.all([readSocial(kind + "Count", target), accountId == null ? null : accountSocial(accountId, kind + "Own", target)]);
      return { count, own };
    }).then(result => {
      if (!result) return;
      if (result.count?.ok && (!result.own || result.own.ok)) setState({ count: result.count.data.count, liked: result.own?.data.liked ?? false, ready: true });
      else setError(result.count?.error || result.own?.error || result.error);
    });
  }, [read, kind, target, accountId]);
  async function click() {
    if (accountId == null) { router.push(`/auth?next=${encodeURIComponent(window.location.pathname)}`); return; }
    const result = await mutate(async () => {
      const response = await socialResult(() => accountSocial(accountId, kind + (state.liked ? "Unlike" : "Like"), target));
      return { response, current: response.ok ? null : await load() };
    });
    if (!result) return;
    const response = result.response;
    if (!response) { setError(result.error); return; }
    if (response.ok) { setState({ count: response.data.count ?? state.count, liked: response.data.liked, ready: true }); setError(""); }
    else { setError(response.error); apply(result.current); }
  }
  return <span>
    <button type="button" className={className} aria-label={t(kind === "novel" ? "Yêu thích truyện" : "Yêu thích chương")} aria-pressed={state.liked} disabled={pending || !state.ready} onClick={click}>
      <Heart size={18} fill={state.liked ? "currentColor" : "none"} aria-hidden="true" /> {kind === "chapter" && t("Yêu thích")} <span>{state.count}</span>
    </button>
    {error && <span role="status" className="text-sm">{t(error)}</span>}
  </span>;
}
