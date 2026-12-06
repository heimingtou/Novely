import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createSessionTokens, SESSION_COOKIE } from "../src/modules/auth/token.js";
import { close, listen } from "../tests/helpers/http.js";

const SECRET = "synthetic_notifications_secret_key_for_tests_32chars";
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
        return null;
      },
    },
    async $transaction(work) {
      return work(tx);
    },
  };
}

async function startServer({ notificationsEnabled = true, onCall } = {}) {
  const prisma = createMockPrisma({ onCall });
  const config = loadConfig({
    NODE_ENV: "test",
    AUTH_SECRET: SECRET,
    DATABASE_PROFILE: "local-transition",
    ...(notificationsEnabled ? { LOCAL_NOTIFICATIONS_ACCESS: "approved-local" } : {}),
  });
  const app = createApp({ config, getClient: async () => prisma, logger: { error() {} } });
  const { server, baseUrl } = await listen(app);
  const { token } = await createSessionTokens({ secret: SECRET }).sign({ userId: 1, role: "reader" }, 3600);
  return { server, baseUrl, prisma, cookie: `${SESSION_COOKIE}=${token}` };
}

test("BE06.7 Notifications endpoints fail closed with 503 when notificationsEnabled is false", async (t) => {
  const { server, baseUrl } = await startServer({ notificationsEnabled: false });
  t.after(() => close(server));
  const res = await fetch(`${baseUrl}/api/v1/notifications`);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, "NOTIFICATIONS_NOT_ENABLED");
});

test("BE06.7 Notifications endpoints require auth, enforce Origin, set no-store, and route all operations", async (t) => {
  const { server, baseUrl, prisma, cookie } = await startServer({
    onCall(sql, values) {
      if (sql.includes("novely_be06_notifications_list")) {
        return [{
          data: {
            data: [{ id: "10", type: "follow", title: "Người đọc mới", body: "minhan vừa theo dõi bạn", href: "/users/2", isRead: false, createdAt: "2026-12-06T00:00:00Z" }],
            meta: { page: values[1], limit: values[2], total: 1, totalPages: 1, unreadCount: 1 },
          },
        }];
      }
      if (sql.includes("novely_be06_notifications_read")) {
        if (values[0] === "mark_one") return [{ data: { id: values[1], isRead: true, unreadCount: 0 } }];
        if (values[0] === "mark_all") return [{ data: { updatedCount: 1, unreadCount: 0 } }];
        if (values[0] === "delete") return [{ data: { id: values[1], deleted: true, unreadCount: 0 } }];
      }
      return [{ data: {} }];
    },
  });
  t.after(() => close(server));

  const guestRes = await fetch(`${baseUrl}/api/v1/notifications`);
  assert.equal(guestRes.status, 401);
  assert.equal(guestRes.headers.get("cache-control"), "no-store");

  const badOrigin = await fetch(`${baseUrl}/api/v1/notifications/read-all`, {
    method: "POST",
    headers: { Cookie: cookie, Origin: "https://evil.example", "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(badOrigin.status, 403);

  const listRes = await fetch(`${baseUrl}/api/v1/notifications?unreadOnly=true&page=1&limit=10`, {
    headers: { Cookie: cookie },
  });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.meta.unreadCount, 1);
  assert.equal(listJson.data[0].id, "10");

  const markOneRes = await fetch(`${baseUrl}/api/v1/notifications/10/read`, {
    method: "PATCH",
    headers: { Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(markOneRes.status, 200);
  assert.equal((await markOneRes.json()).data.isRead, true);

  const markAllRes = await fetch(`${baseUrl}/api/v1/notifications/read-all`, {
    method: "POST",
    headers: { Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(markAllRes.status, 200);
  assert.equal((await markAllRes.json()).data.unreadCount, 0);

  const delRes = await fetch(`${baseUrl}/api/v1/notifications/10`, {
    method: "DELETE",
    headers: { Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(delRes.status, 200);
  assert.equal((await delRes.json()).data.deleted, true);

  const badId = await fetch(`${baseUrl}/api/v1/notifications/abc/read`, {
    method: "PATCH",
    headers: { Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(badId.status, 400);
  assert.ok(prisma.calls.some((call) => call.sql.includes("novely_be06_notifications_list")));
});
