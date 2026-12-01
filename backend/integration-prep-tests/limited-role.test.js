import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma-transition/index.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { limitedLocal } from "./helpers/limited-local.js";
import { createSupabaseAvatarStorage } from "../src/modules/users/supabase-avatar-storage.js";

test("BE03.5a LOGIN role without superuser/BYPASSRLS — isolated Local database", { timeout: 60000 }, async (t) => {
  const env = await limitedLocal();
  const prisma = new PrismaClient({ adapter: new PrismaPg(env.runtime, { schema: "public", disposeExternalPool: false }),
    log: [], errorFormat: "minimal" });
  const secret = randomBytes(48).toString("base64url"), origin = "http://localhost:3000";
  const config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: secret, CORS_ORIGINS: origin });
  const servers = [];
  const http = [];
  const storage = createSupabaseAvatarStorage({ projectRef: "abcdefghijklmnopqrst", url: "https://abcdefghijklmnopqrst.supabase.co",
    secretKey: "sb_secret_" + "synthetic".repeat(5) }, { fetchImpl: async (url, options) => {
    http.push({ url, method: options.method, body: options.body }); return new Response("{}", { status: 200 });
  } });
  async function serve(client = prisma) {
    const server = createApp({ config, getClient: async () => client, avatarStorage: storage, logger: { error() {} } }).listen(0, "127.0.0.1");
    servers.push(server); await once(server, "listening");
    return async (path, { method = "GET", body, cookie } = {}) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, {
        method, headers: { Origin: origin, ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";", 1)[0] };
    };
  }
  async function asActor(id, work) {
    const client = await env.runtime.connect();
    try { await client.query("BEGIN"); await client.query("SELECT set_config('novely.actor_id',$1,true)", [String(id)]); await work(client); }
    finally { await client.query("ROLLBACK"); client.release(); }
  }
  async function denied(client, sql, params) {
    await client.query("SAVEPOINT forbidden");
    try { await assert.rejects(client.query(sql, params), (e) => e.code === "42501"); }
    finally { await client.query("ROLLBACK TO SAVEPOINT forbidden"); }
  }
  let actor, target, actorCookie, targetCookie;
  try {
    const request = await serve();
    await t.test("actual role identity, zero membership, FORCE RLS and column grants", async () => {
      const { rows: [role] } = await env.runtime.query(`SELECT current_user AS name,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit
        FROM pg_roles WHERE rolname=current_user`);
      assert.deepEqual(role, { name: env.role, rolsuper: false, rolbypassrls: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolinherit: false });
      assert.equal((await env.runtime.query("SELECT count(*)::int AS n FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)")).rows[0].n, 0);
      const { rows } = await env.runtime.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid IN ('public.users'::regclass,'public.profiles'::regclass,'public.follows'::regclass)");
      assert.equal(rows.length, 3); assert.ok(rows.every((r) => r.relrowsecurity && r.relforcerowsecurity));
      for (const column of ["role", "password_hash", "level", "email_verified"]) {
        assert.equal((await env.runtime.query("SELECT has_column_privilege(current_user,'public.users',$1,'UPDATE') AS allowed", [column])).rows[0].allowed, false);
      }
    });
    await t.test("register users+profiles, login and me succeed as the restricted LOGIN role", async () => {
      for (const name of ["actor", "target"]) {
        const result = await request("auth/register", { method: "POST", body: { username: "limited_" + name,
          email: name + "@example.invalid", password: "synthetic-password", confirmPassword: "synthetic-password", agreeTerms: true } });
        assert.equal(result.status, 201);
        if (name === "actor") { actor = result.body.data.user; actorCookie = result.cookie; }
        else { target = result.body.data.user; targetCookie = result.cookie; }
      }
      const login = await request("auth/login", { method: "POST", body: { identifier: "actor@example.invalid", password: "synthetic-password" } });
      assert.equal(login.status, 200);
      assert.equal((await request("auth/me", { cookie: actorCookie })).body.data.id, actor.id);
      assert.equal(await prisma.profile.count(), 2);
    });
    await t.test("profile update/upsert and duplicates use real restricted-role transactions", async () => {
      const body = { username: "limited_actor", email: "actor@example.invalid", bio: "limited bio", birthday: "2000-02-29" };
      const updated = await request("users/me/profile", { method: "PUT", cookie: actorCookie, body });
      assert.equal(updated.status, 200);
      assert.equal((await prisma.profile.findUnique({ where: { userId: actor.id }, select: { bio: true } })).bio, "limited bio");
      const duplicate = await request("users/me/profile", { method: "PUT", cookie: actorCookie,
        body: { ...body, email: "target@example.invalid", bio: "must rollback" } });
      assert.equal(duplicate.status, 409); assert.equal(duplicate.body.error.code, "EMAIL_EXISTS");
      assert.equal((await prisma.profile.findUnique({ where: { userId: actor.id }, select: { bio: true } })).bio, "limited bio");
    });
    await t.test("RLS prevents foreign profile/user edits and forged follow mutations", async () => {
      await asActor(actor.id, async (client) => {
        assert.equal((await client.query("UPDATE public.users SET username='forbidden' WHERE user_id=$1", [target.id])).rowCount, 0);
        assert.equal((await client.query("UPDATE public.profiles SET bio='forbidden' WHERE user_id=$1", [target.id])).rowCount, 0);
        await denied(client, "INSERT INTO public.profiles(user_id,bio) VALUES($1,'forbidden') ON CONFLICT(user_id) DO UPDATE SET bio=EXCLUDED.bio", [target.id]);
        await denied(client, "INSERT INTO public.follows(follower_id,follow_id) VALUES($1,$2)", [target.id, actor.id]);
        await denied(client, "UPDATE public.users SET count_follower=999 WHERE user_id=$1", [actor.id]);
        assert.equal((await client.query("UPDATE public.users SET count_following=999 WHERE user_id=$1", [target.id])).rowCount, 0);
      });
    });
    await t.test("restricted avatar write uses the real adapter with fake HTTP; old retained, rolled-back new removed", async () => {
      function form() {
        const body = new FormData(); body.set("username", "limited_actor"); body.set("email", "actor@example.invalid");
        body.set("avatar", new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "untrusted.jpg"));
        return body;
      }
      for (let i = 0; i < 2; i++) assert.equal((await request("users/me/profile", { method: "PUT", cookie: actorCookie, body: form() })).status, 200);
      assert.equal(http.filter((c) => c.method === "DELETE").length, 0);
      const current = (await prisma.profile.findUnique({ where: { userId: actor.id }, select: { avatar: true } })).avatar;
      const broken = { user: prisma.user, $transaction: (work, options) => prisma.$transaction((tx) => work(new Proxy(tx, {
        get(target, key) {
          if (key === "profile") return { ...tx.profile, upsert: async (args) => {
            await tx.profile.upsert(args); return tx.profile.create({ data: { userId: actor.id } });
          } };
          const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value;
        },
      })), options) };
      const call = await serve(broken);
      assert.equal((await call("users/me/profile", { method: "PUT", cookie: actorCookie, body: form() })).status, 500);
      assert.equal((await prisma.profile.findUnique({ where: { userId: actor.id }, select: { avatar: true } })).avatar, current);
      const deleted = http.filter((c) => c.method === "DELETE"); assert.equal(deleted.length, 1);
      assert.equal(current.endsWith(JSON.parse(deleted[0].body).prefixes[0]), false);
    });
    await t.test("owner row locks block a second writer; foreign FOR UPDATE stays RLS-filtered", async () => {
      const holder = await env.runtime.connect(), contender = await env.runtime.connect();
      try {
        await holder.query("BEGIN"); await holder.query("SELECT set_config('novely.actor_id',$1,true)", [String(actor.id)]);
        const locked = await holder.query("SELECT user_id FROM public.users WHERE user_id IN ($1,$2) ORDER BY user_id FOR UPDATE", [actor.id, target.id]);
        assert.deepEqual(locked.rows.map((r) => r.user_id), [actor.id]);
        await contender.query("BEGIN"); await contender.query("SELECT set_config('novely.actor_id',$1,true)", [String(actor.id)]);
        await contender.query("SET LOCAL lock_timeout='100ms'");
        await assert.rejects(contender.query("SELECT user_id FROM public.users WHERE user_id=$1 FOR UPDATE", [actor.id]), (e) => e.code === "55P03");
      } finally { await holder.query("ROLLBACK"); await contender.query("ROLLBACK"); holder.release(); contender.release(); }
    });
    await t.test("follow/unfollow and reciprocal concurrency invoke counter triggers through RLS", async () => {
      const toggle = (id, cookie) => request(`users/${id}/follow-toggle`, { method: "POST", cookie });
      const results = await Promise.all([toggle(target.id, actorCookie), toggle(actor.id, targetCookie)]);
      assert.deepEqual(results.map((r) => r.status), [200, 200]);
      for (const id of [actor.id, target.id]) {
        const user = await prisma.user.findUnique({ where: { userId: id }, select: { countFollower: true, countFollowing: true } });
        assert.deepEqual(user, { countFollower: 1, countFollowing: 1 });
      }
      await asActor(actor.id, async (client) => {
        assert.equal((await client.query("DELETE FROM public.follows WHERE follower_id=$1 AND follow_id=$2", [target.id, actor.id])).rowCount, 0);
      });
      assert.equal((await toggle(target.id, actorCookie)).status, 200);
      assert.equal((await toggle(actor.id, targetCookie)).status, 200);
      const pair = await Promise.all([toggle(target.id, actorCookie), toggle(target.id, actorCookie)]);
      assert.deepEqual(pair.map((r) => r.body.data.following).sort(), [false, true]);
      assert.equal(await prisma.follow.count(), 0);
      for (const id of [actor.id, target.id]) assert.deepEqual(await prisma.user.findUnique({ where: { userId: id },
        select: { countFollower: true, countFollowing: true } }), { countFollower: 0, countFollowing: 0 });
    });
    await t.test("role/hash/counters escalation, DDL, sequence use and privileged functions are forbidden", async () => {
      await asActor(actor.id, async (client) => {
        for (const sql of ["UPDATE public.users SET role='admin'", "UPDATE public.users SET password_hash='evil'",
          "INSERT INTO public.users(username,email,password_hash,role) VALUES('forbidden','f@example.invalid','synthetic','admin')",
          "TRUNCATE public.users", "DELETE FROM public.users", "UPDATE public.follows SET follower_id=1",
          "DELETE FROM public.profiles",
          "CREATE TABLE public.forbidden(id int)", "CREATE ROLE forbidden_role", "SET ROLE postgres",
          "CREATE TEMP TABLE forbidden_temp(id int)",
          "SELECT public.trg_follows_count()", "SELECT nextval('public.users_user_id_seq')"]) await denied(client, sql);
        await denied(client, "UPDATE public.users SET count_following=count_following+1 WHERE user_id=$1", [actor.id]);
      });
    });
    await t.test("registration failure after user insert rolls back without elevated DML", async () => {
      const broken = { user: prisma.user, $transaction: (work, options) => prisma.$transaction((tx) => work({
        user: tx.user, $queryRaw: tx.$queryRaw.bind(tx), profile: { create: async (args) => {
          await tx.profile.create(args); return tx.profile.create(args);
        } },
      }), options) };
      const call = await serve(broken);
      const result = await call("auth/register", { method: "POST", body: { username: "limited_rollback", email: "rollback@example.invalid",
        password: "synthetic-password", confirmPassword: "synthetic-password", agreeTerms: true } });
      assert.equal(result.status, 500); assert.equal(result.cookie, undefined);
      assert.equal(await prisma.user.count({ where: { username: "limited_rollback" } }), 0);
    });
    await t.test("actor context disappears after commit/rollback and cannot leak through pool", async () => {
      await asActor(actor.id, async () => {});
      for (const result of await Promise.all([1, 2, 3].map(() => env.runtime.query("SELECT NULLIF(current_setting('novely.actor_id',true),'') AS actor")))) {
        assert.equal(result.rows[0].actor, null);
      }
      const noContext = await env.runtime.query("UPDATE public.profiles SET bio='forbidden' WHERE user_id=$1", [actor.id]);
      assert.equal(noContext.rowCount, 0);
    });
  } finally {
    for (const server of servers) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
    await prisma.$disconnect();
    await env.close(); // Drops disposable database and role; asserts source metadata unchanged.
  }
});
