"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Send, ShieldAlert } from "lucide-react";
import { useSession } from "@/components/auth/SessionProvider";
import { accountForum } from "@/app/forum/actions";
import { forumPostInput } from "@/lib/forum-api-model.mjs";
import ForumDialog from "./ForumDialog";
import { ForumAccount, ForumSignIn } from "./ForumAccount";

export default function PostComposer({
  post,
  category = "general",
  categories = [],
  novels = [],
  onClose,
  onSaved,
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useSession();

  const [selectedCategory, setSelectedCategory] = useState(post?.category?.slug || category || categories[0]?.slug || "general");
  const [selectedNovelId, setSelectedNovelId] = useState(post?.novel?.id ? String(post.novel.id) : "");
  const [title, setTitle] = useState(post?.title || "");
  const [body, setBody] = useState(post?.content || "");
  const [spoiler, setSpoiler] = useState(Boolean(post?.spoiler));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    if (!user) { setError("Vui lòng đăng nhập để đăng bài."); return; }
    if (pending) return;

    let payload;
    try {
      payload = forumPostInput({
        category: selectedCategory,
        novelId: selectedNovelId ? Number(selectedNovelId) : null,
        title,
        content: body,
        spoiler,
      });
    } catch (err) {
      setError(err.message);
      return;
    }

    setPending(true);
    setError("");
    const result = await accountForum(user.id, post ? "editPost" : "createPost", post?.id ?? null, payload);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved(result.data);
  }

  return (
    <ForumDialog title={post ? t("Chỉnh sửa bài viết") : t("Chia sẻ một câu chuyện")} onClose={onClose}>
      <p className="forum-muted">{t("Chia sẻ cảm nhận, đặt câu hỏi hoặc giới thiệu một tác phẩm.")}</p>
      {user ? (
        <form className="forum-form" onSubmit={submit}>
          <ForumAccount account={{ name: user.username }} />
          <label>
            {t("Chủ đề")}
            <select
              name="category"
              aria-label={t("Chủ đề")}
              required
              disabled={pending}
              value={selectedCategory}
              onChange={(event) => setSelectedCategory(event.target.value)}
            >
              {categories.map((item) => (
                <option value={item.slug} key={item.slug}>{t(item.name)}</option>
              ))}
            </select>
          </label>
          <label>
            {t("Truyện liên quan")} <span className="forum-optional">{t("không bắt buộc")}</span>
            <select
              name="novel"
              aria-label={t("Truyện liên quan")}
              disabled={pending}
              value={selectedNovelId}
              onChange={(event) => setSelectedNovelId(event.target.value)}
            >
              <option value="">{t("Không gắn với truyện cụ thể")}</option>
              {novels.map((novel) => (
                <option value={String(novel.id)} key={novel.id}>{novel.title}</option>
              ))}
            </select>
          </label>
          <label>
            {t("Tiêu đề")}
            <input
              name="title"
              required
              maxLength={150}
              disabled={pending}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t("Bạn muốn cùng mọi người nói về điều gì?")}
            />
          </label>
          <span className="forum-field-count">{[...title].length}/150</span>
          <label>
            {t("Nội dung")}
            <textarea
              name="body"
              required
              rows={6}
              maxLength={5000}
              disabled={pending}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={t("Viết những suy nghĩ của bạn…")}
            />
          </label>
          <span className="forum-field-count">{[...body].length}/5.000</span>
          <label className="forum-checkbox">
            <input
              type="checkbox"
              name="spoiler"
              disabled={pending}
              checked={spoiler}
              onChange={(event) => setSpoiler(event.target.checked)}
            />
            <ShieldAlert size={17} /> {t("Nội dung có spoiler (tiết lộ tình tiết)")}
          </label>
          {error && <p role="alert" className="forum-error">{t(error)}</p>}
          <div className="forum-form-footer">
            <p className="forum-muted">{t("Bài viết sẽ được lưu và chia sẻ với cộng đồng Novely.")}</p>
            <button type="submit" className="forum-button forum-primary" disabled={pending || !categories.length}>
              <Send size={17} /> {pending ? t("Đang lưu…") : post ? t("Lưu thay đổi") : t("Đăng bài")}
            </button>
          </div>
        </form>
      ) : (
        <ForumSignIn
          ready
          onSignIn={() => router.push(`/auth?next=${encodeURIComponent("/forum")}`)}
        />
      )}
    </ForumDialog>
  );
}
