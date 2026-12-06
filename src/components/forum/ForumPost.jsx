"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Bookmark, BookOpen, Eye, Flag, Heart, MessageCircle, Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { forumApiHref } from "@/lib/forum-api-model.mjs";
import { ForumAvatar } from "./ForumIcons";

export function ForumSpoiler({ children, label = "Bài viết có spoiler" }) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  return (
    <div className={`forum-spoiler ${revealed ? "is-revealed" : ""}`}>
      <button type="button" className="forum-spoiler-toggle" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>
        <ShieldAlert size={17} />
        <span>{revealed ? t("Ẩn nội dung spoiler") : t(label)}</span>
        <small>{revealed ? t("Thu gọn") : t("Bấm để xem")}</small>
      </button>
      {revealed && <div className="forum-spoiler-content">{children}</div>}
    </div>
  );
}

export default function ForumPost({
  post,
  detail = false,
  busy = false,
  canReport = false,
  onLike,
  onSave,
  onEdit,
  onDelete,
  onReport,
}) {
  const { t, locale } = useI18n();
  const authorName = post.author?.username || t("Độc giả Novely");
  const category = post.category || { slug: "general", name: "General" };
  const novel = post.novel || null;
  const stats = post.stats || { likes: 0, comments: 0, views: 0 };
  const viewer = post.viewer || { liked: false, saved: false, canEdit: false, canDelete: false };

  const content = (
    <>
      {detail
        ? <h2 className="forum-post-title">{post.title}</h2>
        : <h2 className="forum-post-title"><Link href={`/forum/${post.id}`}>{post.title}</Link></h2>}
      <p className={`forum-post-body ${detail ? "" : "forum-post-excerpt"}`}>{post.content}</p>
      {!detail && <Link className="forum-read-more" href={`/forum/${post.id}`}>{t("Tham gia thảo luận")} <ArrowRight size={13} /></Link>}
    </>
  );

  return (
    <article className={`forum-post ${detail ? "forum-post-detail" : ""}`} aria-label={post.spoiler ? t("Bài viết có spoiler") : post.title}>
      <div className="forum-post-top">
        <ForumAvatar name={authorName} />
        <div className="forum-post-author">
          <strong>
            {post.author?.id
              ? <Link href={`/users/${post.author.id}`}>{authorName}</Link>
              : authorName}
          </strong>
          <div>
            {novel ? (
              <>
                <ArrowRight size={11} />
                <Link href={`/novels/${novel.slug}`}>{novel.title}</Link>
              </>
            ) : (
              <span>{t("Độc giả Novely")}</span>
            )}
          </div>
        </div>
        <time className="forum-post-date" dateTime={post.createdAt}>
          {new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
            day: "2-digit",
            month: "2-digit",
            timeZone: "Asia/Bangkok",
          }).format(new Date(post.createdAt))}
          {post.edited && <span> {t("· Đã sửa")}</span>}
        </time>
      </div>

      <div className="forum-post-main">
        <Link className="forum-category-tag" href={forumApiHref({ category: category.slug })}>
          {t(category.name)}
        </Link>
        {post.spoiler ? <ForumSpoiler>{content}</ForumSpoiler> : content}
        {detail && novel && (
          <Link className="forum-related-novel" href={`/novels/${novel.slug}`}>
            <BookOpen size={16} /> <span>{t("Đọc")} {novel.title}</span>
            <ArrowRight size={15} />
          </Link>
        )}
        <div className="forum-post-actions">
          <button
            type="button"
            className={`forum-action ${viewer.liked ? "is-liked" : ""}`}
            disabled={busy}
            aria-label={t("Thích bài viết")}
            aria-pressed={viewer.liked}
            onClick={() => onLike(post)}
          >
            <Heart size={18} fill={viewer.liked ? "currentColor" : "none"} />
            <span>{stats.likes}</span>
          </button>
          <Link className="forum-action" href={`/forum/${post.id}#comments`} aria-label={t("Bình luận ({0})", [stats.comments])}>
            <MessageCircle size={18} />
            <span>{stats.comments}</span>
          </Link>
          <span className="forum-action forum-view-count" aria-label={t("{0} lượt xem", [stats.views])}>
            <Eye size={18} />
            <span>{stats.views}</span>
          </span>
          <button
            type="button"
            className={`forum-action forum-save ${viewer.saved ? "is-saved" : ""}`}
            disabled={busy}
            aria-label={viewer.saved ? t("Bỏ lưu bài viết") : t("Lưu bài viết")}
            aria-pressed={viewer.saved}
            onClick={() => onSave(post)}
          >
            <Bookmark size={18} fill={viewer.saved ? "currentColor" : "none"} />
          </button>
        </div>

        {(viewer.canEdit || viewer.canDelete || (canReport && !viewer.canEdit)) && (
          <div className="forum-own-actions">
            {viewer.canEdit && (
              <button type="button" disabled={busy} onClick={() => onEdit(post)}>
                <Pencil size={14} /> {t("Chỉnh sửa")}
              </button>
            )}
            {viewer.canDelete && (
              <button type="button" disabled={busy} onClick={() => onDelete(post.id)}>
                <Trash2 size={14} /> {t("Xóa bài viết")}
              </button>
            )}
            {canReport && !viewer.canEdit && onReport && (
              <button type="button" disabled={busy} onClick={() => onReport(post)}>
                <Flag size={14} /> {t("Báo cáo")}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
