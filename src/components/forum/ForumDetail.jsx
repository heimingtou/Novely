"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, MessageCircle } from "lucide-react";
import { useSession } from "@/components/auth/SessionProvider";
import { accountForum } from "@/app/forum/actions";
import ForumShell from "./ForumShell";
import ForumPost from "./ForumPost";
import ForumComments from "./ForumComments";
import PostComposer from "./PostComposer";
import ReportDialog from "./ReportDialog";

export default function ForumDetail({
  postId,
  initialPost = null,
  initialComments = { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } },
  initialCategories = [],
  initialTotalPosts = 0,
  initialSavedCount = 0,
  novels = [],
  loadError = "",
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useSession();

  const [post, setPost] = useState(initialPost);
  const [savedCount, setSavedCount] = useState(initialSavedCount);
  const [composer, setComposer] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const viewedPost = useRef(null);

  useEffect(() => {
    if (!initialPost || viewedPost.current === initialPost.id) return;
    viewedPost.current = initialPost.id;
    accountForum(user?.id ?? null, "viewPost", initialPost.id).then((result) => {
      if (result?.ok && typeof result.data?.views === "number") {
        setPost((current) => current ? { ...current, stats: { ...current.stats, views: result.data.views } } : current);
      }
    });
  }, [initialPost, user?.id]);

  function requireAuthRedirect() {
    router.push(`/auth?next=${encodeURIComponent(`/forum/${postId}`)}`);
  }

  async function handleLike(target) {
    if (!user) { requireAuthRedirect(); return; }
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await accountForum(user.id, target.viewer?.liked ? "unlikePost" : "likePost", target.id, { reactionType: "like" });
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setPost((current) => current ? {
      ...current,
      stats: { ...current.stats, likes: result.data.count },
      viewer: { ...current.viewer, liked: result.data.liked, reactionType: result.data.reactionType },
    } : current);
  }

  async function handleSave(target) {
    if (!user) { requireAuthRedirect(); return; }
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await accountForum(user.id, target.viewer?.saved ? "unsavePost" : "savePost", target.id);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    setSavedCount(result.data.savedCount);
    setNotice(result.data.saved ? "Đã lưu bài viết vào tài khoản." : "Đã bỏ lưu bài viết.");
    setPost((current) => current ? {
      ...current,
      viewer: { ...current.viewer, saved: result.data.saved },
    } : current);
  }

  async function handleDelete(targetId) {
    if (!user || busy) return;
    setBusy(true);
    setError("");
    const result = await accountForum(user.id, "deletePost", targetId);
    setBusy(false);
    if (!result.ok) { setError(result.error); return; }
    router.push("/forum?sort=latest");
    router.refresh();
  }

  async function handleReport(targetId, reason) {
    if (!user) { requireAuthRedirect(); return { ok: false }; }
    setBusy(true);
    const result = await accountForum(user.id, "reportPost", targetId, { reason });
    setBusy(false);
    if (result.ok) {
      setNotice("Đã gửi báo cáo bài viết. Cảm ơn bạn đã góp phần giữ cộng đồng lành mạnh.");
    }
    return result;
  }

  return (
    <ForumShell
      detail
      categories={initialCategories}
      totalPosts={initialTotalPosts}
      savedCount={savedCount}
      featuredNovel={novels[0] || null}
      loadError={loadError || error}
      onCompose={() => setComposer({})}
    >
      <Link className="forum-back-link" href="/forum"><ArrowLeft size={16} /> {t("Về cộng đồng")}</Link>
      {notice && <p className="forum-status" role="status">{t(notice)}</p>}
      <div className="forum-detail-card">
        {!post && (
          <div className="forum-empty">
            <MessageCircle size={34} />
            <h2>{t("Không tìm thấy bài viết")}</h2>
            <p>{t("Bài viết có thể đã bị xóa hoặc không còn tồn tại.")}</p>
            <Link className="forum-button" href="/forum">{t("Về cộng đồng")}</Link>
          </div>
        )}
        {post && (
          <>
            <ForumPost
              key={post.id}
              detail
              post={post}
              busy={busy}
              canReport={Boolean(user)}
              onLike={handleLike}
              onSave={handleSave}
              onEdit={(target) => setComposer({ post: target })}
              onDelete={handleDelete}
              onReport={() => setReporting(true)}
            />
            <ForumComments
              key={`${post.id}:${user?.id ?? "guest"}`}
              postId={post.id}
              initialData={initialComments}
              initialCount={post.stats?.comments ?? 0}
              onCountChange={(delta) => setPost((current) => current ? {
                ...current,
                stats: { ...current.stats, comments: Math.max(0, (current.stats?.comments ?? 0) + delta) },
              } : current)}
            />
          </>
        )}
      </div>

      {composer && (
        <PostComposer
          post={composer.post}
          categories={initialCategories}
          novels={novels}
          onClose={() => setComposer(null)}
          onSaved={(savedPost) => {
            setComposer(null);
            if (savedPost.id !== postId) {
              router.push(`/forum/${savedPost.id}`);
            } else {
              setPost(savedPost);
              setNotice("Đã cập nhật bài viết.");
              router.refresh();
            }
          }}
        />
      )}

      {reporting && post && (
        <ReportDialog
          post={post}
          pending={busy}
          onSubmit={handleReport}
          onClose={() => setReporting(false)}
        />
      )}
    </ForumShell>
  );
}
