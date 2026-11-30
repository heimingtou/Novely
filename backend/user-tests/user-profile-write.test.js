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
import * as model from "../src/modules/users/profile-model.mjs";
import * as nextModel from "../../src/lib/profile-model.mjs";
import { unavailableAvatarStorage } from "../src/modules/users/avatar.js";

test("BE03.4 Profile/Avatar/Follow — guarded synthetic Local integration", { timeout: 60000 }, async (t) => {
  const db = restoreConfig(); // Refuses Supabase BEFORE any connection or write.
  const pool = new pg.Pool({ ...db.pool, application_name: "novely-be03.4-write-test" });
  pool.on("error", () => {});
  const prefix = "be034_" + randomBytes(6).toString("hex");
  const secret = randomBytes(48).toString("base64url");
  const origin = "http://localhost:3000";
  const config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: secret, CORS_ORIGINS: origin });
  const tokens = createSessionTokens({ secret });
  const servers = [], ids = [], logs = [], objects = new Map(), removed = [];
  let prisma, actor, other, cookie, request, failUpload = false, failRemove = false, unsafeCleanup = false;
  const image = (type = "png", size = 24) => {
    const bytes = new Uint8Array(size);
    if (type === "png") bytes.set([0x89, 0x50, 0x4e, 0x47]);
    if (type === "jpeg") bytes.set([0xff, 0xd8, 0xff]);
    if (type === "webp") { bytes.set(Buffer.from("RIFF")); bytes.set(Buffer.from("WEBP"), 8); }
    return new File([bytes], "untrusted.txt", { type: "text/plain" });
  };
  const input = (extra = {}) => ({ username: actor.username, email: actor.email,
    bio: "", birthday: "", gender: "", phone: "", facebook: "", ...extra });
  const multipart = (fields = input(), file = image()) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    if (file) form.set("avatar", file);
    return form;
  };
  const cookieFor = async (user, ttl = 86400, role = user.role) => "novely_session=" +
    (await tokens.sign({ userId: user.userId, role }, ttl)).token;
  const avatar = async () => (await prisma.profile.findUnique({ where: { userId: actor.userId }, select: { avatar: true } }))?.avatar;
  const storage = {
    async upload(object) {
      if (failUpload) throw new Error("synthetic-private-storage-error");
      assert.equal(object.bucket, "avatars");
      assert.match(object.key, new RegExp(`^${actor.userId}/[a-f0-9-]{36}\\.(png|jpg|webp)$`));
      const url = "https://storage.invalid/storage/v1/object/public/avatars/" + object.key;
      objects.set(url, object);
      return url;
    },
    async removeOwned(url, userId) {
      if (failRemove) throw new Error("synthetic-private-cleanup-error");
      const parsed = new URL(url);
      if (parsed.origin !== "https://storage.invalid"
        || !new RegExp(`^/storage/v1/object/public/avatars/${userId}/[a-f0-9-]{36}\\.(png|jpg|webp)$`).test(parsed.pathname)) return;
      // Fail the test if any cleanup would delete an image still referenced by DB.
      if (await avatar() === url) unsafeCleanup = true;
      removed.push(url); objects.delete(url);
    },
  };
  async function serve(client = prisma, adapter = storage) {
    const server = createApp({ config, getClient: async () => client, avatarStorage: adapter,
      logger: { error: (...args) => logs.push(args) } }).listen(0, "127.0.0.1");
    servers.push(server);
    await once(server, "listening");
    return async (path = "me/profile", options = {}) => {
      let { body, method = "PUT", session = cookie, Origin = origin, headers = {} } = options;
      if (body && typeof body === "object" && !(body instanceof FormData) && !(body instanceof ReadableStream)) {
        body = JSON.stringify(body); headers = { "Content-Type": "application/json", ...headers };
      }
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/users/${path}`, {
        method, headers: { Origin, ...(session ? { Cookie: session } : {}), ...headers }, body,
        ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
      });
      return { status: response.status, headers: response.headers, body: await response.json() };
    };
  }
  const toggle = (call = request, target = other.userId, session = cookie) =>
    call(`${target}/follow-toggle`, { method: "POST", session });
  const state = async () => {
    const a = await prisma.user.findUnique({ where: { userId: actor.userId }, select: { countFollowing: true, countFollower: true } });
    const b = await prisma.user.findUnique({ where: { userId: other.userId }, select: { countFollowing: true, countFollower: true } });
    return { a, b, count: await prisma.follow.count({ where: { followerId: actor.userId, followId: other.userId } }) };
  };
  function transactionClient(transform) {
    return { user: prisma.user, $transaction: (work, options) =>
      prisma.$transaction((tx) => work(transform(tx)), options) };
  }
  function override(tx, property, value) {
    return new Proxy(tx, { get(target, key) {
      if (key === property) return value;
      const result = Reflect.get(target, key, target);
      return typeof result === "function" ? result.bind(target) : result;
    } });
  }
  try {
    const control = await pool.connect();
    try {
      await verifyRestore(control);
      const { rows: [role] } = await control.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user");
      t.diagnostic(`Local test connection: superuser=${role.rolsuper}, bypassrls=${role.rolbypassrls}; least-privilege deployment not proven by owner tests.`);
    } finally { control.release(); }
    prisma = new PrismaClient({ adapter: new PrismaPg(pool, { schema: "public", disposeExternalPool: false }), log: [], errorFormat: "minimal" });
    async function user(suffix) {
      const row = await prisma.user.create({ data: { username: prefix + suffix,
        email: prefix + suffix + "@example.invalid", passwordHash: "synthetic-unchanged-hash" },
        select: { userId: true, username: true, email: true, role: true } });
      ids.push(row.userId); return row;
    }
    actor = await user("actor"); other = await user("other");
    cookie = await cookieFor(actor);
    request = await serve();
    await t.test("normalization matches Next model and all-or-nothing users/profile upsert", async () => {
      assert.deepEqual(model.GENDERS, nextModel.GENDERS);
      for (const value of ["", "facebook.com/test", "http://m.facebook.com/test", "https://attacker.invalid/x", "facebook.com/"]) {
        assert.equal(model.normalizeFacebookLink(value), nextModel.normalizeFacebookLink(value));
      }
      for (const value of ["2000-02-29", "2001-02-29", "1899-01-01", "2999-01-01"]) {
        assert.equal(model.validBirthday(value), nextModel.validBirthday(value));
      }
      const result = await request("me/profile", { body: input({ username: " " + actor.username + " ",
        email: " " + actor.email.toUpperCase() + " ", bio: " hello ", birthday: "2000-02-29", gender: "female",
        phone: " +84912345678 ", facebook: "http://facebook.com/test", role: "admin", passwordHash: "evil",
        countFollower: 999, userId: other.userId, avatarUrl: "https://attacker.invalid/image" }) });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { data: { ok: true, message: "Cập nhật hồ sơ thành công!" } });
      assert.equal(result.headers.get("cache-control"), "no-store");
      const stored = await prisma.user.findUnique({ where: { userId: actor.userId }, select: {
        username: true, email: true, role: true, passwordHash: true, countFollower: true, profile: true } });
      assert.equal(stored.username, actor.username); assert.equal(stored.email, actor.email);
      assert.equal(stored.role, "reader"); assert.equal(stored.passwordHash, "synthetic-unchanged-hash");
      assert.equal(stored.countFollower, 0); assert.equal(stored.profile.avatar, null);
      assert.equal(stored.profile.birthday.toISOString().slice(0, 10), "2000-02-29");
      assert.equal(stored.profile.bio, "hello"); assert.equal(stored.profile.fbLink, "https://facebook.com/test");
      assert.equal((await prisma.profile.findUnique({ where: { userId: other.userId } })), null);
    });
    await t.test("validation/firstIssue, actor session and Origin protect both endpoints", async () => {
      assert.equal((await request("me/profile", { body: {} })).body.error.message, "Username cần ít nhất 3 ký tự.");
      for (const [extra, message] of [[{ username: "a" }, "Username cần ít nhất 3 ký tự."],
        [{ email: "bad" }, "Địa chỉ email không hợp lệ!"], [{ bio: "x".repeat(301) }, "Giới thiệu tối đa 300 ký tự."],
        [{ birthday: "2001-02-29" }, "Ngày sinh không hợp lệ!"], [{ phone: "bad" }, "Số điện thoại phải có 9–14 chữ số!"],
        [{ facebook: "https://attacker.invalid/test" }, "Link Facebook không hợp lệ. Hãy dùng facebook.com/tennguoidung hoặc một link hồ sơ Facebook."]]) {
        const result = await request("me/profile", { body: input(extra) });
        assert.equal(result.status, 400); assert.equal(result.body.error.message, message);
      }
      for (const path of ["me/profile", `${other.userId}/follow-toggle`]) {
        const method = path === "me/profile" ? "PUT" : "POST";
        for (const Origin of ["", "null", "https://attacker.invalid"]) {
          assert.equal((await request(path, { method, Origin })).status, 403);
        }
        for (const session of ["", "novely_session=bad", await cookieFor(actor, -1), cookie + "; " + cookie]) {
          assert.equal((await request(path, { method, session })).status, 401);
        }
      }
      const nonSelf = await request(`${other.userId}/profile`, { body: input() });
      assert.equal(nonSelf.status, 404);
    });
    await t.test("duplicate username/email rollback atomically with original Vietnamese messages", async () => {
      for (const [extra, code, message] of [[{ username: other.username }, "USERNAME_EXISTS", "Username đã có người dùng."],
        [{ email: other.email }, "EMAIL_EXISTS", "Email này đã được dùng cho tài khoản khác."]]) {
        const result = await request("me/profile", { body: input({ ...extra, bio: "must roll back" }) });
        assert.equal(result.status, 409); assert.deepEqual(result.body, { error: { code, message } });
      }
      assert.equal((await prisma.profile.findUnique({ where: { userId: actor.userId } })).bio, "hello");
    });
    await t.test("native multipart enforces magic bytes, 2 MiB file and 3 MiB total including chunked body", async () => {
      for (const type of ["png", "jpeg", "webp"]) {
        const result = await request("me/profile", { body: multipart(input(), image(type)) });
        assert.equal(result.status, 200);
        assert.equal(objects.get(await avatar()).contentType, "image/" + type);
      }
      assert.equal((await request("me/profile", { body: multipart(input(), image("png", 2 * 1024 * 1024)) })).status, 200);
      const old = await avatar();
      for (const [file, code] of [[image("invalid"), "BAD_FILE"], [image("png", 2 * 1024 * 1024 + 1), "FILE_TOO_LARGE"]]) {
        const result = await request("me/profile", { body: multipart(input(), file) });
        assert.equal(result.status, 400); assert.equal(result.body.error.code, code);
      }
      assert.equal((await request("me/profile", { body: input({ avatar: "https://attacker.invalid/image" }) })).status, 400);
      const form = multipart(); form.append("username", "duplicate");
      assert.equal((await request("me/profile", { body: form })).status, 400);
      const oversized = multipart({ ...input(), ignored: "x".repeat(3 * 1024 * 1024) });
      assert.equal((await request("me/profile", { body: oversized })).status, 413);
      const stream = new ReadableStream({ start(controller) {
        for (let i = 0; i < 4; i++) controller.enqueue(new Uint8Array(1024 * 1024).fill(32));
        controller.close();
      } });
      assert.equal((await request("me/profile", { body: stream, headers: { "Content-Type": "application/json" } })).status, 413);
      assert.equal(await avatar(), old);
    });
    await t.test("shared router/parser regression: Auth JSON, duplicate message, session and User GET", async () => {
      const base = `http://127.0.0.1:${servers[0].address().port}/api/v1`;
      const badJson = await fetch(base + "/auth/login", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{" });
      assert.equal(badJson.status, 400); assert.equal((await badJson.json()).error.code, "INVALID_JSON");
      const duplicate = await fetch(base + "/auth/register", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ username: prefix + "duplicate", email: actor.email, password: "synthetic-password",
          confirmPassword: "synthetic-password", agreeTerms: true }) });
      assert.equal(duplicate.status, 409); assert.equal((await duplicate.json()).error.message, "Email này đã được đăng ký.");
      for (const path of ["/auth/me", `/users/${actor.userId}`, `/users/${actor.userId}/profile`]) {
        const response = await fetch(base + path, { headers: { Cookie: cookie } });
        assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
        const result = await response.json(); assert.equal(result.data.id ?? result.data.user_id, actor.userId);
      }
    });
    await t.test("upload failure writes no database data; unconfigured adapter fails closed", async () => {
      const before = await avatar();
      failUpload = true;
      const failed = await request("me/profile", { body: multipart(input({ bio: "not saved" })) });
      failUpload = false;
      assert.equal(failed.status, 500); assert.equal(failed.body.error.code, "UPLOAD_FAILED");
      assert.equal(await avatar(), before);
      const unconfigured = await serve(prisma, unavailableAvatarStorage);
      assert.equal((await unconfigured("me/profile", { body: multipart() })).status, 503);
    });
    await t.test("real DB constraint failure rolls back users/profile and removes only newly uploaded image", async () => {
      const before = await avatar(), removedBefore = removed.length;
      const broken = transactionClient((tx) => override(tx, "profile", { ...tx.profile,
        upsert: async (args) => {
          await tx.profile.upsert(args);
          return tx.profile.create({ data: { userId: actor.userId } }); // Real PK violation after both writes.
        } }));
      const call = await serve(broken);
      const result = await call("me/profile", { body: multipart(input({ username: prefix + "rollback" })) });
      assert.equal(result.status, 500);
      assert.equal(await avatar(), before); assert.equal(objects.has(before), true);
      assert.equal(removed.length, removedBefore + 1);
      assert.equal((await prisma.user.findUnique({ where: { userId: actor.userId } })).username, actor.username);
    });
    await t.test("committed replacement deletes old owned image; external seed URL never removed", async () => {
      const before = await avatar();
      assert.equal((await request("me/profile", { body: multipart() })).status, 200);
      assert.equal(objects.has(before), false); assert.equal(removed.includes(before), true);
      await prisma.profile.update({ where: { userId: actor.userId }, data: { avatar: "https://example.invalid/seed.png" } });
      assert.equal((await request("me/profile", { body: multipart() })).status, 200);
      assert.equal(removed.includes("https://example.invalid/seed.png"), false);
    });
    await t.test("concurrent avatar replacements/no-avatar writes preserve the committed image", async () => {
      const before = await avatar();
      const results = await Promise.all([request("me/profile", { body: multipart() }),
        request("me/profile", { body: multipart() }), request("me/profile", { body: input() })]);
      assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
      const current = await avatar(); assert.equal(objects.has(current), true);
      assert.equal(objects.has(before), false); assert.equal(removed.includes(current), false);
    });
    await t.test("cleanup failure after commit retains successful response and image reference", async () => {
      const before = await avatar(); failRemove = true;
      const result = await request("me/profile", { body: multipart() }); failRemove = false;
      assert.equal(result.status, 200); assert.equal(objects.has(before), true);
      assert.equal(objects.has(await avatar()), true);
    });
    await t.test("unknown profile commit keeps both images, no retry, for actual commit AND actual rollback", async () => {
      for (const committed of [true, false]) {
        const before = await avatar(), removedBefore = removed.length;
        let attempts = 0;
        const lost = { user: prisma.user, async $transaction(work, options) {
          attempts++;
          if (committed) await prisma.$transaction(work, options);
          else await assert.rejects(prisma.$transaction(async (tx) => { await work(tx); throw new Error("synthetic lost acknowledgement"); }, options));
          const error = new Error("synthetic lost acknowledgement"); error.code = "P1001"; throw error;
        } };
        const call = await serve(lost);
        const result = await call("me/profile", { body: multipart() });
        assert.equal(result.status, 503); assert.equal(result.body.error.code, "COMMIT_OUTCOME_UNKNOWN");
        assert.equal(attempts, 1); assert.equal(removed.length, removedBefore);
        assert.equal(objects.has(before), true); assert.equal(objects.has(await avatar()), true);
      }
    });
    await t.test("follow/unfollow validates target, uses DB triggers and exact DTO/counters", async () => {
      for (const [target, message] of [["0", "Người dùng không hợp lệ."], ["2147483648", "Người dùng không hợp lệ."],
        ["abc", "Người dùng không hợp lệ."], [actor.userId, "Không thể tự theo dõi chính mình."]]) {
        const result = await toggle(request, target); assert.equal(result.status, 400); assert.equal(result.body.error.message, message);
      }
      assert.equal((await toggle(request, 2147483647)).status, 404);
      const on = await toggle(); assert.equal(on.status, 200); assert.deepEqual(on.body, { data: { ok: true, following: true } });
      assert.deepEqual(await state(), { a: { countFollowing: 1, countFollower: 0 }, b: { countFollowing: 0, countFollower: 1 }, count: 1 });
      const off = await toggle(); assert.deepEqual(off.body, { data: { ok: true, following: false } });
      assert.deepEqual(await state(), { a: { countFollowing: 0, countFollower: 0 }, b: { countFollowing: 0, countFollower: 0 }, count: 0 });
    });
    await t.test("concurrent identical and reciprocal toggles serialize without drifting counters", async () => {
      const pair = await Promise.all([toggle(), toggle()]);
      assert.deepEqual(pair.map((r) => r.body.data.following).sort(), [false, true]);
      assert.equal((await state()).count, 0);
      const otherCookie = await cookieFor(other);
      const reciprocal = await Promise.all([toggle(), toggle(request, actor.userId, otherCookie)]);
      assert.deepEqual(reciprocal.map((r) => r.status), [200, 200]);
      assert.deepEqual(await state(), { a: { countFollowing: 1, countFollower: 1 }, b: { countFollowing: 1, countFollower: 1 }, count: 1 });
      await toggle(); await toggle(request, actor.userId, otherCookie);
    });
    await t.test("unique conflict and failures rollback follow AND trigger counters, no automatic retry", async () => {
      const conflict = transactionClient((tx) => override(tx, "follow", { ...tx.follow, create: async (args) => {
        await tx.follow.create(args); return tx.follow.create(args);
      } }));
      const call = await serve(conflict);
      const before = await state(), result = await toggle(call);
      assert.equal(result.status, 409); assert.equal(result.body.error.code, "FOLLOW_CONFLICT");
      assert.deepEqual(await state(), before);
    });
    await t.test("unknown follow commit returns reconciliation error without retrying toggle", async () => {
      let attempts = 0;
      const lost = { user: prisma.user, async $transaction(work, options) {
        attempts++; await prisma.$transaction(work, options);
        const error = new Error("synthetic-private-db-error"); error.code = "P1001"; throw error;
      } };
      const call = await serve(lost), result = await toggle(call);
      assert.equal(result.status, 503); assert.equal(result.body.error.code, "COMMIT_OUTCOME_UNKNOWN");
      assert.equal(attempts, 1); assert.equal((await state()).count, 1);
      await toggle(); assert.equal((await state()).count, 0);
    });
    await t.test("deleted actor JWT rejected; safe errors/logs and no credentials exposed", async () => {
      const disposable = await user("deleted"), stale = await cookieFor(disposable, 86400, "admin");
      await prisma.user.delete({ where: { userId: disposable.userId } });
      assert.equal((await request("me/profile", { body: input(), session: stale })).status, 401);
      assert.equal((await toggle(request, other.userId, stale)).status, 401);
      assert.doesNotMatch(JSON.stringify(logs), /synthetic-private|passwordHash|novely_session|postgresql:\/\//);
      assert.equal(unsafeCleanup, false, "No attempted cleanup may delete the current DB image");
    });
  } finally {
    for (const server of servers) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
    if (prisma) {
      try {
        await prisma.user.deleteMany({ where: { userId: { in: ids } } });
        assert.equal(await prisma.user.count({ where: { userId: { in: ids } } }), 0);
        assert.equal(await prisma.profile.count({ where: { userId: { in: ids } } }), 0);
        assert.equal(await prisma.follow.count({ where: { OR: [{ followerId: { in: ids } }, { followId: { in: ids } }] } }), 0);
      } finally { await prisma.$disconnect(); await pool.end(); objects.clear(); }
    } else await pool.end();
  }
});
