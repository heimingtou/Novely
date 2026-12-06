import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { close, listen } from "../tests/helpers/http.js";

const SECRET = "synthetic_be09_system_integration_secret_32chars";
const ORIGIN = "http://localhost:3000";
const PASSWORD = "SyntheticPassword123!";
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

function createSystemHarness() {
  const users = [
    { userId: 1, username: "author_one", email: "author@example.invalid", passwordHash: PASSWORD_HASH, role: "author", level: 3, emailVerified: true, createdAt: new Date("2026-10-01T00:00:00Z"), updatedAt: new Date(), countFollower: 0, countFollowing: 0, profile: { avatar: null, bio: "Author bio", fbLink: null, phoneNumber: "", birthday: null, gender: null } },
    { userId: 2, username: "admin_one", email: "admin@example.invalid", passwordHash: PASSWORD_HASH, role: "admin", level: 10, emailVerified: true, createdAt: new Date("2026-09-01T00:00:00Z"), updatedAt: new Date(), countFollower: 0, countFollowing: 0, profile: { avatar: null, bio: "", fbLink: null, phoneNumber: "", birthday: null, gender: null } },
  ];
  const genres = [{ genre_id: 1, name: "Huyền Huyễn", slug: "huyen-huyen" }];
  const novels = [
    { novel_id: 1, author_id: 1, title: "Truyện Tích Hợp", slug: "truyen-tich-hop", description: "Mô tả truyện", cover_url: "/CardStory.jpg", status: "ongoing", published: true, vip: false, upper18: false, count_chapter: 1, count_like: 0, view: 150, genreIds: [1], last_chapter_at: new Date(), created_at: new Date(), updated_at: new Date() },
  ];
  const chapters = [
    { chapter_id: 1, novel_id: 1, chapter_number: 1, title: "Chương 1", status: "published", word_count: 100, count_view: 150, count_comment: 0, published_at: new Date(), content: "Nội dung chương 1" },
  ];
  const dailyStats = [{ day: "2026-12-05", views: 80, likes: 12 }, { day: "2026-12-06", views: 70, likes: 8 }];
  const bookshelves = [];
  const progress = [];
  const novelLikes = new Set();
  const reviews = [];
  const comments = [];
  const forumCategories = [{ id: 1, slug: "novel-discussion", name: "Novel Discussion", label: "Thảo luận truyện", icon: "book", description: "Thảo luận" }];
  const forumPosts = [];
  const forumComments = [];
  const forumReactions = new Map();
  const forumSaved = new Set();
  const forumReports = [];
  const notifications = [];

  let nextUserId = 3;
  let nextCommentId = 1n;
  let nextForumPostId = 1n;
  let nextForumCommentId = 1n;
  let nextReportId = 1n;
  let nextNotifId = 1n;

  const findUser = (id) => users.find((u) => u.userId === id) || null;
  const findNovel = (id) => novels.find((n) => n.novel_id === id) || null;
  const dbError = (code) => Object.assign(new Error(code), { meta: { driverAdapterError: { cause: { originalMessage: code } } } });

  function runRaw(sql, values, actorRef) {
    if (sql.includes("set_config('novely.actor_id'")) {
      actorRef.id = Number(values[0]);
      return [{ set_config: String(values[0]) }];
    }
    if (sql.includes("INSERT INTO public.users")) {
      const [username, email, passwordHash] = values;
      const created = { userId: nextUserId++, username, email, passwordHash, role: "reader", level: 1, emailVerified: false, createdAt: new Date(), updatedAt: new Date(), countFollower: 0, countFollowing: 0, profile: { avatar: null, bio: "", fbLink: null, phoneNumber: "", birthday: null, gender: null } };
      users.push(created);
      notifications.push({ id: (nextNotifId++).toString(), userId: created.userId, actorId: null, type: "system", title: "Chào mừng đến Novely", body: "Tài khoản đã sẵn sàng", href: "/library", isRead: false, createdAt: new Date().toISOString() });
      return [{ userId: created.userId, username: created.username, role: created.role }];
    }

    // BE05 Library/Reading
    if (sql.includes("SELECT user_id FROM public.users WHERE user_id=$1")) return findUser(values[0]) ? [{ user_id: values[0] }] : [];
    if (sql.includes("pg_advisory_xact_lock")) return [{ locked: "1" }];
    if (sql.includes("SELECT novel_id FROM public.novels WHERE novel_id=$1")) return findNovel(values[0]) ? [{ novel_id: values[0] }] : [];
    if (sql.includes("FROM public.bookshelves b JOIN")) {
      const single = sql.includes("b.user_id=$1 AND b.novel_id=$2") ? values[1] : null;
      const rows = bookshelves.filter((b) => b.userId === values[0] && (single == null || b.novelId === single)).map((b) => {
        const n = findNovel(b.novelId), u = findUser(n.author_id);
        return { novel_id: n.novel_id, slug: n.slug, title: n.title, cover_url: n.cover_url, published: n.published, count_chapter: n.count_chapter, author_id: u.userId, author_name: u.username, genres: [{ id: 1, name: "Huyền Huyễn", slug: "huyen-huyen" }], reading_status: b.readingStatus, saved_at: b.savedAt, updated_at: b.updatedAt };
      });
      return sql.includes("count(*)::int AS total") ? [{ total: rows.length }] : rows;
    }

    // BE06 Social
    if (sql.includes("novely_be06_like")) {
      const [kind, id, action] = values;
      const key = `${actorRef.id}:${id}`;
      if (action === "put") {
        novelLikes.add(key);
        const n = findNovel(id);
        if (n) n.count_like += 1;
      }
      if (action === "delete") novelLikes.delete(key);
      let count = 0;
      for (const k of novelLikes) if (k.endsWith(`:${id}`)) count++;
      return [{ data: { ...(kind === "novel" ? { novelId: id } : { chapterId: id }), liked: novelLikes.has(key), count } }];
    }
    if (sql.includes("novely_be06_comments")) {
      const [action, cid, content, parent] = values;
      if (action === "create") {
        const created = { id: (nextCommentId++).toString(), chapterId: Number(cid), parentId: parent, content, userId: actorRef.id, createdAt: new Date().toISOString() };
        comments.push(created);
        const u = findUser(actorRef.id);
        return [{ data: { id: created.id, chapterId: created.chapterId, parentId: created.parentId, author: { id: u.userId, username: u.username, avatar: null }, content, deleted: false, createdAt: created.createdAt, updatedAt: created.createdAt, replyCount: 0 } }];
      }
      return [{ data: { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } } }];
    }

    // BE06.7 Notifications
    if (sql.includes("novely_be06_notifications_list")) {
      const actor = actorRef.id;
      if (!findUser(actor)) throw dbError("UNAUTHORIZED");
      const list = notifications.filter((n) => n.userId === actor && (!values[0] || !n.isRead));
      const unreadCount = notifications.filter((n) => n.userId === actor && !n.isRead).length;
      return [{ data: { data: list, meta: { page: values[1], limit: values[2], total: list.length, totalPages: 1, unreadCount } } }];
    }
    if (sql.includes("novely_be06_notifications_read")) {
      const [action, idRaw] = values;
      const actor = actorRef.id;
      if (action === "mark_all") {
        for (const n of notifications) if (n.userId === actor) n.isRead = true;
        return [{ data: { updatedCount: notifications.filter((n) => n.userId === actor).length, unreadCount: 0 } }];
      }
      const idx = notifications.findIndex((n) => n.userId === actor && n.id === String(idRaw));
      if (idx < 0) throw dbError("NOT_FOUND");
      if (action === "mark_one") {
        notifications[idx].isRead = true;
        const unreadCount = notifications.filter((n) => n.userId === actor && !n.isRead).length;
        return [{ data: { id: notifications[idx].id, isRead: true, unreadCount } }];
      }
      const deletedId = notifications[idx].id;
      notifications.splice(idx, 1);
      const unreadCount = notifications.filter((n) => n.userId === actor && !n.isRead).length;
      return [{ data: { id: deletedId, deleted: true, unreadCount } }];
    }

    // BE07 Forum
    if (sql.includes("novely_be07_posts")) {
      const [action, postIdRaw, categorySlug, novelId, title, content, spoiler] = values;
      const actor = actorRef.id;
      if (action === "create") {
        const post = { postId: nextForumPostId++, userId: actor, categorySlug, novelId, title, content, spoiler, status: "published", viewCount: 0, createdAt: new Date(), updatedAt: new Date() };
        forumPosts.push(post);
        const u = findUser(actor);
        return [{ data: { id: post.postId.toString(), title, content, spoiler, status: post.status, createdAt: post.createdAt.toISOString(), updatedAt: post.updatedAt.toISOString(), edited: false, author: { id: u.userId, username: u.username, avatar: null }, category: forumCategories[0], novel: null, stats: { likes: 0, comments: 0, views: 0 }, viewer: { liked: false, reactionType: null, saved: false, canEdit: true, canDelete: true } } }];
      }
      if (action === "detail") {
        const p = forumPosts.find((item) => item.postId === BigInt(postIdRaw) && item.status === "published");
        if (!p) throw dbError("NOT_FOUND");
        const u = findUser(p.userId);
        return [{ data: { id: p.postId.toString(), title: p.title, content: p.content, spoiler: p.spoiler, status: p.status, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(), edited: false, author: { id: u.userId, username: u.username, avatar: null }, category: forumCategories[0], novel: null, stats: { likes: 0, comments: 0, views: p.viewCount }, viewer: { liked: false, reactionType: null, saved: false, canEdit: false, canDelete: false } } }];
      }
    }
    if (sql.includes("novely_be07_report")) {
      const [postIdRaw, reason] = values;
      const rep = { reportId: nextReportId++, userId: actorRef.id, postId: BigInt(postIdRaw), reason, status: "pending", createdAt: new Date() };
      forumReports.push(rep);
      return [{ data: { reportId: rep.reportId.toString(), postId: rep.postId.toString(), status: "pending", createdAt: rep.createdAt.toISOString() } }];
    }
    if (sql.includes("novely_be07_user_posts")) {
      const [uid] = values;
      return [{ data: forumPosts.filter((p) => p.userId === uid && p.status === "published").map((p) => ({ id: p.postId.toString(), title: p.title, content: p.content, spoiler: p.spoiler, createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(), category: { slug: "novel-discussion", name: "Novel Discussion", label: "Thảo luận truyện" } })) }];
    }

    // BE08 Admin
    if (sql.includes("novely_be08_")) {
      const actorUser = findUser(actorRef.id);
      if (!actorUser) throw dbError("UNAUTHORIZED");
      if (actorUser.role !== "admin") throw dbError("FORBIDDEN");

      if (sql.includes("novely_be08_analytics_overview")) {
        return [{
          data: {
            windowDays: values[0],
            totals: {
              users: users.length,
              publishedNovels: novels.filter((n) => n.published).length,
              draftNovels: novels.filter((n) => !n.published).length,
              chapters: chapters.length,
              totalViews: novels.reduce((s, n) => s + n.view, 0),
              comments: comments.length,
              reviews: reviews.length,
              forumPosts: forumPosts.filter((p) => p.status === "published").length,
              pendingReports: forumReports.filter((r) => r.status === "pending").length,
            },
            dailySeries: dailyStats,
            topNovels: novels.filter((n) => n.published).map((n) => ({ novelId: n.novel_id, slug: n.slug, title: n.title, authorName: findUser(n.author_id).username, views: n.view, likes: n.count_like, chapterCount: n.count_chapter })),
            genreDistribution: genres.map((g) => ({ name: g.name, slug: g.slug, novelCount: novels.filter((n) => n.published && n.genreIds.includes(g.genre_id)).length })),
          },
        }];
      }
      if (sql.includes("novely_be08_user_role")) {
        const [targetId, nextRole] = values;
        if (targetId === actorRef.id && nextRole !== "admin") throw dbError("SELF_DEMOTION_FORBIDDEN");
        const target = findUser(targetId);
        if (!target) throw dbError("NOT_FOUND");
        target.role = nextRole;
        return [{ data: { id: target.userId, username: target.username, email: target.email, role: target.role, updatedAt: new Date().toISOString() } }];
      }
      if (sql.includes("novely_be08_novel_moderation")) {
        const [nid, action] = values;
        const nv = findNovel(nid);
        if (!nv) throw dbError("NOT_FOUND");
        nv.published = action === "publish";
        return [{ data: { novelId: nv.novel_id, slug: nv.slug, title: nv.title, published: nv.published, updatedAt: new Date().toISOString() } }];
      }
      if (sql.includes("novely_be08_reports")) {
        const [action, repIdRaw, statusFilter, hidePost] = values;
        if (action === "list") {
          const rows = forumReports.filter((r) => statusFilter === "all" || r.status === statusFilter).map((r) => {
            const p = forumPosts.find((item) => item.postId === r.postId);
            return { reportId: r.reportId.toString(), reason: r.reason, status: r.status, createdAt: r.createdAt.toISOString(), reporter: { id: r.userId, username: findUser(r.userId).username }, post: { id: p.postId.toString(), title: p.title, status: p.status, author: { id: p.userId, username: findUser(p.userId).username } } };
          });
          return [{ data: { data: rows, meta: { page: 1, limit: 20, total: rows.length, totalPages: 1 } } }];
        }
        const rep = forumReports.find((r) => r.reportId === BigInt(repIdRaw));
        if (!rep) throw dbError("NOT_FOUND");
        rep.status = statusFilter;
        const post = forumPosts.find((p) => p.postId === rep.postId);
        let postHidden = false;
        if (hidePost && post && post.status === "published") {
          post.status = "hidden";
          postHidden = true;
        }
        return [{ data: { reportId: rep.reportId.toString(), status: rep.status, postId: post.postId.toString(), postHidden } }];
      }
    }

    return [];
  }

  function makeClient(actorRef = { id: null }) {
    return {
      async $queryRaw(strings, ...values) {
        return runRaw(Array.isArray(strings) ? strings.join("?") : String(strings), values, actorRef);
      },
      async $queryRawUnsafe(sql, ...values) {
        return runRaw(sql, values, actorRef);
      },
      async $executeRawUnsafe(sql, ...values) {
        if (sql.includes("INSERT INTO public.bookshelves")) {
          bookshelves.push({ userId: values[0], novelId: values[1], readingStatus: values[2] ?? "plan_to_read", savedAt: new Date(), updatedAt: new Date() });
        } else if (sql.includes("UPDATE public.bookshelves SET reading_status=$3")) {
          const row = bookshelves.find((b) => b.userId === values[0] && b.novelId === values[1]);
          if (row) { row.readingStatus = values[2]; row.updatedAt = new Date(); }
        }
        return 1;
      },
      user: {
        async findUnique({ where }) {
          if (where?.userId != null) return findUser(where.userId);
          if (where?.email != null) return users.find((u) => u.email.toLowerCase() === where.email.toLowerCase()) || null;
          if (where?.username != null) return users.find((u) => u.username === where.username) || null;
          return null;
        },
      },
      profile: {
        async create({ data }) {
          const u = findUser(data.userId);
          if (u) u.profile = { ...u.profile, ...data };
          return u?.profile ?? { avatar: null };
        },
      },
      novel: { async findMany() { return []; } },
      review: { async findMany() { return []; } },
      follow: { async findMany() { return []; }, async count() { return 0; } },
      async $transaction(work) {
        return work(makeClient({ id: null }));
      },
    };
  }

  return makeClient();
}

function cookieHeader(response) {
  const raw = response.headers.get("set-cookie");
  return raw ? raw.split(";")[0] : "";
}

test("BE09 full cross-module system integration (BE01–BE08) works end-to-end with strict security boundaries", async (t) => {
  const client = createSystemHarness();
  const config = loadConfig({
    NODE_ENV: "test",
    AUTH_SECRET: SECRET,
    DATABASE_PROFILE: "local-transition",
    LOCAL_LIBRARY_PRIVACY: "approved-local",
    LOCAL_SOCIAL_ACCESS: "approved-local",
    LOCAL_FORUM_ACCESS: "approved-local",
    LOCAL_NOTIFICATIONS_ACCESS: "approved-local",
    LOCAL_ADMIN_ACCESS: "approved-local",
  });
  const app = createApp({ config, getClient: async () => client, logger: { error() {} } });
  const { server, baseUrl } = await listen(app);
  t.after(() => close(server));

  // 1. BE01 Health
  const health = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(health.status, 200);

  // 2. BE03 Register reader & login admin
  const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "reader_e2e",
      email: "reader_e2e@example.invalid",
      password: PASSWORD,
      confirmPassword: PASSWORD,
      agreeTerms: true,
    }),
  });
  assert.equal(regRes.status, 201);
  const readerCookie = cookieHeader(regRes);
  const readerUser = (await regRes.json()).data.user;

  const adminLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "admin@example.invalid", password: PASSWORD }),
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = cookieHeader(adminLogin);

  // 3. BE05 Bookshelf save + update status
  const saveShelf = await fetch(`${baseUrl}/api/v1/library/bookshelves/1`, {
    method: "PUT",
    headers: { Cookie: readerCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ readingStatus: "reading" }),
  });
  assert.equal(saveShelf.status, 200);
  assert.equal((await saveShelf.json()).data.readingStatus, "reading");

  // 4. BE06 Social like novel & comment chapter
  const likeNovel = await fetch(`${baseUrl}/api/v1/novels/1/likes/me`, {
    method: "PUT",
    headers: { Cookie: readerCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(likeNovel.status, 200);
  assert.equal((await likeNovel.json()).data.liked, true);

  // 5. BE06.7 Notifications flow (welcome notification created on register)
  const notifList = await fetch(`${baseUrl}/api/v1/notifications`, { headers: { Cookie: readerCookie } });
  assert.equal(notifList.status, 200);
  const notifData = await notifList.json();
  assert.equal(notifData.meta.unreadCount, 1);

  const notifRead = await fetch(`${baseUrl}/api/v1/notifications/${notifData.data[0].id}/read`, {
    method: "PATCH",
    headers: { Cookie: readerCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(notifRead.status, 200);
  assert.equal((await notifRead.json()).data.unreadCount, 0);

  // 6. BE07 Forum create post -> profile sync -> report post
  const postCreate = await fetch(`${baseUrl}/api/v1/forum/posts`, {
    method: "POST",
    headers: { Cookie: readerCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ category: "novel-discussion", title: "Bài kiểm thử E2E", content: "Nội dung bài viết kiểm thử hệ thống.", spoiler: false }),
  });
  assert.equal(postCreate.status, 201);
  const createdPostId = (await postCreate.json()).data.id;

  const profileRes = await fetch(`${baseUrl}/api/v1/users/${readerUser.id}/profile`, { headers: { Cookie: readerCookie } });
  assert.equal(profileRes.status, 200);
  assert.equal((await profileRes.json()).data.posts.length, 1);

  const reportRes = await fetch(`${baseUrl}/api/v1/forum/posts/${createdPostId}/reports`, {
    method: "POST",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "Spam kiểm thử" }),
  });
  assert.equal(reportRes.status, 201);
  const reportId = (await reportRes.json()).data.reportId;

  // 7. BE08 Security guard + Admin Analytics + Moderation + Role update + System Status
  const readerDenied = await fetch(`${baseUrl}/api/v1/admin/analytics/overview`, { headers: { Cookie: readerCookie } });
  assert.equal(readerDenied.status, 403);

  const overview = await fetch(`${baseUrl}/api/v1/admin/analytics/overview?days=30`, { headers: { Cookie: adminCookie } });
  assert.equal(overview.status, 200);
  const ovJson = (await overview.json()).data;
  assert.equal(ovJson.totals.users, 3);
  assert.equal(ovJson.totals.forumPosts, 1);
  assert.equal(ovJson.totals.pendingReports, 1);

  const resolveRep = await fetch(`${baseUrl}/api/v1/admin/reports/${reportId}`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "resolved", hidePost: true }),
  });
  assert.equal(resolveRep.status, 200);
  assert.equal((await resolveRep.json()).data.postHidden, true);

  // Confirm hidden post is no longer publicly readable on BE07
  const hiddenPostCheck = await fetch(`${baseUrl}/api/v1/forum/posts/${createdPostId}`);
  assert.equal(hiddenPostCheck.status, 404);

  // Moderate novel & update reader role
  const unpub = await fetch(`${baseUrl}/api/v1/admin/novels/1/moderation`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "unpublish" }),
  });
  assert.equal(unpub.status, 200);
  assert.equal((await unpub.json()).data.published, false);

  const roleUpgrade = await fetch(`${baseUrl}/api/v1/admin/users/${readerUser.id}/role`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "author" }),
  });
  assert.equal(roleUpgrade.status, 200);
  assert.equal((await roleUpgrade.json()).data.role, "author");

  const sysStatus = await fetch(`${baseUrl}/api/v1/admin/system/status`, { headers: { Cookie: adminCookie } });
  assert.equal(sysStatus.status, 200);
  const sysModules = (await sysStatus.json()).data.modules;
  assert.deepEqual(sysModules, {
    libraryPrivacy: true,
    socialEnabled: true,
    notificationsEnabled: true,
    forumEnabled: true,
    adminEnabled: true,
  });
});
