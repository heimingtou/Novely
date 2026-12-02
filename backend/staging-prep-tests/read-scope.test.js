import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma-transition/index.js";
import { limitedLocal } from "../integration-prep-tests/helpers/limited-local.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

test("Staging proposal — Local limited role, novels/reviews and inherited TEMP", async (t) => {
  const env = await limitedLocal({ includeReadTables: true, publicTemp: true });
  const prisma = new PrismaClient({ adapter: new PrismaPg(env.runtime, { schema: "public", disposeExternalPool: false }), log: [], errorFormat: "minimal" });
  const config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: randomBytes(48).toString("base64url") });
  let server;
  try {
    server = createApp({ config, getClient: async () => prisma, logger: { error() {} } }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}/api/v1`;
    const users = [];
    for (const name of ["reader_owner", "reader_other"]) {
      const response = await fetch(base + "/auth/register", { method: "POST",
        headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
        body: JSON.stringify({ username: name, email: name + "@example.invalid", password: "synthetic-password",
          confirmPassword: "synthetic-password", agreeTerms: true }) });
      assert.equal(response.status, 201);
      users.push({ ...(await response.json()).data.user, cookie: response.headers.get("set-cookie").split(";", 1)[0] });
    }
    const [owner, other] = users;
    // Admin seeds only synthetic read-domain fixtures; all application reads use LOGIN role.
    await env.admin.query(`INSERT INTO public.novels(author_id,title,slug,published) VALUES
      ($1,'Public','stage-public',true),($1,'Private draft','stage-draft',false),($2,'Review target','stage-review',true)`, [owner.id, other.id]);
    await env.admin.query(`INSERT INTO public.reviews(user_id,novel_id,rating,content)
      SELECT $1,novel_id,5,NULL FROM public.novels WHERE slug='stage-review'`, [owner.id]);
    await t.test("exact read projections satisfy PublicUserLegacy/ProfilePage with owned draft and reviews", async () => {
      for (const [path, cookie, privateData] of [[`users/${owner.id}`, owner.cookie, false],
        [`users/${owner.id}/profile`, undefined, false], [`users/${owner.id}/profile`, owner.cookie, true]]) {
        const response = await fetch(base + "/" + path, { headers: cookie ? { Cookie: cookie } : {} });
        assert.equal(response.status, 200); const data = (await response.json()).data;
        if (path.endsWith("/profile")) {
          assert.equal(Object.hasOwn(data, "email"), privateData);
          assert.equal(data.stories.length, privateData ? 2 : 1);
          assert.equal(data.reviews.length, 1); assert.equal(data.reviews[0].title, "Review target");
        } else { assert.equal(data.novels.length, 1); assert.equal(data.novels[0].slug, "stage-public"); }
      }
    });
    await t.test("extra read columns and all novels/reviews writes stay forbidden", async () => {
      for (const sql of ["SELECT count_like FROM public.novels", "SELECT updated_at FROM public.reviews",
        "UPDATE public.novels SET title='forbidden'", "DELETE FROM public.reviews", "TRUNCATE public.novels",
        "INSERT INTO public.reviews(user_id,novel_id,rating) VALUES(1,1,5)"]) {
        await assert.rejects(env.runtime.query(sql), (e) => e.code === "42501");
      }
    });
    await t.test("PUBLIC TEMP is not globally revoked; explicit pg_temp-last prevents trigger shadowing", async () => {
      const c = await env.runtime.connect();
      try {
        await c.query("BEGIN");
        assert.equal((await c.query("SELECT has_database_privilege(current_user,current_database(),'TEMP') AS allowed")).rows[0].allowed, true);
        assert.equal((await c.query("SELECT current_setting('search_path') AS value")).rows[0].value.replaceAll(" ", ""), "pg_catalog,public,pg_temp");
        await c.query("SELECT set_config('novely.actor_id',$1,true)", [String(owner.id)]);
        await c.query("CREATE TEMP TABLE users(user_id int,count_following int,count_follower int)");
        await c.query("INSERT INTO pg_temp.users VALUES($1,100,100),($2,100,100)", [owner.id, other.id]);
        await c.query("INSERT INTO public.follows(follower_id,follow_id) VALUES($1,$2)", [owner.id, other.id]);
        assert.equal((await c.query("SELECT count_following FROM public.users WHERE user_id=$1", [owner.id])).rows[0].count_following, 1);
        assert.equal((await c.query("SELECT count_follower FROM public.users WHERE user_id=$1", [other.id])).rows[0].count_follower, 1);
        assert.ok((await c.query("SELECT count_following FROM pg_temp.users")).rows.every((r) => r.count_following === 100));
      } finally { await c.query("ROLLBACK"); c.release(); }
    });
    await t.test("draft cloud proposal stops before DDL on unapproved/wrong target", async () => {
      const c = await env.admin.connect();
      try {
        const sql = await readFile(new URL("../../database/proposals/be03-5b-staging-auth-user-role.sql", import.meta.url), "utf8");
        await assert.rejects(c.query(sql), (e) => e.code === "P0001" && /approval interlock/.test(e.message));
      } finally { await c.query("ROLLBACK"); c.release(); }
    });
  } finally {
    if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
    await prisma.$disconnect(); await env.close();
  }
});
