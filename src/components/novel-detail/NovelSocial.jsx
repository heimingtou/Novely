"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/auth/SessionProvider";
import { useI18n } from "@/components/i18n/LocaleProvider";
import { readSocial, accountSocial } from "@/app/social/actions";
import { reviewInput, socialResult } from "@/lib/social-model.mjs";
import SocialLike from "@/components/social/SocialLike";
import { useSocialScope } from "@/components/social/useSocialScope";

export function NovelStatistics({ novelId, rating, reviewCount, views, likes }) {
  const { t } = useI18n();
  const [summary, setSummary] = useState({ average: rating, count: reviewCount });
  useEffect(() => {
    const update = event => { if (event.detail.novelId === novelId) setSummary(event.detail.summary); };
    window.addEventListener("novely-review-summary", update);
    return () => window.removeEventListener("novely-review-summary", update);
  }, [novelId]);
  return <div className="mt-5 flex flex-wrap gap-6">
    <p data-review-summary>⭐ {summary.average ?? "—"}/5 <span className="text-sm text-muted">({summary.count})</span></p>
    <p>👁 {views} {t("lượt xem")}</p>
    <SocialLike kind="novel" target={novelId} initialCount={likes} className="inline-flex cursor-pointer items-center gap-1 disabled:opacity-50" />
  </div>;
}
export default function NovelReviews(props) {
  const { user } = useSession();
  return <Reviews key={`${user?.id ?? "guest"}:${props.novelId}`} {...props} user={user} />;
}
function Reviews({ novelId, authorId, user }) {
  const { t, locale } = useI18n(), router = useRouter();
  const [page, setPage] = useState(1), [list, setList] = useState(null), [own, setOwn] = useState(null);
  const [rating, setRating] = useState(5), [content, setContent] = useState(""), [error, setError] = useState(""), [loaded, setLoaded] = useState(false);
  const { read, mutate, pending } = useSocialScope(user?.id ?? null, novelId);
  const apply = result => {
    if (result.public?.ok) {
      setList(result.public.data);
      window.dispatchEvent(new CustomEvent("novely-review-summary", { detail: { novelId, summary: result.public.data.data.summary } }));
    }
    if (result.own?.ok) { setOwn(result.own.data); setRating(result.own.data?.rating ?? 5); setContent(result.own.data?.content ?? ""); }
    setLoaded(!user || Boolean(result.own?.ok));
  };
  useEffect(() => {
    let canceled = false;
    read(async () => ({ public: await readSocial("reviews", novelId, { page }), own: user ? await accountSocial(user.id, "ownReview", novelId) : null })).then(result => {
      if (!result || canceled) return;
      if (result.public?.ok) {
        setList(result.public.data);
        window.dispatchEvent(new CustomEvent("novely-review-summary", { detail: { novelId, summary: result.public.data.data.summary } }));
      } else setError(result.public?.error || result.error);
      if (result.own?.ok) { setOwn(result.own.data); setRating(result.own.data?.rating ?? 5); setContent(result.own.data?.content ?? ""); }
      else if (result.own) setError(result.own.error);
      setLoaded(!user || Boolean(result.own?.ok));
    });
    return () => { canceled = true; };
  }, [read, novelId, page, user]);
  async function write(operation, input) {
    const result = await mutate(async () => {
      const response = await socialResult(() => accountSocial(user.id, operation, novelId, input));
      const current = await read(async () => ({ public: await readSocial("reviews", novelId, { page }), own: await accountSocial(user.id, "ownReview", novelId) }));
      return { response, current };
    });
    if (!result) return;
    if (!result.response) { setError(result.error); return; }
    if (result.current) apply(result.current);
    setError(result.response.ok ? "" : result.response.error);
  }
  function submit(event) {
    event.preventDefault();
    let input;
    try { input = reviewInput({ rating, content }); } catch (error) { setError(error.message); return; }
    void write("saveReview", input);
  }
  return <section className="mt-8 rounded-2xl border border-border bg-card p-6" aria-labelledby="reviews-heading">
    <h2 id="reviews-heading" className="text-xl font-bold">{t("Đánh giá truyện")}</h2>
    <p className="my-3" data-review-list-summary>⭐ {list?.data.summary.average ?? "—"}/5 ({list?.data.summary.count ?? 0})</p>
    {!user ? <button type="button" className="rounded-lg border border-border px-4 py-2" onClick={() => router.push(`/auth?next=${encodeURIComponent(window.location.pathname)}`)}>{t("Đăng nhập để đánh giá")}</button> : user.id === authorId ? <p>{t("Tác giả không thể tự đánh giá truyện của mình.")}</p> :
      <form onSubmit={submit} className="my-4 grid gap-3">
        <label>{t("Điểm đánh giá")} <select aria-label={t("Điểm đánh giá")} value={rating} onChange={e => setRating(Number(e.target.value))} disabled={pending || !loaded}>{[1,2,3,4,5].map(value => <option key={value} value={value}>{value} ★</option>)}</select></label>
        <textarea aria-label={t("Nội dung đánh giá")} className="rounded-lg border border-border bg-secondary-bg p-3" rows={3} value={content} disabled={pending || !loaded} onChange={e => setContent(e.target.value)} />
        <span className="text-sm text-muted">{[...content.trim()].length}/3000</span>
        <div className="flex flex-wrap gap-3"><button type="submit" className="rounded-lg bg-primary px-4 py-2 text-white disabled:opacity-50" disabled={pending || !loaded}>{t(own ? "Cập nhật đánh giá" : "Gửi đánh giá")}</button>
          {own && <button type="button" className="rounded-lg border border-border px-4 py-2" disabled={pending || !loaded} onClick={() => write("deleteReview")}>{t("Xóa đánh giá")}</button>}</div>
      </form>}
    {error && <p role="status" className="my-3 text-sm">{t(error)}</p>}
    {!list && <p>{t("Đang tải…")}</p>}
    {list?.data.items.map(review => <article key={review.id} data-review-id={review.id} className="border-t border-border py-4">
      <strong>{review.author.username}</strong> <span>{review.rating} ★</span>
      <time dateTime={review.createdAt} className="block text-sm text-muted">{new Date(review.createdAt).toLocaleString(locale === "en" ? "en-US" : "vi-VN")}</time>
      {review.content && <p className="whitespace-pre-wrap wrap-anywhere">{review.content}</p>}
    </article>)}
    {list?.data.items.length === 0 && <p className="my-3">{t("Chưa có đánh giá.")}</p>}
    {list && list.meta.totalPages > 1 && <div className="mt-4 flex items-center gap-4">
      <button type="button" disabled={page <= 1 || pending} onClick={() => { setList(null); setPage(page - 1); }}>{t("Trang trước")}</button><span>{page}/{list.meta.totalPages}</span>
      <button type="button" disabled={page >= list.meta.totalPages || pending} onClick={() => { setList(null); setPage(page + 1); }}>{t("Trang sau")}</button>
    </div>}
  </section>;
}
