import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createSessionTokens, SESSION_COOKIE } from "../src/modules/auth/token.js";
import { close, listen } from "../tests/helpers/http.js";

const SECRET = "synthetic_admin_secret_key_for_unit_tests_32chars";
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
        if (where?.userId === 1) return { userId: 1, username: "reader1", role: "reader", profile: { avatar: null } };
        if (where?.userId === 2) return { userId: 2, username: "admin1", role: "admin", profile: { avatar: null } };
        return null;
      },
    },
    async $transaction(work) {
      return work(tx);
    },
  };
}

async function startServer({ adminEnabled = true, onCall } = {}) {
  const prisma = createMockPrisma({ onCall });
  const config = loadConfig({
    NODE_ENV: "test",
    AUTH_SECRET: SECRET,
    DATABASE_PROFILE: "local-transition",
    ...(adminEnabled ? { LOCAL_ADMIN_ACCESS: "approved-local" } : {}),
  });
  const app = createApp({ config, getClient: async () => prisma, logger: { error() {} } });
  const { server, baseUrl } = await listen(app);
  const tokens = createSessionTokens({ secret: SECRET });
  const readerCookie = `${SESSION_COOKIE}=${(await tokens.sign({ userId: 1, role: "reader" }, 3600)).token}`;
  const adminCookie = `${SESSION_COOKIE}=${(await tokens.sign({ userId: 2, role: "admin" }, 3600)).token}`;
  return { server, baseUrl, prisma, readerCookie, adminCookie };
}

test("BE08 Admin endpoints fail closed with 503 when adminEnabled is false", async (t) => {
  const { server, baseUrl, adminCookie } = await startServer({ adminEnabled: false });
  t.after(() => close(server));
  const res = await fetch(`${baseUrl}/api/v1/admin/analytics/overview`, { headers: { Cookie: adminCookie } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, "ADMIN_NOT_ENABLED");
});

test("BE08 Admin endpoints deny guests (401), non-admin readers (403), and bad Origin (403)", async (t) => {
  const { server, baseUrl, prisma, readerCookie, adminCookie } = await startServer();
  t.after(() => close(server));

  const guestRes = await fetch(`${baseUrl}/api/v1/admin/analytics/overview`);
  assert.equal(guestRes.status, 401);
  assert.equal(guestRes.headers.get("cache-control"), "no-store");

  const readerRes = await fetch(`${baseUrl}/api/v1/admin/users`, { headers: { Cookie: readerCookie } });
  assert.equal(readerRes.status, 403);
  assert.equal((await readerRes.json()).error.code, "FORBIDDEN");

  const badOrigin = await fetch(`${baseUrl}/api/v1/admin/novels/1/moderation`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: "https://evil.example", "Content-Type": "application/json" },
    body: JSON.stringify({ action: "unpublish" }),
  });
  assert.equal(badOrigin.status, 403);
  assert.equal(prisma.calls.length, 0);
});

test("BE08 Admin endpoints route analytics, users, novels, reports, and system status cleanly", async (t) => {
  const { server, baseUrl, adminCookie } = await startServer({
    onCall(sql, values) {
      if (sql.includes("novely_be08_analytics_overview")) {
        return [{ data: { windowDays: values[0], totals: { users: 5, publishedNovels: 3 }, dailySeries: [], topNovels: [], genreDistribution: [] } }];
      }
      if (sql.includes("novely_be08_users_list")) {
        return [{ data: { data: [{ id: 1, username: "reader1", role: "reader" }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } } }];
      }
      if (sql.includes("novely_be08_user_role")) {
        if (values[0] === 2) throw Object.assign(new Error("SELF_DEMOTION_FORBIDDEN"), { meta: { driverAdapterError: { cause: { originalMessage: "SELF_DEMOTION_FORBIDDEN" } } } });
        return [{ data: { id: values[0], role: values[1] } }];
      }
      if (sql.includes("novely_be08_novels_list")) {
        return [{ data: { data: [{ novelId: 1, title: "Truyện", published: true }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } } }];
      }
      if (sql.includes("novely_be08_novel_moderation")) {
        return [{ data: { novelId: values[0], published: values[1] === "publish" } }];
      }
      if (sql.includes("novely_be08_reports")) {
        if (values[0] === "list") return [{ data: { data: [{ reportId: "9", status: "pending" }], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } } }];
        return [{ data: { reportId: values[1], status: values[2], postId: "4", postHidden: Boolean(values[3]) } }];
      }
      return [{ data: {} }];
    },
  });
  t.after(() => close(server));

  const ovRes = await fetch(`${baseUrl}/api/v1/admin/analytics/overview?days=14`, { headers: { Cookie: adminCookie } });
  assert.equal(ovRes.status, 200);
  assert.equal((await ovRes.json()).data.windowDays, 14);

  const usersRes = await fetch(`${baseUrl}/api/v1/admin/users?q=read&role=reader`, { headers: { Cookie: adminCookie } });
  assert.equal(usersRes.status, 200);
  assert.equal((await usersRes.json()).data[0].username, "reader1");

  const roleRes = await fetch(`${baseUrl}/api/v1/admin/users/1/role`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "author" }),
  });
  assert.equal(roleRes.status, 200);
  assert.equal((await roleRes.json()).data.role, "author");

  const selfDemote = await fetch(`${baseUrl}/api/v1/admin/users/2/role`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "reader" }),
  });
  assert.equal(selfDemote.status, 409);

  const novelsRes = await fetch(`${baseUrl}/api/v1/admin/novels?published=true`, { headers: { Cookie: adminCookie } });
  assert.equal(novelsRes.status, 200);

  const modRes = await fetch(`${baseUrl}/api/v1/admin/novels/1/moderation`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "unpublish" }),
  });
  assert.equal(modRes.status, 200);
  assert.equal((await modRes.json()).data.published, false);

  const repList = await fetch(`${baseUrl}/api/v1/admin/reports?status=pending`, { headers: { Cookie: adminCookie } });
  assert.equal(repList.status, 200);

  const repResolve = await fetch(`${baseUrl}/api/v1/admin/reports/9`, {
    method: "PATCH",
    headers: { Cookie: adminCookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "resolved", hidePost: true }),
  });
  assert.equal(repResolve.status, 200);
  assert.equal((await repResolve.json()).data.postHidden, true);

  const sysRes = await fetch(`${baseUrl}/api/v1/admin/system/status`, { headers: { Cookie: adminCookie } });
  assert.equal(sysRes.status, 200);
  assert.equal((await sysRes.json()).data.modules.adminEnabled, true);
});
