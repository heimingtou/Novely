import { getServerI18n } from "@/lib/i18n/server";
import ForumDetail from "@/components/forum/ForumDetail";
import { forumBigIntId } from "@/lib/forum-api-model.mjs";
import { getCurrentUser } from "@/server/auth/dal";
import { forumRequest, listForumNovelOptions } from "@/server/services/forum";

function validPostId(raw) {
  try {
    return forumBigIntId(raw, "Mã bài viết");
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }) {
  const { t } = await getServerI18n();
  const { postId } = await params;
  const id = validPostId(postId);
  if (!id) return { title: `${t("Thảo luận cộng đồng")} | Novely` };
  try {
    const user = await getCurrentUser();
    const post = await forumRequest("getPost", id, { session: Boolean(user) });
    return { title: `${post && !post.spoiler ? post.title : t("Thảo luận cộng đồng")} | Novely` };
  } catch {
    return { title: `${t("Thảo luận cộng đồng")} | Novely` };
  }
}

export default async function ForumPostPage({ params }) {
  const { postId } = await params;
  const id = validPostId(postId);
  const user = await getCurrentUser();
  const hasSession = Boolean(user);

  const [catResult, postResult, commentsResult, novelsResult] = await Promise.allSettled([
    forumRequest("categories", null, { session: hasSession }),
    id ? forumRequest("getPost", id, { session: hasSession }) : Promise.resolve(null),
    id
      ? forumRequest("listComments", id, { page: 1, session: hasSession })
      : Promise.resolve({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
    listForumNovelOptions(),
  ]);

  const catData = catResult.status === "fulfilled"
    ? catResult.value
    : { categories: [], totalPosts: 0, savedCount: 0 };
  const initialPost = postResult.status === "fulfilled" ? postResult.value : null;
  const initialComments = commentsResult.status === "fulfilled"
    ? commentsResult.value
    : { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } };
  const novels = novelsResult.status === "fulfilled" ? novelsResult.value : [];

  let loadError = "";
  if (postResult.status === "rejected" && postResult.reason?.status !== 404) {
    loadError = postResult.reason?.message || "Không truy vấn được bài viết.";
  }

  return (
    <ForumDetail
      key={postId}
      postId={postId}
      initialPost={initialPost}
      initialComments={initialComments}
      initialCategories={catData.categories || []}
      initialTotalPosts={catData.totalPosts ?? 0}
      initialSavedCount={catData.savedCount ?? 0}
      novels={novels}
      loadError={loadError}
    />
  );
}
