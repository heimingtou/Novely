import { ApiError } from "../../shared/errors/api-error.js";

const notFound = () => new ApiError(404, "NOT_FOUND", "Không tìm thấy người dùng");
const GENDER_LABELS = { male: "Nam", female: "Nữ", other: "Khác" };
const STATUS_LABELS = { ongoing: "Đang cập nhật", completed: "Hoàn thành" };

function lookup(value) {
  // Express has already decoded the route once; never double-decode untrusted input.
  if (!/^\d+$/.test(value)) return { username: value };
  const userId = Number(value);
  if (!Number.isSafeInteger(userId) || userId <= 0 || userId > 2147483647) {
    throw new ApiError(400, "VALIDATION_ERROR", "ID người dùng phải là số nguyên dương hợp lệ.");
  }
  return { userId };
}

export function createUsersService({ repository, forumEnabled = false }) {
  return Object.freeze({
    async publicProfile(idOrUsername) {
      const user = await repository.findPublic(lookup(idOrUsername));
      if (!user) throw notFound();
      const novels = await repository.publicNovels(user.userId);
      return { user_id: user.userId, username: user.username, role: user.role,
        level: user.level, created_at: user.createdAt,
        profile: user.profile ? { avatar: user.profile.avatar, bio: user.profile.bio, fb_link: user.profile.fbLink } : null,
        novels: novels.map((novel) => ({ novel_id: novel.novelId, title: novel.title, slug: novel.slug,
          cover_url: novel.coverUrl, status: novel.status, count_chapter: novel.countChapter, last_chapter_at: novel.lastChapterAt })),
      };
    },
    async profilePage(idOrUsername, viewer) {
      const user = await repository.findPage(lookup(idOrUsername));
      if (!user) throw notFound();
      const isOwner = viewer?.id === user.userId;
      const loadForumPosts = forumEnabled && typeof repository.forumPosts === "function";
      const [novels, reviews, following, followingCount, privateUser, forumPosts] = await Promise.all([
        repository.pageNovels(user.userId, isOwner), repository.reviews(user.userId), repository.following(user.userId),
        viewer && !isOwner ? repository.isFollowing(viewer.id, user.userId) : 0,
        isOwner ? repository.findPrivate(user.userId) : null,
        loadForumPosts ? repository.forumPosts(user.userId) : [],
      ]);
      if (isOwner && !privateUser) throw notFound();
      const profile = user.profile ?? {};
      const privateProfile = privateUser?.profile ?? {};
      return {
        id: user.userId, name: user.username, username: user.username, role: user.role,
        bio: profile.bio ?? "", avatar: profile.avatar ?? "", facebook: profile.fbLink ?? "",
        createdAt: user.createdAt, followers: user.countFollower, following: user.countFollowing,
        isFollowing: followingCount > 0,
        ...(isOwner && { email: privateUser.email, phone: privateProfile.phoneNumber ?? "",
          birthday: privateProfile.birthday?.toISOString().slice(0, 10) ?? "",
          gender: privateProfile.gender ?? "", genderLabel: GENDER_LABELS[privateProfile.gender] ?? "" }),
        stories: novels.map((novel) => ({ id: novel.novelId,
          href: novel.published ? `/novels/${novel.slug}` : `/Writer/novels/${novel.novelId}`,
          title: novel.title, chapters: novel.countChapter,
          status: novel.published ? STATUS_LABELS[novel.status] : "Chưa xuất bản",
          description: novel.description, cover: novel.coverUrl })),
        posts: (forumPosts || []).map((post) => ({
          id: post.id,
          title: post.title,
          content: post.content,
          href: `/forum/${post.id}`,
          category: post.category?.name ?? "",
          spoiler: Boolean(post.spoiler),
          createdAt: post.createdAt,
          date: new Intl.DateTimeFormat("vi-VN", {
            day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Bangkok",
          }).format(new Date(post.createdAt)),
        })),
        reviews: reviews.filter((review) => review.novel?.published).map((review) => ({
          id: review.reviewId, title: review.novel.title, href: `/novels/${review.novel.slug}`,
          rating: review.rating, content: review.content ?? "",
        })),
        followingUsers: following.filter((row) => row.followedUser).map(({ followedUser: followed }) => ({
          id: followed.userId, name: followed.username, username: followed.username,
        })),
      };
    },
  });
}
