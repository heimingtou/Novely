import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma-transition/index.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { restoreConfig, verifyRestore } from "../scripts/lib/restore-target.js";
import { createSessionTokens } from "../src/modules/auth/token.js";

test("BE03.3 User/Profile Read — synthetic Local HTTP integration", { timeout: 60000 }, async (t) => {
  // Reject Supabase BEFORE connecting; reuse the approved Local transition target.
  const db = restoreConfig();
  const pool = new pg.Pool({ ...db.pool, application_name: "novely-be03.3-read-test" });
  pool.on("error", () => {});
  const prefix = "be033_" + randomBytes(6).toString("hex");
  const secret = randomBytes(48).toString("base64url");
  const config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: secret });
  const tokens = createSessionTokens({ secret });
  const users = [], novels = [], calls = [], logs = [];
  const servers = [];
  const createdAt = new Date("2026-01-01T00:00:00Z");
  const timestamp = (index) => new Date(createdAt.getTime() + index * 1000);
  let prisma;
  async function serve(client) {
    const server = createApp({ config, getClient: async () => client, logger: { error: (...args) => logs.push(args) } })
      .listen(0, "127.0.0.1");
    servers.push(server);
    await once(server, "listening");
    return async (path, cookie, options = {}) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/users/${path}`, {
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
      });
      const result = { status: response.status, headers: response.headers, body: await response.json() };
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("set-cookie"), null);
      return result;
    };
  }
  const cookieFor = async (user, ttl = 86400, role = user.role) => {
    const { token } = await tokens.sign({ userId: user.userId, role }, ttl);
    return `novely_session=${token}`;
  };
  function auditedClient() {
    return Object.fromEntries(["user", "novel", "review", "follow"].map((model) => [model,
      Object.fromEntries(["findUnique", "findMany", "count"].map((method) => [method, async (args) => {
        calls.push({ model, method, args });
        assert.doesNotMatch(JSON.stringify(args), /passwordHash|password_hash/);
        return prisma[model][method](args);
      }])),
    ]));
  }
  async function makeUser(suffix, extras = {}) {
    const user = await prisma.user.create({ data: { username: prefix + suffix,
      email: prefix + suffix + "@example.invalid", passwordHash: "synthetic-unused-hash",
      createdAt, ...extras }, select: { userId: true, username: true, role: true, email: true } });
    users.push(user);
    return user;
  }
  async function makeNovel(author, suffix, extras = {}) {
    const novel = await prisma.novel.create({ data: { authorId: author.userId,
      title: suffix, slug: prefix.replaceAll("_", "-") + "-" + suffix,
      updatedAt: createdAt, ...extras }, select: { novelId: true, title: true, slug: true,
        published: true, description: true, coverUrl: true, status: true, countChapter: true, lastChapterAt: true } });
    novels.push(novel);
    return novel;
  }
  function assertGuest(page) {
    for (const key of ["email", "phone", "birthday", "gender", "genderLabel", "passwordHash", "password_hash"]) {
      assert.equal(Object.hasOwn(page, key), false, `Guest field: ${key}`);
    }
  }
  try {
    const control = await pool.connect();
    try { await verifyRestore(control); } finally { control.release(); }
    prisma = new PrismaClient({ adapter: new PrismaPg(pool, { schema: "public", disposeExternalPool: false }),
      log: [], errorFormat: "minimal" });
    const owner = await makeUser("owner");
    const viewer = await makeUser("viewer", { role: "admin" });
    const empty = await makeUser("empty");
    const numericName = String(1900000000 + randomBytes(3).readUIntBE(0, 3));
    const numeric = await makeUser("numeric", { username: numericName });
    const details = { avatar: "https://example.invalid/avatar.webp", bio: "synthetic bio",
      fbLink: "https://example.invalid/profile", birthday: new Date("2000-02-29T00:00:00Z"),
      gender: "other", phoneNumber: "+84912345678" };
    await prisma.profile.create({ data: { userId: owner.userId, ...details } });
    await prisma.profile.create({ data: { userId: viewer.userId } });
    const ongoing = await makeNovel(owner, "ongoing", { published: true, countChapter: 3,
      lastChapterAt: timestamp(20), updatedAt: timestamp(1), description: "published description" });
    const completed = await makeNovel(owner, "completed", { published: true, status: "completed", updatedAt: timestamp(2) });
    const draft = await makeNovel(owner, "draft", { updatedAt: timestamp(3), description: "private draft" });
    const reviewFixtures = [];
    for (let i = 0; i < 22; i++) {
      const novel = await makeNovel(viewer, "review-" + i, { published: i !== 0 });
      const review = await prisma.review.create({ data: { userId: owner.userId, novelId: novel.novelId,
        rating: 4, content: i === 1 ? null : "synthetic review " + i, createdAt: timestamp(100 - i) },
        select: { reviewId: true } });
      reviewFixtures.push({ novel, review });
    }
    const followed = [];
    for (let i = 0; i < 52; i++) {
      const user = await makeUser("followed" + i);
      followed.push(user);
      await prisma.follow.create({ data: { followerId: owner.userId, followId: user.userId, createdAt: timestamp(i) } });
    }
    await prisma.follow.create({ data: { followerId: viewer.userId, followId: owner.userId } });
    const request = await serve(auditedClient());
    const ownerCookie = await cookieFor(owner);
    const viewerCookie = await cookieFor(viewer);
    const emptyCookie = await cookieFor(empty);
    const expectedReviews = reviewFixtures.slice(1, 20).map(({ novel, review }, index) => ({
      id: review.reviewId, title: novel.title, href: `/novels/${novel.slug}`, rating: 4,
      content: index === 0 ? "" : "synthetic review " + (index + 1),
    }));
    const expectedFollowing = followed.slice(2).reverse().map((user) => ({ id: user.userId, name: user.username, username: user.username }));
    const expectedGuest = {
      id: owner.userId, name: owner.username, username: owner.username, role: "reader",
      bio: details.bio, avatar: details.avatar, facebook: details.fbLink, createdAt: createdAt.toISOString(),
      followers: 1, following: 52, isFollowing: false,
      stories: [completed, ongoing].map((novel) => ({ id: novel.novelId, href: `/novels/${novel.slug}`,
        title: novel.title, chapters: novel.countChapter, status: novel === completed ? "Hoàn thành" : "Đang cập nhật",
        description: novel.description, cover: novel.coverUrl })),
      posts: [], reviews: expectedReviews, followingUsers: expectedFollowing,
    };
    await t.test("PublicUserLegacy exact DTO, ID/username/encoded lookup, published ordering and nulls", async () => {
      const expected = { user_id: owner.userId, username: owner.username, role: "reader", level: 1,
        created_at: createdAt.toISOString(), profile: { avatar: details.avatar, bio: details.bio, fb_link: details.fbLink },
        novels: [ongoing, completed].map((novel) => ({ novel_id: novel.novelId, title: novel.title,
          slug: novel.slug, cover_url: novel.coverUrl, status: novel.status, count_chapter: novel.countChapter,
          last_chapter_at: novel.lastChapterAt?.toISOString() ?? null })),
      };
      for (const target of [String(owner.userId), owner.username, owner.username.replace("b", "%62"), "00" + owner.userId]) {
        const result = await request(target, ownerCookie);
        assert.equal(result.status, 200);
        assert.deepEqual(result.body, { data: expected });
      }
    });
    await t.test("ProfilePage exact guest DTO, status/URL mapping, query order and limits", async () => {
      calls.length = 0;
      const result = await request(owner.username + "/profile");
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { data: expectedGuest });
      assertGuest(result.body.data);
      assert.equal(calls.find((c) => c.model === "review").args.take, 20);
      assert.equal(calls.find((c) => c.model === "follow").args.take, 50);
      assert.equal(calls.some((c) => c.args.select?.email), false);
      assert.equal(calls.some((c) => c.args.select?.profile?.select?.birthday), false);
    });
    await t.test("owner receives private fields, date-only birthday and drafts; reviews stay published-only", async () => {
      const result = await request(owner.userId + "/profile", ownerCookie);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { data: { ...expectedGuest, email: owner.email, phone: details.phoneNumber,
        birthday: "2000-02-29", gender: "other", genderLabel: "Khác",
        stories: [{ id: draft.novelId, href: `/Writer/novels/${draft.novelId}`, title: draft.title,
          chapters: 0, status: "Chưa xuất bản", description: draft.description, cover: null }, ...expectedGuest.stories],
      } });
    });
    await t.test("non-owner admin/follower cannot read PII/drafts; client viewerId/body-like headers ignored", async () => {
      calls.length = 0;
      const result = await request(`${owner.userId}/profile?viewerId=${owner.userId}&role=admin`, viewerCookie,
        { headers: { "X-Viewer-Id": String(owner.userId) } });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { data: { ...expectedGuest, isFollowing: true } });
      assertGuest(result.body.data);
      assert.equal(calls.some((c) => c.args.select?.email), false);
      const forgedQuery = await request(`${owner.userId}/profile?viewerId=${owner.userId}`);
      assert.deepEqual(forgedQuery.body, { data: expectedGuest });
    });
    await t.test("non-follower and owner isFollowing=false; no private cross-request cache", async () => {
      const results = await Promise.all([
        request(owner.userId + "/profile", ownerCookie), request(owner.userId + "/profile", emptyCookie),
        request(owner.userId + "/profile", viewerCookie), request(owner.userId + "/profile"),
      ]);
      assert.equal(results[0].body.data.email, owner.email);
      for (const result of results.slice(1)) assertGuest(result.body.data);
      assert.equal(results[1].body.data.isFollowing, false);
      assert.equal(results[2].body.data.isFollowing, true);
      assert.equal(results[3].body.data.isFollowing, false);
    });
    await t.test("missing profile and nullable fields retain null public / empty-string page semantics", async () => {
      const pub = await request(empty.username);
      assert.equal(pub.body.data.profile, null);
      assert.deepEqual(pub.body.data.novels, []);
      const own = await request(empty.userId + "/profile", emptyCookie);
      assert.equal(own.status, 200);
      assert.deepEqual(own.body.data, { id: empty.userId, name: empty.username, username: empty.username,
        role: "reader", bio: "", avatar: "", facebook: "", createdAt: createdAt.toISOString(),
        followers: 0, following: 0, isFollowing: false, email: empty.email, phone: "", birthday: "",
        gender: "", genderLabel: "", stories: [], posts: [], reviews: [], followingUsers: [] });
      const nullable = await request(viewer.userId + "/profile", viewerCookie);
      for (const key of ["bio", "avatar", "facebook", "phone", "birthday", "gender", "genderLabel"]) {
        assert.equal(nullable.body.data[key], "");
      }
    });
    await t.test("invalid/expired/wrong-key/malformed/duplicate cookie becomes guest without session DB query", async () => {
      const foreign = createSessionTokens({ secret: secret + "wrong" });
      const wrong = await foreign.sign({ userId: owner.userId, role: "reader" }, 86400);
      for (const cookie of ["novely_session=bad", "novely_session=%ZZ", ownerCookie + "; " + ownerCookie,
        await cookieFor(owner, -10), "novely_session=" + wrong.token]) {
        calls.length = 0;
        const result = await request(owner.userId + "/profile", cookie);
        assert.deepEqual(result.body, { data: expectedGuest });
        assert.equal(calls.filter((c) => c.model === "user").length, 1);
      }
    });
    await t.test("public endpoint ignores cookies completely, even a valid owner cookie", async () => {
      calls.length = 0;
      const result = await request(owner.username, ownerCookie);
      assert.equal(result.status, 200);
      assert.equal(calls.filter((c) => c.model === "user").length, 1);
      assert.equal(calls.some((c) => c.args.select?.email), false);
      assert.equal(result.body.data.novels.length, 2);
    });
    await t.test("ID takes priority over all-numeric username; missing users 404, invalid numeric IDs 400", async () => {
      assert.notEqual(numeric.userId, Number(numericName));
      for (const suffix of ["", "/profile"]) {
        const missing = await request(prefix + "missing" + suffix);
        assert.equal(missing.status, 404);
        assert.deepEqual(missing.body, { error: { code: "NOT_FOUND", message: "Không tìm thấy người dùng" } });
        assert.equal((await request(numericName + suffix)).status, 404);
        assert.equal((await request(numeric.userId + suffix)).status, 200);
        for (const id of ["0", "2147483648", "9999999999999999999999"]) {
          assert.equal((await request(id + suffix)).status, 400);
        }
      }
      assert.equal((await request(owner.username.toUpperCase())).status, 404);
      assert.equal((await request("me")).status, 404); // literal username; never session alias.
    });
    await t.test("gender labels and DB changes visible immediately without stale profile cache", async () => {
      for (const [gender, genderLabel] of [["male", "Nam"], ["female", "Nữ"], [null, ""]]) {
        await prisma.profile.update({ where: { userId: owner.userId }, data: { gender } });
        const result = await request(owner.userId + "/profile", ownerCookie);
        assert.equal(result.body.data.gender, gender ?? "");
        assert.equal(result.body.data.genderLabel, genderLabel);
      }
      await prisma.follow.delete({ where: { followerId_followId: { followerId: viewer.userId, followId: owner.userId } } });
      const result = await request(owner.userId + "/profile", viewerCookie);
      assert.equal(result.body.data.isFollowing, false);
      assert.equal(result.body.data.followers, 0);
    });
    await t.test("database errors at user/session/aggregate/private stages propagate safely", async () => {
      const outage = () => { const e = new Error("synthetic-private-diagnostic"); e.code = "P1001"; throw e; };
      for (const stage of ["public", "session", "novel", "review", "follow", "count", "private"]) {
        const client = auditedClient();
        if (stage === "public" || stage === "session") client.user.findUnique = outage;
        else if (stage === "private") {
          const original = client.user.findUnique;
          client.user.findUnique = (args) => args.select.email ? outage() : original(args);
        } else if (stage === "count") client.follow.count = outage;
        else client[stage].findMany = outage;
        const call = await serve(client);
        const result = await call(owner.userId + (stage === "public" ? "" : "/profile"),
          stage === "private" || stage === "session" ? ownerCookie : stage === "count" ? viewerCookie : undefined);
        assert.equal(result.status, 503, stage);
        assert.deepEqual(result.body, { error: { code: "DATABASE_UNAVAILABLE", message: "Cơ sở dữ liệu chưa sẵn sàng." } });
      }
      assert.doesNotMatch(JSON.stringify(logs), /synthetic-private-diagnostic|novely_session|password|postgresql:\/\//);
    });
    await t.test("deleted database viewer cannot use otherwise valid JWT to become owner", async () => {
      const disposable = await makeUser("deleted");
      const deletedCookie = await cookieFor(disposable, 86400, "admin");
      await prisma.user.delete({ where: { userId: disposable.userId } });
      const result = await request(owner.userId + "/profile", deletedCookie);
      assertGuest(result.body.data);
      assert.equal(result.body.data.isFollowing, false);
      const absentOwner = await request(disposable.userId + "/profile", deletedCookie);
      assert.equal(absentOwner.status, 404);
    });
  } finally {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    if (prisma) {
      try {
        const ids = users.map((u) => u.userId);
        await prisma.novel.deleteMany({ where: { authorId: { in: ids } } });
        await prisma.user.deleteMany({ where: { userId: { in: ids } } });
        assert.equal(await prisma.user.count({ where: { userId: { in: ids } } }), 0);
        assert.equal(await prisma.profile.count({ where: { userId: { in: ids } } }), 0);
        assert.equal(await prisma.follow.count({ where: { OR: [{ followerId: { in: ids } }, { followId: { in: ids } }] } }), 0);
        assert.equal(await prisma.review.count({ where: { userId: { in: ids } } }), 0);
        assert.equal(await prisma.novel.count({ where: { authorId: { in: ids } } }), 0);
      } finally { await prisma.$disconnect(); await pool.end(); }
    } else { await pool.end(); }
  }
});
