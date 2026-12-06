"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Clock3, Flame, LogIn, Search, SearchX } from "lucide-react";
import { useSession } from "@/components/auth/SessionProvider";
import { accountForum } from "@/app/forum/actions";
import { forumApiHref } from "@/lib/forum-api-model.mjs";
import ForumShell from "./ForumShell";
import ForumPost from "./ForumPost";
import PostComposer from "./PostComposer";
import ReportDialog from "./ReportDialog";

export default function ForumFeed({
  initialPosts = [],
  initialMeta = { page: 1, limit: 20, total: 0, totalPages: 0 },
  initialCategories = [],
  initialTotalPosts = 0,
  initialSavedCount = 0,
  novels = [],
  filters,
  loadError = "",
  requiresAuth = false,
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useSession();

  const [posts, setPosts] = useState(initialPosts);
  const [totalPosts, setTotalPosts] = useState(initialTotalPosts);
  const [savedCount, setSavedCount] = useState(initialSavedCount);
  const [composer, setComposer] = useState(null);
  const [reportingPost, setReportingPost] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const selected = initialCategories.find((category) => category.slug === filters.category) || null;
  const featuredNovel = novels[0] || null;

  function requireAuthRedirect() {
    router.push(`/auth?next=${encodeURIComponent(forumApiHref(filters))}`);
  }

  async function handleLike(post) {
    if (!user) { requireAuthRedirect(); return; }
    if (busyId) return;
    setBusyId(post.id);
    setError("");
    const op = post.viewer?.liked ? "unlikePost" : "likePost";
    const result = await accountForum(user.id, op, post.id, { reactionType: "like" });
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPosts((current) => current.map((item) => item.id === post.id ? {
      ...item,
      stats: { ...item.stats, likes: result.data.count },
      viewer: { ...item.viewer, liked: result.data.liked, reactionType: result.data.reactionType },
    } : item));
  }

  async function handleSave(post) {
    if (!user) { requireAuthRedirect(); return; }
    if (busyId) return;
    setBusyId(post.id);
    setError("");
    const op = post.viewer?.saved ? "unsavePost" : "savePost";
    const result = await accountForum(user.id, op, post.id);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSavedCount(result.data.savedCount);
    setNotice(result.data.saved ? "Đã lưu bài viết vào tài khoản." : "Đã bỏ lưu bài viết.");
    if (filters.saved && !result.data.saved) {
      setPosts((current) => current.filter((item) => item.id !== post.id));
    } else {
      setPosts((current) => current.map((item) => item.id === post.id ? {
        ...item,
        viewer: { ...item.viewer, saved: result.data.saved },
      } : item));
    }
  }

  async function handleDelete(postId) {
    if (!user || busyId) return;
    setBusyId(postId);
    setError("");
    const result = await accountForum(user.id, "deletePost", postId);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPosts((current) => current.filter((item) => item.id !== postId));
    setTotalPosts((count) => Math.max(0, count - 1));
    setNotice("Đã xóa bài viết.");
    router.refresh();
  }

  async function handleReport(postId, reason) {
    if (!user) { requireAuthRedirect(); return { ok: false }; }
    setBusyId(postId);
    const result = await accountForum(user.id, "reportPost", postId, { reason });
    setBusyId(null);
    if (result.ok) {
      setNotice("Đã gửi báo cáo bài viết. Cảm ơn bạn đã góp phần giữ cộng đồng lành mạnh.");
    }
    return result;
  }

  return (
    <ForumShell
      categories={initialCategories}
      totalPosts={totalPosts}
      savedCount={savedCount}
      filters={filters}
      featuredNovel={featuredNovel}
      loadError={loadError || error}
      onCompose={() => setComposer({})}
    >
      <div className="forum-feed-card">
        <div className="forum-feed-tabs">
          <nav aria-label={t("Sắp xếp bài viết")}>
            <Link
              href={forumApiHref({ ...filters, sort: "trending", page: 1 })}
              aria-current={filters.sort === "trending" ? "page" : undefined}
            >
              <Flame size={17} /> {t("Trending")}
            </Link>
            <Link
              href={forumApiHref({ ...filters, sort: "latest", page: 1 })}
              aria-current={filters.sort === "latest" ? "page" : undefined}
            >
              <Clock3 size={17} /> {t("Latest")}
            </Link>
          </nav>
          <span>{initialMeta.total ?? posts.length} {t("bài viết")}</span>
        </div>

        <div className="forum-feed-controls">
          <div>
            <h2>{filters.saved ? t("Bài viết đã lưu") : t(selected?.name || "Dành cho người yêu truyện")}</h2>
            <p>{t(selected?.description || "Những góc nhìn mới luôn bắt đầu từ một cuộc trò chuyện.")}</p>
          </div>
          <form
            className="forum-search"
            role="search"
            aria-label={t("Tìm trong cộng đồng")}
            onSubmit={(event) => {
              event.preventDefault();
              router.push(forumApiHref({ ...filters, query: String(new FormData(event.currentTarget).get("q") || ""), page: 1 }));
            }}
          >
            <Search size={17} />
            <input
              key={filters.query}
              name="q"
              maxLength={100}
              defaultValue={filters.query}
              aria-label={t("Tìm bài viết")}
              placeholder={t("Tìm câu chuyện, tác giả, truyện…")}
            />
            <button type="submit" aria-label={t("Tìm kiếm bài viết")}><ArrowRight size={16} /></button>
          </form>
          {filters.query && (
            <p className="forum-search-result">
              {t("Kết quả cho “")}{filters.query}” · <Link href={forumApiHref({ ...filters, query: "", page: 1 })}>{t("Xóa tìm kiếm")}</Link>
            </p>
          )}
        </div>

        <p className="forum-status" role="status">{notice ? t(notice) : ""}</p>

        <div className="forum-feed-list">
          {requiresAuth ? (
            <div className="forum-empty">
              <LogIn size={34} />
              <h3>{t("Đăng nhập để xem bài viết đã lưu")}</h3>
              <p>{t("Danh sách bài viết đã lưu được đồng bộ với tài khoản Novely của bạn.")}</p>
              <Link className="forum-button forum-primary" href={`/auth?next=${encodeURIComponent(forumApiHref(filters))}`}>
                {t("Đăng nhập")}
              </Link>
            </div>
          ) : (
            <>
              {!posts.length && (
                <div className="forum-empty">
                  <SearchX size={34} />
                  <h3>{filters.saved ? t("Chưa có bài viết đã lưu") : t("Chưa tìm thấy cuộc trò chuyện")}</h3>
                  <p>
                    {filters.saved
                      ? t("Bấm biểu tượng bookmark ở bài viết để giữ lại và đọc sau.")
                      : t("Thử một từ khóa khác hoặc bắt đầu bài viết đầu tiên trong chủ đề này.")}
                  </p>
                  <Link className="forum-button" href="/forum">{t("Xem tất cả bài viết")}</Link>
                </div>
              )}
              {posts.map((post) => (
                <ForumPost
                  key={post.id}
                  post={post}
                  busy={busyId === post.id}
                  canReport={Boolean(user)}
                  onLike={handleLike}
                  onSave={handleSave}
                  onEdit={(target) => setComposer({ post: target })}
                  onDelete={handleDelete}
                  onReport={(target) => setReportingPost(target)}
                />
              ))}
            </>
          )}
        </div>

        {initialMeta.totalPages > 1 && (
          <div className="forum-pagination">
            {filters.page > 1 ? (
              <Link className="forum-button" href={forumApiHref({ ...filters, page: filters.page - 1 })}>
                {t("Trang trước")}
              </Link>
            ) : (
              <span className="forum-button is-disabled" aria-disabled="true">{t("Trang trước")}</span>
            )}
            <span>{filters.page}/{initialMeta.totalPages}</span>
            {filters.page < initialMeta.totalPages ? (
              <Link className="forum-button" href={forumApiHref({ ...filters, page: filters.page + 1 })}>
                {t("Trang sau")}
              </Link>
            ) : (
              <span className="forum-button is-disabled" aria-disabled="true">{t("Trang sau")}</span>
            )}
          </div>
        )}

        {posts.length > 0 && (
          <p className="forum-feed-end">
            {t("Bạn đã xem hết các bài viết trong danh sách này.")}
            <span>{t("Câu chuyện tiếp theo có thể bắt đầu từ bạn.")}</span>
          </p>
        )}
      </div>

      {composer && (
        <PostComposer
          post={composer.post}
          category={selected?.slug || "general"}
          categories={initialCategories}
          novels={novels}
          onClose={() => setComposer(null)}
          onSaved={(savedPost) => {
            setComposer(null);
            if (composer.post) {
              setPosts((current) => current.map((item) => item.id === savedPost.id ? savedPost : item));
              setNotice("Đã cập nhật bài viết.");
              router.refresh();
            } else {
              router.push(`/forum/${savedPost.id}`);
            }
          }}
        />
      )}

      {reportingPost && (
        <ReportDialog
          post={reportingPost}
          pending={busyId === reportingPost.id}
          onSubmit={handleReport}
          onClose={() => setReportingPost(null)}
        />
      )}
    </ForumShell>
  );
}
