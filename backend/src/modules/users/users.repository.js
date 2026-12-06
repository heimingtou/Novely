import { getPrisma } from "../../database/prisma.js";

const publicProfile = { avatar: true, bio: true, fbLink: true };
const publicUser = { userId: true, username: true, role: true, createdAt: true,
  profile: { select: publicProfile } };

export function createUsersRepository({ getClient = getPrisma } = {}) {
  return Object.freeze({
    async findPublic(where) {
      return (await getClient()).user.findUnique({ where, select: { ...publicUser, level: true } });
    },
    async findPage(where) {
      return (await getClient()).user.findUnique({ where, select: {
        ...publicUser, countFollower: true, countFollowing: true,
      } });
    },
    async findPrivate(userId) {
      // This projection is called only after server-side owner verification.
      return (await getClient()).user.findUnique({ where: { userId }, select: {
        email: true, profile: { select: { phoneNumber: true, birthday: true, gender: true } },
      } });
    },
    async publicNovels(authorId) {
      return (await getClient()).novel.findMany({ where: { authorId, published: true },
        orderBy: { lastChapterAt: { sort: "desc", nulls: "last" } }, select: {
          novelId: true, title: true, slug: true, coverUrl: true, status: true,
          countChapter: true, lastChapterAt: true,
        } });
    },
    async pageNovels(authorId, isOwner) {
      return (await getClient()).novel.findMany({ where: { authorId, ...(isOwner ? {} : { published: true }) },
        orderBy: { updatedAt: "desc" }, select: { novelId: true, title: true, slug: true,
          description: true, coverUrl: true, status: true, countChapter: true, published: true } });
    },
    async reviews(userId) {
      // Match Next: limit FIRST, then service filters unpublished novels.
      return (await getClient()).review.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 20,
        select: { reviewId: true, rating: true, content: true,
          novel: { select: { title: true, slug: true, published: true } } } });
    },
    async following(userId) {
      return (await getClient()).follow.findMany({ where: { followerId: userId },
        orderBy: { createdAt: "desc" }, take: 50,
        select: { followedUser: { select: { userId: true, username: true } } } });
    },
    async isFollowing(followerId, followId) {
      return (await getClient()).follow.count({ where: { followerId, followId } });
    },
    async forumPosts(userId) {
      const rows = await (await getClient()).$queryRaw`SELECT public.novely_be07_user_posts(${userId}::integer, 20::integer) AS data`;
      return rows[0]?.data ?? [];
    },
  });
}
