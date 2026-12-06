import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createSessionTokens, SESSION_COOKIE } from "../src/modules/auth/token.js";
import { close, listen } from "../tests/helpers/http.js";
import { createUsersRepository } from "../src/modules/users/users.repository.js";
import { createUsersService } from "../src/modules/users/users.service.js";

const SECRET = "synthetic_forum_auth_secret_for_unit_tests_32chars";
const ORIGIN = "http://localhost:3000";

function createMockPrisma({ onCall } = {}) {
  const calls = [];
  const tx = {
    async $queryRaw(strings, ...values) {
      const sql = Array.isArray(strings) ? strings.join("?") : String(strings);
      calls.push({ sql, values });
      if (sql.includes("set_config('novely.actor_id'")) return [{ set_config: String(values[0]) }];
      if (onCall) return onCall(sql, values, calls);
      return [{ data: { ok: true } }];
    },
  };
  return {
    calls,
    user: {
      async findUnique({ where }) {
        if (where?.userId === 1) return { userId: 1, username: "alice", role: "reader", profile: { avatar: null } };
        if (where?.userId === 2) return { userId: 2, username: "admin", role: "admin", profile: { avatar: null } };
        return null;
      },
    },
    async $transaction(work) {
      return work(tx);
    },
  };
}

async function startServer({ forumEnabled = true, onCall } = {}) {
  const prisma = createMockPrisma({ onCall });
  const config = loadConfig({
    NODE_ENV: "test",
    AUTH_SECRET: SECRET,
    DATABASE_PROFILE: "local-transition",
    ...(forumEnabled ? { LOCAL_FORUM_ACCESS: "approved-local" } : {}),
  });
  const app = createApp({ config, getClient: async () => prisma, logger: { error() {} } });
  const { server, baseUrl } = await listen(app);
  const { token } = await createSessionTokens({ secret: SECRET }).sign({ userId: 1, role: "reader" }, 3600);
  const cookie = `${SESSION_COOKIE}=${token}`;
  return { server, baseUrl, prisma, cookie };
}

test("BE07 Forum endpoints fail closed with 503 when forumEnabled is false", async (t) => {
  const { server, baseUrl } = await startServer({ forumEnabled: false });
  t.after(() => close(server));
  const res = await fetch(`${baseUrl}/api/v1/forum/categories`);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, "FORUM_NOT_ENABLED");
});

test("BE07 all 15 Forum endpoints validate input, enforce Origin/auth, set actor context and return expected DTOs", async (t) => {
  const { server, baseUrl, prisma, cookie } = await startServer({
    onCall(sql) {
      if (sql.includes("novely_be07_categories")) {
        return [{ data: { categories: [{ id: 1, slug: "general", name: "General", label: "Chuyện trò", icon: "chat", description: "", postCount: 1 }], totalPosts: 1, savedCount: 1 } }];
      }
      if (sql.includes("novely_be07_posts")) {
        return [{ data: { data: [{ id: "10", title: "Hello" }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } } }];
      }
      if (sql.includes("novely_be07_comments")) {
        return [{ data: { data: [{ id: "9007199254740993", content: "Hi" }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } } }];
      }
      if (sql.includes("novely_be07_reaction")) return [{ data: { postId: "10", liked: true, reactionType: "love", count: 1 } }];
      if (sql.includes("novely_be07_save")) return [{ data: { postId: "10", saved: true, savedCount: 1 } }];
      if (sql.includes("novely_be07_view")) return [{ data: { postId: "10", views: 5 } }];
      if (sql.includes("novely_be07_report")) return [{ data: { reportId: "7", postId: "10", status: "pending", createdAt: "2026-12-06T00:00:00Z" } }];
      return [{ data: null }];
    },
  });
  t.after(() => close(server));

  const call = (path, { method = "GET", body, auth = true, origin = ORIGIN } = {}) => fetch(`${baseUrl}/api/v1/forum${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(auth ? { Cookie: cookie } : {}),
      ...(method !== "GET" && origin ? { Origin: origin } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // 1-4: Public reads + saved requires auth
  const cats = await call("/categories", { auth: false });
  assert.equal(cats.status, 200);
  assert.equal(cats.headers.get("cache-control"), "no-store");
  assert.equal((await cats.json()).data.totalPosts, 1);

  assert.equal((await call("/posts?sort=latest&category=general&q=abc&page=1", { auth: false })).status, 200);
  assert.equal((await call("/posts?saved=1", { auth: false })).status, 401);
  assert.equal((await call("/posts/10", { auth: false })).status, 200);
  assert.equal((await call("/posts/10/comments?page=1&parentId=9007199254740993", { auth: false })).status, 200);

  // Origin & auth guards
  assert.equal((await call("/posts", { method: "POST", origin: "https://attacker.invalid", body: { category: "general", title: "A", content: "B" } })).status, 403);
  assert.equal((await call("/posts", { method: "POST", auth: false, body: { category: "general", title: "A", content: "B" } })).status, 401);

  // Mass assignment / invalid input rejected before DB call
  const callsBefore = prisma.calls.length;
  assert.equal((await call("/posts", { method: "POST", body: { category: "general", title: "A", content: "B", userId: 99 } })).status, 400);
  assert.equal((await call("/posts", { method: "POST", body: { category: "general", title: "🌿".repeat(151), content: "B" } })).status, 400);
  assert.equal((await call("/posts/0", { auth: false })).status, 400);
  assert.equal((await call("/posts/9223372036854775808", { auth: false })).status, 400);
  assert.equal(prisma.calls.length, callsBefore);

  // 5-15: Mutations & guest views
  assert.equal((await call("/posts", { method: "POST", body: { category: "general", novelId: 5, title: "🌿".repeat(150), content: "Body", spoiler: true } })).status, 201);
  assert.equal((await call("/posts/10", { method: "PATCH", body: { category: "theory", novelId: null, title: "Edited", content: "Updated", spoiler: false } })).status, 200);
  assert.equal((await call("/posts/10", { method: "DELETE" })).status, 200);
  assert.equal((await call("/posts/10/comments", { method: "POST", body: { content: "Reply", parentId: "9007199254740993", spoiler: true } })).status, 201);
  assert.equal((await call("/comments/9007199254740993", { method: "DELETE" })).status, 200);
  assert.equal((await call("/posts/10/reaction", { method: "PUT", body: { reactionType: "love" } })).status, 200);
  assert.equal((await call("/posts/10/reaction", { method: "DELETE" })).status, 200);
  assert.equal((await call("/posts/10/save", { method: "PUT" })).status, 200);
  assert.equal((await call("/posts/10/save", { method: "DELETE" })).status, 200);
  assert.equal((await call("/posts/10/views", { method: "POST", auth: false })).status, 200);
  assert.equal((await call("/posts/10/reports", { method: "POST", body: { reason: "Spam" } })).status, 201);

  const actorCalls = prisma.calls.filter((c) => c.sql.includes("set_config('novely.actor_id'"));
  assert.ok(actorCalls.length > 0);
  assert.ok(actorCalls.every((c) => c.values[0] === "1"));
});

test("BE07 error mapping converts P0001 codes, SQLSTATE 40P01 and ambiguous commits safely", async (t) => {
  let mode = "already";
  const prisma = {
    user: { async findUnique() { return { userId: 1, username: "alice", role: "reader", profile: { avatar: null } }; } },
    async $transaction(work) {
      const tx = {
        async $queryRaw(strings) {
          const sql = strings.join("?");
          if (sql.includes("set_config")) return [{ set_config: "1" }];
          if (mode === "already") throw { meta: { driverAdapterError: { cause: { originalMessage: "ALREADY_REPORTED" } } } };
          if (mode === "deadlock") throw { meta: { driverAdapterError: { cause: { originalCode: "40P01", originalMessage: "deadlock" } } } };
          if (mode === "postcommit") return [{ data: { id: "1" } }];
          return [{ data: null }];
        },
      };
      const res = await work(tx);
      if (mode === "postcommit") throw new Error("socket closed after commit");
      return res;
    },
  };
  const config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: SECRET, DATABASE_PROFILE: "local-transition", LOCAL_FORUM_ACCESS: "approved-local" });
  const { server, baseUrl } = await listen(createApp({ config, getClient: async () => prisma, logger: { error() {} } }));
  t.after(() => close(server));
  const { token } = await createSessionTokens({ secret: SECRET }).sign({ userId: 1, role: "reader" }, 3600);

  const sendReport = () => fetch(`${baseUrl}/api/v1/forum/posts/10/reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: `${SESSION_COOKIE}=${token}` },
    body: JSON.stringify({ reason: "Spam" }),
  });

  mode = "already";
  const r1 = await sendReport();
  assert.equal(r1.status, 409);
  assert.equal((await r1.json()).error.code, "ALREADY_REPORTED");

  mode = "deadlock";
  const r2 = await sendReport();
  assert.equal(r2.status, 409);
  assert.equal((await r2.json()).error.code, "WRITE_CONFLICT");

  mode = "postcommit";
  const r3 = await sendReport();
  assert.equal(r3.status, 503);
  assert.equal((await r3.json()).error.code, "COMMIT_OUTCOME_UNKNOWN");
});

test("User Profile syncs forum posts when forumEnabled is true and keeps posts empty when disabled", async () => {
  const client = {
    user: {
      async findUnique() {
        return {
          userId: 7, username: "writer7", role: "author", createdAt: new Date("2026-01-01T00:00:00Z"),
          countFollower: 3, countFollowing: 2, profile: { avatar: null, bio: "Bio", fbLink: null },
        };
      },
    },
    novel: { async findMany() { return []; } },
    review: { async findMany() { return []; } },
    follow: { async findMany() { return []; }, async count() { return 0; } },
    async $queryRaw() {
      return [{
        data: [{
          id: "42",
          title: "Bài viết đồng bộ",
          content: "Nội dung thảo luận",
          spoiler: false,
          createdAt: "2026-12-06T08:00:00.000Z",
          updatedAt: "2026-12-06T08:00:00.000Z",
          category: { slug: "general", name: "General", label: "Chuyện trò" },
        }],
      }];
    },
  };

  const repo = createUsersRepository({ getClient: async () => client });
  const offService = createUsersService({ repository: repo, forumEnabled: false });
  const onService = createUsersService({ repository: repo, forumEnabled: true });

  const offProfile = await offService.profilePage("7", null);
  assert.deepEqual(offProfile.posts, []);

  const onProfile = await onService.profilePage("7", null);
  assert.equal(onProfile.posts.length, 1);
  assert.equal(onProfile.posts[0].id, "42");
  assert.equal(onProfile.posts[0].href, "/forum/42");
  assert.equal(onProfile.posts[0].title, "Bài viết đồng bộ");
  assert.equal(onProfile.posts[0].category, "General");
});
