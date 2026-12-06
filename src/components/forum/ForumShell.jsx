"use client";
import { useI18n } from "@/components/i18n/LocaleProvider";

import Link from "next/link";
import { ArrowRight, Bookmark, BookOpen, ChevronRight, Compass, MessageCircle, PenLine, ShieldCheck } from "lucide-react";
import { forumApiHref } from "@/lib/forum-api-model.mjs";
import ForumIcon from "./ForumIcons";

export default function ForumShell({
  children,
  categories = [],
  totalPosts = 0,
  savedCount = 0,
  filters = {},
  featuredNovel = null,
  onCompose,
  detail = false,
  composeDisabled = false,
  loadError = "",
}) {
  const { t, locale } = useI18n();
  const selected = categories.find((category) => category.slug === filters?.category) || null;
  const quickTopics = categories.filter((category) => ["novel-discussion", "theory", "find-a-novel"].includes(category.slug));

  return (
    <div className="novely-forum" lang={locale}>
      <div className="forum-page-heading">
        <div>
          <span className="forum-eyebrow">{t("NOVELY COMMUNITY")}</span>
          <h1>{detail ? t("Một cuộc trò chuyện hay") : t("Câu chuyện còn tiếp, cùng nhau.")}</h1>
          <p>{t("Một nơi để chia sẻ, khám phá và gặp những người yêu trang sách.")}</p>
        </div>
        <button type="button" className="forum-button forum-primary" disabled={composeDisabled} onClick={onCompose}>
          <PenLine size={18} /> {t("Viết bài")}
        </button>
      </div>

      <div className="forum-layout">
        <aside className="forum-sidebar" aria-label={t("Điều hướng cộng đồng")}>
          <div className="forum-sidebar-title">
            <span className="forum-community-icon"><MessageCircle size={21} /></span>
            <div>
              <strong>{t("Góc của độc giả")}</strong>
              <span>{t("Những câu chuyện kết nối")}</span>
            </div>
          </div>
          <nav className="forum-category-nav" aria-label={t("Chủ đề cộng đồng")}>
            <Link
              className={!selected && !filters?.saved && !detail ? "is-active" : ""}
              aria-current={!selected && !filters?.saved && !detail ? "page" : undefined}
              href={forumApiHref({ ...filters, category: "all", saved: false, page: 1 })}
            >
              <Compass size={18} />
              <span>{t("Tất cả chủ đề")}</span>
              <small>{totalPosts}</small>
            </Link>
            <span className="forum-nav-caption">{t("KHÁM PHÁ")}</span>
            {categories.map((category) => (
              <Link
                key={category.slug}
                className={selected?.slug === category.slug ? "is-active" : ""}
                aria-current={selected?.slug === category.slug ? "page" : undefined}
                href={forumApiHref({ ...filters, category: category.slug, saved: false, page: 1 })}
              >
                <ForumIcon name={category.icon} />
                <span>{t(category.name)}</span>
                <small>{category.postCount ?? 0}</small>
              </Link>
            ))}
            <Link
              className={filters?.saved ? "is-active" : ""}
              aria-current={filters?.saved ? "page" : undefined}
              href={forumApiHref({ ...filters, category: "all", saved: true, page: 1 })}
            >
              <Bookmark size={18} />
              <span>{t("Bài đã lưu")}</span>
              <small>{savedCount}</small>
            </Link>
          </nav>
          <div className="forum-sidebar-note">
            <ShieldCheck size={17} />
            <p>{t("Một góc trò chuyện tử tế bắt đầu từ cách mình lắng nghe.")}</p>
          </div>
        </aside>

        <div className="forum-center">
          {loadError && <p className="forum-storage-warning" role="alert">{t(loadError)}</p>}
          {children}
        </div>

        <aside className="forum-discover" aria-label={t("Khám phá cùng cộng đồng")}>
          {featuredNovel ? (
            <section className="forum-reading-card">
              <span className="forum-eyebrow">{t("ĐỌC CÙNG NHAU")}</span>
              <div className="forum-book-art" aria-hidden="true">
                <BookOpen size={40} />
                <span>{featuredNovel.title}</span>
                {featuredNovel.author && <small>{featuredNovel.author}</small>}
              </div>
              <h2>{featuredNovel.title}</h2>
              <p>{featuredNovel.description || t("Khám phá câu chuyện đang được độc giả quan tâm trên Novely.")}</p>
              <Link href={`/novels/${featuredNovel.slug}`}>
                {t("Khám phá truyện")} <ArrowRight size={15} />
              </Link>
            </section>
          ) : (
            <section className="forum-reading-card">
              <span className="forum-eyebrow">{t("ĐỌC CÙNG NHAU")}</span>
              <h2>{t("Khám phá kho truyện Novely")}</h2>
              <p>{t("Tìm kiếm tác phẩm yêu thích và chia sẻ cảm nhận cùng cộng đồng.")}</p>
              <Link href="/search">
                {t("Khám phá truyện")} <ArrowRight size={15} />
              </Link>
            </section>
          )}
          <section className="forum-community-guide">
            <h2>{t("Cùng giữ góc này dễ thương")}</h2>
            <p><span>01</span>{t("Tôn trọng những góc nhìn khác nhau.")}</p>
            <p><span>02</span>{t("Đánh dấu spoiler trước khi chia sẻ tình tiết.")}</p>
            <p><span>03</span>{t("Giới thiệu truyện đúng chủ đề để mọi người dễ tìm.")}</p>
          </section>
          {quickTopics.length > 0 && (
            <section className="forum-quick-topics">
              <h2>{t("Bắt đầu từ một chủ đề")}</h2>
              {quickTopics.map((category) => (
                <Link href={forumApiHref({ category: category.slug })} key={category.slug}>
                  <span>{t(category.label || category.name)}</span>
                  <ChevronRight size={14} />
                </Link>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
