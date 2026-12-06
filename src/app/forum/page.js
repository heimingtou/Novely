import ForumFeed from "@/components/forum/ForumFeed";
import { getServerI18n } from "@/lib/i18n/server";
import { getCurrentUser } from "@/server/auth/dal";
import { forumApiHref, normalizeForumFilters } from "@/lib/forum-api-model.mjs";
import { forumRequest, listForumNovelOptions } from "@/server/services/forum";

export async function generateMetadata() {
  const { t } = await getServerI18n();
  return {
    title: t("Cộng đồng đọc truyện | Novely"),
    description: t("Thảo luận truyện, chia sẻ giả thuyết và kết nối cùng cộng đồng độc giả Novely."),
  };
}

export default async function ForumPage({ searchParams }) {
  const params = await searchParams;
  const filters = normalizeForumFilters(params);
  const user = await getCurrentUser();
  const hasSession = Boolean(user);
  const requiresAuth = filters.saved && !hasSession;

  const [catResult, postsResult, novelsResult] = await Promise.allSettled([
    forumRequest("categories", null, { session: hasSession }),
    requiresAuth
      ? Promise.resolve({ data: [], meta: { page: filters.page, limit: 20, total: 0, totalPages: 0 } })
      : forumRequest("listPosts", null, { ...filters, session: hasSession }),
    listForumNovelOptions(),
  ]);

  const catData = catResult.status === "fulfilled"
    ? catResult.value
    : { categories: [], totalPosts: 0, savedCount: 0 };
  const postsData = postsResult.status === "fulfilled"
    ? postsResult.value
    : { data: [], meta: { page: filters.page, limit: 20, total: 0, totalPages: 0 } };
  const novels = novelsResult.status === "fulfilled" ? novelsResult.value : [];

  let loadError = "";
  if (catResult.status === "rejected") {
    loadError = catResult.reason?.message || "Không truy vấn được diễn đàn lúc này.";
  } else if (postsResult.status === "rejected") {
    loadError = postsResult.reason?.message || "Không truy vấn được danh sách bài viết.";
  }

  return (
    <ForumFeed
      key={forumApiHref(filters)}
      initialPosts={postsData.data || []}
      initialMeta={postsData.meta || { page: filters.page, limit: 20, total: 0, totalPages: 0 }}
      initialCategories={catData.categories || []}
      initialTotalPosts={catData.totalPosts ?? 0}
      initialSavedCount={catData.savedCount ?? 0}
      novels={novels}
      filters={filters}
      loadError={loadError}
      requiresAuth={requiresAuth}
    />
  );
}
