"use client";
import { useCallback, useEffect, useState } from "react";
import { LogIn, MessageCircle, Send, Trash2, UserRound } from "lucide-react";
import { useI18n } from "@/components/i18n/LocaleProvider";
import { useSession } from "@/components/auth/SessionProvider";
import { useRouter } from "next/navigation";
import { readSocial, accountSocial } from "@/app/social/actions";
import { commentText } from "@/lib/social-model.mjs";
import SocialLike from "@/components/social/SocialLike";
import { useSocialScope } from "@/components/social/useSocialScope";

export default function ReaderDiscussion({ chapterId }) {
  const { user } = useSession();
  return <Discussion key={`${user?.id ?? "guest"}:${chapterId}`} chapterId={chapterId} user={user} />;
}
function Discussion({ chapterId, user }) {
  const { t } = useI18n(), router = useRouter();
  const changed = useCallback(() => window.dispatchEvent(new CustomEvent("novely-comments-refresh", { detail: chapterId })), [chapterId]);
  return <section id="chapter-discussion" className="reader-panel reader-discussion" aria-labelledby="discussion-heading">
    <div className="reader-reaction-section"><span className="reader-eyebrow">{t("GẤP LẠI MỘT TRANG SÁCH")}</span><h2>{t("Bạn thấy chương này thế nào?")}</h2>
      <div className="reader-reactions"><SocialLike kind="chapter" target={chapterId} className="reader-button" /></div>
    </div>
    <div className="reader-section-heading"><h2 id="discussion-heading"><MessageCircle size={21} /> {t("Bình luận")}</h2></div>
    {user ? <CommentForm chapterId={chapterId} accountId={user.id} name={user.username} onSaved={changed} /> :
      <div className="reader-comment-login"><p>{t("Vui lòng đăng nhập để bình luận.")}</p><button type="button" className="reader-button" onClick={() => router.push(`/auth?next=${encodeURIComponent(window.location.pathname)}`)}><LogIn size={17} />{t("Đăng nhập")}</button></div>}
    <CommentList chapterId={chapterId} user={user} changed={changed} />
  </section>;
}
function CommentForm({ chapterId, accountId, parentId = null, name, initial = "", editingId, onSaved, onCancel }) {
  const { t } = useI18n();
  const [content, setContent] = useState(initial), [error, setError] = useState(""), [uncertain, setUncertain] = useState(false);
  const { mutate, pending } = useSocialScope(accountId, editingId ?? parentId ?? chapterId);
  async function submit(event) {
    event.preventDefault();
    let text;
    try { text = commentText(content); } catch (error) { setError(error.message); return; }
    const result = await mutate(() => accountSocial(accountId, editingId ? "editComment" : "createComment", editingId ?? chapterId, { content: text, parentId }));
    if (!result) return;
    if (result.ok) { setContent(""); setError(""); onSaved(); }
    else {
      setError(result.error);
      // Never replay an uncertain POST. Reconcile the list, require explicit reload.
      if (result.status === 503) { setUncertain(true); window.dispatchEvent(new CustomEvent("novely-comments-refresh", { detail: chapterId })); }
    }
  }
  return <form className="reader-comment-form" onSubmit={submit}>
    <p className="reader-comment-account"><UserRound size={17} />{name}</p>
    <textarea name="chapterComment" aria-label={t(editingId ? "Sửa bình luận" : parentId ? "Nội dung phản hồi" : "Nội dung bình luận")} rows={3} value={content} disabled={pending || uncertain} onChange={e => setContent(e.target.value)} />
    <div className="reader-comment-footer"><span className="reader-caption">{[...content.trim()].length}/1500</span>
      <button type="submit" className="reader-button reader-button-primary" disabled={pending || uncertain}><Send size={17} />{t(editingId ? "Lưu bình luận" : parentId ? "Gửi phản hồi" : "Gửi bình luận")}</button>
      {onCancel && <button type="button" className="reader-button" onClick={onCancel}>{t("Hủy")}</button>}
    </div>
    {error && <p role="status" className="reader-caption">{t(error)}</p>}
  </form>;
}
function CommentList({ chapterId, user, changed, parentId = null }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1), [data, setData] = useState(null), [error, setError] = useState(""), [reload, setReload] = useState(0);
  const { read } = useSocialScope(user?.id ?? null, `${chapterId}:${parentId}:${page}:${reload}`);
  useEffect(() => {
    const refresh = event => { if (event.detail === chapterId) setReload(v => v + 1); };
    window.addEventListener("novely-comments-refresh", refresh);
    return () => window.removeEventListener("novely-comments-refresh", refresh);
  }, [chapterId]);
  useEffect(() => {
    read(() => readSocial("comments", chapterId, { page, parentId })).then(result => {
      if (!result) return;
      if (result.ok) { setData(result.data); setError(""); } else setError(result.error);
    });
  }, [read, chapterId, page, parentId]);
  return <div className="reader-comments" data-comment-parent={parentId ?? "root"}>
    {error && <p role="status">{t(error)}</p>}
    {!data && !error && <p className="reader-caption">{t("Đang tải…")}</p>}
    {data?.data.map(item => <Comment key={item.id} item={item} chapterId={chapterId} user={user} changed={changed} />)}
    {data?.data.length === 0 && <p className="reader-caption">{t("Chưa có bình luận.")}</p>}
    {data && data.meta.totalPages > 1 && <div className="reader-comment-footer">
      <button type="button" className="reader-button" disabled={page <= 1} onClick={() => { setData(null); setPage(page - 1); }}>{t("Trang trước")}</button>
      <span>{page}/{data.meta.totalPages}</span><button type="button" className="reader-button" disabled={page >= data.meta.totalPages} onClick={() => { setData(null); setPage(page + 1); }}>{t("Trang sau")}</button>
    </div>}
  </div>;
}
function Comment({ item, chapterId, user, changed }) {
  const { t, locale } = useI18n();
  const [reply, setReply] = useState(false), [edit, setEdit] = useState(false), [expanded, setExpanded] = useState(false), [error, setError] = useState("");
  const { mutate, pending } = useSocialScope(user?.id ?? null, item.id);
  const own = user && item.author?.id === user.id;
  async function remove() {
    const result = await mutate(() => accountSocial(user.id, "deleteComment", item.id));
    if (!result) return;
    if (result.ok) changed(); else { setError(result.error); if (result.status === 503) window.dispatchEvent(new CustomEvent("novely-comments-refresh", { detail: chapterId })); }
  }
  return <article className="reader-comment" data-comment-id={item.id}>
    {item.deleted ? <p className="reader-caption">{t("Bình luận đã xóa.")}</p> : <>
      <strong>{item.author?.username}</strong><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(locale === "en" ? "en-US" : "vi-VN")}</time>
      {edit ? <CommentForm chapterId={chapterId} accountId={user.id} name={user.username} initial={item.content} editingId={item.id} onSaved={() => { setEdit(false); changed(); }} onCancel={() => setEdit(false)} /> : <p>{item.content}</p>}
      <div className="reader-comment-footer">
        {user && item.parentId == null && <button type="button" className="reader-button" onClick={() => setReply(!reply)}>{t("Trả lời")}</button>}
        {own && <button type="button" className="reader-button" disabled={pending} onClick={() => setEdit(!edit)}>{t("Sửa bình luận")}</button>}
        {(own || user?.role === "admin") && <button type="button" aria-label={t("Xóa bình luận")} className="reader-button" disabled={pending} onClick={remove}><Trash2 size={15} />{t("Xóa")}</button>}
      </div>
    </>}
    {error && <p role="status">{t(error)}</p>}
    {reply && !item.deleted && <CommentForm chapterId={chapterId} accountId={user.id} name={user.username} parentId={item.id} onSaved={() => { setReply(false); setExpanded(true); changed(); }} onCancel={() => setReply(false)} />}
    {/* Count is active direct replies only. A zero can still have tombstones
        leading to deeper legacy replies, so every node remains expandable. */}
    <button type="button" className="reader-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t("Phản hồi")} ({item.replyCount})</button>
    {expanded && <CommentList chapterId={chapterId} parentId={item.id} user={user} changed={changed} />}
  </article>;
}
