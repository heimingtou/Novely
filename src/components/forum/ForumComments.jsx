"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { MessageCircle, Reply, Send, Trash2 } from "lucide-react";
import { useSession } from "@/components/auth/SessionProvider";
import { accountForum, readForum } from "@/app/forum/actions";
import { forumCommentInput } from "@/lib/forum-api-model.mjs";
import { ForumAvatar } from "./ForumIcons";
import { ForumSpoiler } from "./ForumPost";
import { ForumAccount, ForumSignIn } from "./ForumAccount";

function CommentComposer({ postId, user, parentId = null, onSaved, onCancel }) {
  const { t } = useI18n();
  const [body, setBody] = useState("");
  const [spoiler, setSpoiler] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    let payload;
    try {
      payload = forumCommentInput({ content: body, parentId, spoiler });
    } catch (err) {
      setError(err.message);
      return;
    }
    setPending(true);
    setError("");
    const result = await accountForum(user.id, "createComment", postId, payload);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBody("");
    setSpoiler(false);
    onSaved(result.data);
  }

  return (
    <form className="forum-form forum-comment-form" onSubmit={submit}>
      <ForumAccount account={{ name: user.username }} />
      <label>
        {t(parentId ? "Nội dung phản hồi" : "Bình luận của bạn")}
        <textarea
          name="comment"
          required
          rows={parentId ? 2 : 3}
          maxLength={2000}
          value={body}
          disabled={pending}
          onChange={(event) => setBody(event.target.value)}
          placeholder={t(parentId ? "Viết phản hồi của bạn…" : "Thêm một góc nhìn cho cuộc trò chuyện…")}
        />
      </label>
      <div className="forum-comment-controls">
        <label className="forum-checkbox">
          <input
            type="checkbox"
            name="spoiler"
            checked={spoiler}
            disabled={pending}
            onChange={(event) => setSpoiler(event.target.checked)}
          />
          {t("Bình luận có spoiler")}
        </label>
        <div className="forum-comment-buttons">
          {onCancel && (
            <button type="button" className="forum-button" onClick={onCancel} disabled={pending}>
              {t("Hủy")}
            </button>
          )}
          <button type="submit" className="forum-button forum-primary" disabled={pending}>
            <Send size={16} /> {pending ? t("Đang gửi…") : t(parentId ? "Gửi phản hồi" : "Gửi bình luận")}
          </button>
        </div>
      </div>
      {error && <p className="forum-error" role="alert">{t(error)}</p>}
    </form>
  );
}

function CommentItem({ comment, postId, user, isReply = false, onDeleted, onReplied }) {
  const { t, locale } = useI18n();
  const [replyOpen, setReplyOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [replies, setReplies] = useState([]);
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function loadReplies() {
    setLoadingReplies(true);
    setError("");
    const res = await readForum("listComments", postId, { parentId: comment.id, page: 1 });
    setLoadingReplies(false);
    if (res.ok) setReplies(res.data?.data || []);
    else setError(res.error);
  }

  async function toggleReplies() {
    const next = !expanded;
    setExpanded(next);
    if (next && !replies.length) await loadReplies();
  }

  async function handleDelete() {
    if (!user || deleting) return;
    setDeleting(true);
    setError("");
    const res = await accountForum(user.id, "deleteComment", comment.id, { postId });
    setDeleting(false);
    if (!res.ok) { setError(res.error); return; }
    onDeleted(comment.id);
  }

  const authorName = comment.author?.username || t("Độc giả Novely");

  return (
    <article className={`forum-comment ${isReply ? "is-reply" : ""}`}>
      <ForumAvatar name={comment.deleted ? "?" : authorName} small />
      <div className="forum-comment-main">
        {comment.deleted ? (
          <p className="forum-muted">{t("Bình luận đã xóa.")}</p>
        ) : (
          <>
            <div className="forum-comment-author">
              <strong>{authorName}</strong>
              <time dateTime={comment.createdAt}>
                {new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                  timeZone: "Asia/Bangkok",
                }).format(new Date(comment.createdAt))}
              </time>
            </div>
            {comment.spoiler
              ? <ForumSpoiler label={t("Bình luận có spoiler")}><p>{comment.content}</p></ForumSpoiler>
              : <p>{comment.content}</p>}
            <div className="forum-comment-meta-actions">
              {user && !isReply && (
                <button type="button" className="forum-delete-comment" onClick={() => setReplyOpen(!replyOpen)}>
                  <Reply size={13} /> {t("Trả lời")}
                </button>
              )}
              {comment.viewer?.canDelete && (
                <button
                  type="button"
                  className="forum-delete-comment"
                  disabled={deleting}
                  aria-label={t("Xóa bình luận của tôi")}
                  onClick={handleDelete}
                >
                  <Trash2 size={13} /> {t("Xóa")}
                </button>
              )}
            </div>
          </>
        )}

        {error && <p className="forum-error" role="alert">{t(error)}</p>}

        {replyOpen && !comment.deleted && user && (
          <CommentComposer
            postId={postId}
            user={user}
            parentId={comment.id}
            onCancel={() => setReplyOpen(false)}
            onSaved={(createdReply) => {
              setReplyOpen(false);
              setExpanded(true);
              setReplies((current) => [...current, createdReply]);
              onReplied(comment.id);
            }}
          />
        )}

        {!isReply && (comment.replyCount > 0 || replies.length > 0) && (
          <button type="button" className="forum-delete-comment" aria-expanded={expanded} onClick={toggleReplies}>
            {t("Phản hồi")} ({Math.max(comment.replyCount || 0, replies.length)})
          </button>
        )}

        {expanded && (
          <div className="forum-comment-replies">
            {loadingReplies && <p className="forum-muted">{t("Đang tải…")}</p>}
            {replies.map((reply) => (
              <CommentItem
                key={reply.id}
                comment={reply}
                postId={postId}
                user={user}
                isReply
                onDeleted={(replyId) => {
                  setReplies((current) => current.map((item) => item.id === replyId ? { ...item, deleted: true, author: null, content: null } : item));
                  onDeleted(replyId, comment.id);
                }}
                onReplied={() => {}}
              />
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

export default function ForumComments({ postId, initialData, initialCount = 0, onCountChange }) {
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useSession();

  const [comments, setComments] = useState(initialData?.data || []);
  const [meta, setMeta] = useState(initialData?.meta || { page: 1, limit: 20, total: 0, totalPages: 0 });
  const [totalCount, setTotalCount] = useState(initialCount);
  const [loadingPage, setLoadingPage] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadPage = useCallback(async (page) => {
    setLoadingPage(true);
    setError("");
    const res = await readForum("listComments", postId, { page });
    setLoadingPage(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setComments(res.data?.data || []);
    setMeta(res.data?.meta || { page, limit: 20, total: 0, totalPages: 0 });
  }, [postId]);

  function handleCreated(created) {
    setComments((current) => [...current, created]);
    setTotalCount((c) => c + 1);
    onCountChange?.(1);
    setNotice("Đã đăng bình luận.");
  }

  function handleDeleted(commentId, parentCommentId = null) {
    setComments((current) => current.map((item) => {
      if (item.id === commentId) return { ...item, deleted: true, author: null, content: null };
      if (parentCommentId && item.id === parentCommentId) {
        return { ...item, replyCount: Math.max(0, (item.replyCount || 1) - 1) };
      }
      return item;
    }));
    setTotalCount((c) => Math.max(0, c - 1));
    onCountChange?.(-1);
    setNotice("Đã xóa bình luận.");
  }

  function handleReplied(parentCommentId) {
    setComments((current) => current.map((item) => item.id === parentCommentId
      ? { ...item, replyCount: (item.replyCount || 0) + 1 }
      : item));
    setTotalCount((c) => c + 1);
    onCountChange?.(1);
    setNotice("Đã gửi phản hồi.");
  }

  return (
    <section id="comments" className="forum-comments" aria-labelledby="forum-comments-title">
      <div className="forum-section-heading">
        <h2 id="forum-comments-title"><MessageCircle size={19} /> {t("Cuộc trò chuyện")}</h2>
        <span className="forum-count">{totalCount}</span>
      </div>

      {user ? (
        <CommentComposer postId={postId} user={user} onSaved={handleCreated} />
      ) : (
        <ForumSignIn
          comment
          ready
          onSignIn={() => router.push(`/auth?next=${encodeURIComponent(`/forum/${postId}#comments`)}`)}
        />
      )}

      <p className="forum-status" role="status">{notice ? t(notice) : ""}</p>
      {error && <p className="forum-error" role="alert">{t(error)}</p>}
      {!comments.length && !loadingPage && <p className="forum-empty-comment">{t("Chưa có bình luận. Hãy bắt đầu cuộc trò chuyện!")}</p>}

      <div className="forum-comment-list" aria-busy={loadingPage}>
        {comments.map((comment) => (
          <CommentItem
            key={comment.id}
            comment={comment}
            postId={postId}
            user={user}
            onDeleted={handleDeleted}
            onReplied={handleReplied}
          />
        ))}
      </div>

      {meta.totalPages > 1 && (
        <div className="forum-pagination">
          <button type="button" className="forum-button" disabled={loadingPage || meta.page <= 1} onClick={() => loadPage(meta.page - 1)}>
            {t("Trang trước")}
          </button>
          <span>{meta.page}/{meta.totalPages}</span>
          <button type="button" className="forum-button" disabled={loadingPage || meta.page >= meta.totalPages} onClick={() => loadPage(meta.page + 1)}>
            {t("Trang sau")}
          </button>
        </div>
      )}
    </section>
  );
}
