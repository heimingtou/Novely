// Explicit opt-in live PG17 acceptance. Never included in default test globs.
if (process.env.NOVELY_NOVEL_STAGING_APPROVED !== "BE046-bcttdqldlvqtmepxhxwz") throw Error("Explicit Novel Staging acceptance approval required");
import assert from "node:assert/strict";
import pg from "pg";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma-transition/index.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { verifyNovelStaging, stagingPlan } from "../src/database/verify-novel-staging.js";
import { verifyAuthStaging } from "../src/database/verify-auth-staging.js";
import { createSessionTokens } from "../src/modules/auth/token.js";
import { createSupabaseCoverStorage, COVER_MAX_BYTES } from "../src/modules/novels/cover-storage.js";
import { createSupabaseAvatarStorage } from "../src/modules/users/supabase-avatar-storage.js";
import { uncertain, failAfter } from "../novel-tests/helpers/faults.js";
import { loadStaging, openStagingAdmin, readStagingSnapshot, saveEvidence, stagingRef, stagingRole } from "./helpers/novel-target.js";

const settings = loadStaging({ novel: true });
// This activation suite has controlled BE03 recovery. Refuse after env cutover,
// before any connection, so a later ad-hoc rerun cannot roll back an active app.
if (settings.environment.DATABASE_PROFILE !== "supabase-auth-staging") throw Error("Activation acceptance requires drained pre-cutover Auth env; current Novel env must not be rolled back by this suite");
const environment = { ...settings.runtime, SUPABASE_COVER_STORAGE_PROJECT_REF: stagingRef,
  SUPABASE_COVER_STORAGE_URL: settings.source.NEXT_PUBLIC_SUPABASE_URL, SUPABASE_COVER_STORAGE_SECRET_KEY: settings.source.SUPABASE_SECRET_KEY };
const config = loadConfig(environment), origin = "http://localhost:3000", prefix = "be046_" + randomBytes(6).toString("hex");
assert.ok(config.avatarStorage.projectRef === stagingRef && config.avatarStorage.url === config.coverStorage.url
  && config.avatarStorage.secretKey === config.coverStorage.secretKey, "All API/Storage targets must match Staging");
const admin = await openStagingAdmin(settings), checks = [], users = [], genreIds = [], objects = [], servers = [];
const receipt = { projectRef: stagingRef, enabled: false, checks };
let phase = "runtime-pool", before, prisma, request, admissions = 0;
const pool = new pg.Pool({ ...settings.config.pool, max: 4, onConnect: async client => {
  await verifyNovelStaging(client, settings.config); admissions++;
} });
pool.on("error", () => {});
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ioAAAAASUVORK5CYII=", "base64");
function tracked(adapter) {
  return { ...adapter, async upload(image) {
    const item = { bucket: image.bucket, key: image.key, actor: Number(image.key.split("/")[0]),
      url: `${settings.source.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${image.bucket}/${image.key}` };
    objects.push(item); // Retain exact owned key even if upload acknowledgement is lost.
    const url = await adapter.upload(image); item.uploaded = true; return url;
  } };
}
const covers = tracked(createSupabaseCoverStorage(config.coverStorage));
const avatars = tracked(createSupabaseAvatarStorage(config.avatarStorage));
const tokens = createSessionTokens({ secret: config.authSecret });
function status(result, expected) {
  if (result.status !== expected) throw Object.assign(Error("HTTP status mismatch"),
    { expectedStatus: expected, actualStatus: result.status, responseCode: result.body?.error?.code });
  return result.body.data;
}
async function checked(name, work) {
  phase = name; await work(); checks.push(name); saveEvidence("live-result.json", receipt); console.log("PASS " + name);
}
async function serve(client = prisma) {
  const server = createApp({ config, getClient: async () => client, coverStorage: covers, avatarStorage: avatars,
    logger: { error() {} } }).listen(0, "127.0.0.1");
  servers.push(server); await once(server, "listening");
  return async (path, { method = "GET", body, cookie, headers = {} } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, {
      method, headers: { Origin: origin, ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000), redirect: "error",
    });
    return { status: response.status, body: await response.json(), headers: response.headers,
      cookie: response.headers.get("set-cookie")?.split(";", 1)[0] };
  };
}
function novelForm(title, { cover = true, genre = genreIds[0], size, bytes = png } = {}) {
  const form = new FormData(); form.set("title", title); form.set("description", "Synthetic Staging BE04.6");
  form.set("status", "ongoing"); form.append("genre", String(genre));
  if (cover) {
    const content = size ? Buffer.concat([bytes, Buffer.alloc(size - bytes.length)]) : bytes;
    form.set("cover", new File([content], "untrusted.jpg", { type: "image/jpeg" }));
  }
  return form;
}
async function fingerprints() {
  const values = {};
  for (const table of stagingPlan.transitionTables) values[table] = (await admin.query(`SELECT count(*)::int AS count,
    md5(COALESCE(string_agg(h,'' ORDER BY h),'')) AS hash FROM
    (SELECT md5(row_to_json(t)::text) AS h FROM public."${table}" t) rows`)).rows[0];
  return values;
}
async function denied(client, sql, args = []) {
  await client.query("SAVEPOINT denied_operation");
  try { await assert.rejects(client.query(sql, args), e => e.code === "42501"); }
  finally { await client.query("ROLLBACK TO SAVEPOINT denied_operation"); }
}
async function cleanFixtures() {
  // IDs are discovered only under accounts created by this run's unique prefix.
  const discovered = (await admin.query("SELECT user_id FROM public.users WHERE left(username,length($1))=$1 AND left(email,length($1))=$1 AND email LIKE '%@example.invalid'", [prefix])).rows.map(r => r.user_id);
  const ids = [...new Set([...users.map(u => u.id), ...discovered])];
  await admin.query("BEGIN");
  try {
    const novels = (await admin.query("SELECT novel_id FROM public.novels WHERE author_id=ANY($1::int[]) ORDER BY novel_id FOR UPDATE", [ids])).rows.map(n => n.novel_id);
    const chapters = (await admin.query("SELECT chapter_id FROM public.chapters WHERE novel_id=ANY($1::int[]) ORDER BY chapter_id FOR UPDATE", [novels])).rows.map(c => c.chapter_id);
    for (const table of ["comments", "chapter_likes"]) await admin.query(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`, [chapters]);
    await admin.query("UPDATE public.reading_progress SET chapter_id=NULL WHERE chapter_id=ANY($1::int[])", [chapters]);
    for (const table of ["chapter_contents", "chapters"]) await admin.query(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`, [chapters]);
    for (const table of ["reading_progress", "novel_genres", "novel_likes", "bookshelves", "reviews", "interact_novel", "interact_novel_day"])
      await admin.query(`DELETE FROM public.${table} WHERE novel_id=ANY($1::int[])`, [novels]);
    await admin.query("DELETE FROM public.novels WHERE novel_id=ANY($1::int[])", [novels]);
    await admin.query("DELETE FROM public.users WHERE user_id=ANY($1::int[])", [ids]);
    await admin.query("DELETE FROM public.genres WHERE genre_id=ANY($1::smallint[]) AND slug LIKE $2", [genreIds, prefix.replaceAll("_", "-") + "%"]);
    await admin.query("COMMIT");
  } catch (error) { await admin.query("ROLLBACK"); throw error; }
  for (const object of objects) {
    assert.ok(ids.includes(object.actor), "Cleanup actor must belong to fixture run");
    const { rows: [references] } = await admin.query(`SELECT EXISTS(SELECT FROM public.profiles WHERE avatar=$1)
      OR EXISTS(SELECT FROM public.novels WHERE cover_url=$1) AS used`, [object.url]);
    assert.equal(references.used, false);
    await (object.bucket === "covers" ? covers : avatars).removeOwned(object.url, object.actor);
  }
  assert.deepEqual(await fingerprints(), before);
  receipt.fixtureCleanup = true; receipt.ownedStorageCleanup = true;
  receipt.syntheticUsers = ids.length; receipt.syntheticObjects = objects.length;
}
async function recoverBe03() {
  // Called only after HTTP servers/pool are closed and fixture cleanup completed.
  await admin.query("BEGIN");
  try {
    await admin.query(readFileSync("database/proposals/be04-6-staging-recovery.sql", "utf8"));
    const columns = (await admin.query("SELECT table_name,column_name,privilege_type,is_grantable FROM information_schema.column_privileges WHERE grantee=$1 AND table_schema='public' ORDER BY table_name,column_name,privilege_type", [stagingRole])).rows;
    const baseline = JSON.parse(readFileSync("backend/.local/novel-staging/before.json", "utf8"));
    assert.deepEqual(columns, baseline.columnRights);
    const policies = (await admin.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname")).rows;
    assert.deepEqual(policies, JSON.parse(readFileSync("backend/src/database/staging-auth-policies.json", "utf8")));
    await admin.query("COMMIT"); receipt.recoveredToBe03 = true;
    const recovered = await readStagingSnapshot(admin);
    for (const key of ["tables", "columns", "constraints", "indexes", "triggers"]) assert.deepEqual(recovered.catalog[key], baseline.catalog[key]);
    for (const key of ["functions", "triggers", "defaultAcls", "eventTriggers"]) assert.deepEqual(recovered.audit[key], baseline.audit[key]);
    const client = new pg.Client({ ...loadStaging().config.pool, connectionTimeoutMillis: 15000 });
    try { await client.connect(); await verifyAuthStaging(client, loadStaging().config); receipt.recoveryLoginPassed = true; }
    finally { await client.end(); }
    const storage = JSON.parse(readFileSync("backend/.local/novel-staging/storage-activation.json", "utf8"));
    if (storage.createdByThisActivation) {
      const base = settings.source.NEXT_PUBLIC_SUPABASE_URL, headers = { apikey: settings.source.SUPABASE_SECRET_KEY, "Content-Type": "application/json" };
      const listing = await fetch(base + "/storage/v1/object/list/covers", { method: "POST", headers, body: JSON.stringify({ prefix: "", limit: 1 }), redirect: "error" });
      assert.ok(listing.ok); assert.deepEqual(await listing.json(), []);
      const deleted = await fetch(base + "/storage/v1/bucket/covers", { method: "DELETE", headers, redirect: "error" });
      assert.ok(deleted.ok); await deleted.body?.cancel(); receipt.createdBucketRemoved = true;
    }
  } catch (error) { try { await admin.query("ROLLBACK"); } catch {} receipt.recoveryPending = true; throw error; }
}

try {
  before = await fingerprints();
  const warm = await Promise.allSettled(Array.from({ length: 4 }, () => pool.connect()));
  for (const item of warm) if (item.status === "fulfilled") item.value.release();
  const failed = warm.find(item => item.status === "rejected"); if (failed) throw failed.reason;
  prisma = new PrismaClient({ adapter: new PrismaPg(pool, { schema: "public", disposeExternalPool: false }), log: [], errorFormat: "minimal" });
  request = await serve(); let a, b, moderator, ac, bc, mc, novel, foreign, first, third;
  const title = prefix + " Kiếm Việt";
  await checked("runtime PG17 TLS/admission, health/ready, immutable schema fingerprints", async () => {
    assert.equal(admissions, 4); status(await request("health"), 200); status(await request("health/ready"), 200);
    assert.equal(settings.config.expectedIdentity.projectRef, stagingRef);
    const client = await pool.connect();
    try { await assert.rejects(verifyAuthStaging(client, settings.config), /admission rejected/); }
    finally { client.release(); }
  });
  await checked("BE03 union register/login/me and DB role session", async () => {
    for (const suffix of ["a", "b", "admin"]) {
      const response = await request("auth/register", { method: "POST", body: { username: prefix + suffix, email: prefix + suffix + "@example.invalid",
        password: "synthetic-password", confirmPassword: "synthetic-password", agreeTerms: true } });
      const user = status(response, 201).user; users.push(user);
      if (suffix === "a") { a = user; ac = response.cookie; } else if (suffix === "b") { b = user; bc = response.cookie; } else { moderator = user; mc = response.cookie; }
    }
    await admin.query("UPDATE public.users SET role='admin' WHERE user_id=$1", [moderator.id]);
    assert.equal(status(await request("auth/me", { cookie: ac }), 200).id, a.id);
    status(await request("auth/login", { method: "POST", body: { identifier: a.username, password: "synthetic-password" } }), 200);
    status(await request("auth/login", { method: "POST", body: { identifier: a.username, password: "wrong" } }), 401);
    for (const suffix of ["one", "two"]) genreIds.push((await admin.query("INSERT INTO public.genres(name,slug) VALUES($1,$2) RETURNING genre_id", [prefix + suffix, prefix.replaceAll("_", "-") + "-" + suffix])).rows[0].genre_id);
    assert.ok(status(await request("genres"), 200).some(g => g.genre_id === genreIds[0]));
  });
  await checked("real covers upload, atomic create/genres/reader promotion and draft privacy", async () => {
    novel = status(await request("writer/novels", { method: "POST", cookie: ac, body: novelForm(title) }), 201).novelId;
    assert.equal(status(await request("auth/me", { cookie: ac }), 200).role, "author");
    status(await request(`novels/${novel}`, { cookie: ac }), 404);
    assert.equal(status(await request(`writer/novels/${novel}`, { cookie: ac }), 200).published, false);
    status(await request(`writer/novels/${novel}`, { cookie: mc }), 200);
    assert.equal(status(await request("auth/me", { cookie: mc }), 200).role, "admin");
    assert.deepEqual(status(await request("writer/novels", { cookie: mc }), 200), []);
    status(await request(`writer/novels/${novel}`), 401);
    const forged = "novely_session=" + (await tokens.sign({ userId: b.id, role: "admin" }, 86400)).token;
    status(await request(`writer/novels/${novel}?viewerId=${a.id}`, { cookie: forged }), 403);
    status(await request("writer/novels", { cookie: "novely_session=invalid" }), 401);
    const expired = "novely_session=" + (await tokens.sign({ userId: a.id, role: "admin" }, -1)).token;
    status(await request("writer/novels", { cookie: expired }), 401);
    const object = objects.find(o => o.bucket === "covers" && o.uploaded);
    const publicRead = await fetch(object.url, { redirect: "error", signal: AbortSignal.timeout(15000) });
    assert.equal(publicRead.status, 200); assert.ok(Buffer.from(await publicRead.arrayBuffer()).equals(png));
  });
  await checked("profile/avatar/follow/unfollow remain functional on expanded union role", async () => {
    const form = new FormData(); form.set("username", a.username); form.set("email", a.username + "@example.invalid"); form.set("bio", "Synthetic PG17 union role");
    form.set("avatar", new File([png], "synthetic.png", { type: "image/png" }));
    status(await request("users/me/profile", { method: "PUT", cookie: ac, body: form }), 200);
    status(await request(`users/${a.id}`), 200); status(await request(`users/${a.id}/profile`, { cookie: ac }), 200);
    assert.equal(status(await request(`users/${b.id}/follow-toggle`, { method: "POST", cookie: ac }), 200).following, true);
    assert.equal(status(await request(`users/${b.id}/follow-toggle`, { method: "POST", cookie: ac }), 200).following, false);
    const counters = (await admin.query("SELECT count_following,count_follower FROM public.users WHERE user_id=$1", [a.id])).rows[0];
    assert.deepEqual(counters, { count_following: 0, count_follower: 0 });
  });
  const input = { title: "Chương 1: Unicode", content: "Đoạn một\r\n\r\nTiếng Việt 🌸", intent: "publish" };
  await checked("chapter publish/list/content/navigation, canonical write and legacy sync", async () => {
    first = status(await request(`writer/novels/${novel}/chapters`, { method: "POST", cookie: ac, body: input }), 201).chapterId;
    status(await request(`writer/novels/${novel}/chapters`, { method: "POST", cookie: ac, body: { ...input, intent: "draft", title: "Private draft" } }), 201);
    third = status(await request(`writer/novels/${novel}/chapters`, { method: "POST", cookie: ac, body: { ...input, title: "Chương 3: Gap" } }), 201).chapterId;
    const chapters = status(await request(`novels/${novel}/chapters`), 200); assert.deepEqual(chapters.map(c => c.chapter_number), [1, 3]);
    const chapter = status(await request(`novels/${novel}/chapters/1`), 200); assert.equal(chapter.content, input.content); assert.deepEqual(chapter.paragraphs, ["Đoạn một", "Tiếng Việt 🌸"]); assert.equal(chapter.next_chapter, 3);
    status(await request(`novels/${novel}/chapters/2`, { cookie: ac }), 404);
    assert.equal(status(await request(`novels/${novel}/chapters/3`), 200).prev_chapter, 1);
    status(await request(`writer/novels/${novel}/chapters/${third}`, { cookie: ac }), 200);
    assert.equal((await admin.query("SELECT content FROM public.chapter_contents WHERE chapter_id=$1", [first])).rows[0].content, input.content);
    await admin.query("UPDATE public.chapter_contents SET content=$1 WHERE chapter_id=$2", [" Legacy đĐ\r\n🌿 ", first]);
    assert.equal(status(await request(`novels/${novel}/chapters/1`), 200).content, " Legacy đĐ\r\n🌿 ");
    status(await request(`writer/novels/${novel}/chapters/${first}`, { method: "PUT", cookie: ac, body: input }), 200);
  });
  await checked("metadata update, all public catalog DTOs, filtering/search and no read side effects", async () => {
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: ac, body: novelForm(title + " updated", { cover: false, genre: genreIds[1] }) }), 200);
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: mc, body: novelForm(title + " updated", { cover: false, genre: genreIds[1] }) }), 200);
    const beforeRead = await fingerprints();
    assert.deepEqual(status(await request("novels?q=" + encodeURIComponent(prefix)), 200), []); // '_' is sanitized to a space by the reviewed contract.
    const listed = status(await request("novels?q=" + encodeURIComponent(prefix.slice(6)) + "&sort=title&limit=1"), 200); assert.equal(listed.length, 1); assert.equal(listed[0].novel_id, novel);
    const raw = status(await request(`novels/${novel}`), 200); assert.equal(raw.author.user_id, a.id);
    assert.doesNotMatch(JSON.stringify(raw), /password_hash|passwordHash|phone_number|@example.invalid/);
    const detail = status(await request(`catalog/novels/${raw.slug}`), 200); assert.equal(detail.chapters.length, 2); assert.equal(detail.rating, null);
    const home = status(await request("catalog/home"), 200); assert.deepEqual(home.map(s => s.key), ["trending", "for-you", "top-rated", "most-followed", "mood", "latest", "surprise"]);
    assert.ok(status(await request("writer/novels", { cookie: ac }), 200).some(n => n.id === novel));
    const slug = (await admin.query("SELECT slug FROM public.genres WHERE genre_id=$1", [genreIds[1]])).rows[0].slug;
    assert.ok(status(await request("novels?genre=" + slug), 200).some(n => n.novel_id === novel));
    assert.deepEqual(status(await request("novels?q=" + encodeURIComponent("%' OR true --")), 200), []);
    status(await request("novels?q=" + "x".repeat(101)), 400); status(await request("novels/2147483648"), 400);
    assert.deepEqual(await fingerprints(), beforeRead);
  });
  await checked("draft/edit/republish timestamps, word_count and parent counters", async () => {
    const old = (await admin.query("SELECT published_at FROM public.chapters WHERE chapter_id=$1", [third])).rows[0].published_at;
    status(await request(`writer/novels/${novel}/chapters/${third}`, { method: "PUT", cookie: ac, body: { ...input, title: "Edited" } }), 200);
    assert.deepEqual((await admin.query("SELECT published_at FROM public.chapters WHERE chapter_id=$1", [third])).rows[0].published_at, old);
    status(await request(`writer/novels/${novel}/chapters/${third}`, { method: "PUT", cookie: ac, body: { ...input, intent: "draft" } }), 200);
    assert.equal((await admin.query("SELECT published_at FROM public.chapters WHERE chapter_id=$1", [third])).rows[0].published_at, null);
    assert.equal((await admin.query("SELECT count_chapter FROM public.novels WHERE novel_id=$1", [novel])).rows[0].count_chapter, 1);
    status(await request(`writer/novels/${novel}/chapters/${third}`, { method: "PUT", cookie: ac, body: input }), 200);
    const row = (await admin.query("SELECT published_at,word_count FROM public.chapters WHERE chapter_id=$1", [third])).rows[0]; assert.ok(row.published_at >= old); assert.equal(row.word_count, 5);
  });
  await checked("atomic rollback after promotion and genres under restricted LOGIN", async () => {
    const result = await request("auth/register", { method: "POST", body: { username: prefix + "rollback", email: prefix + "rollback@example.invalid",
      password: "synthetic-password", confirmPassword: "synthetic-password", agreeTerms: true } });
    const user = status(result, 201).user; users.push(user);
    const bad = await serve(failAfter(prisma, /INSERT INTO public.novel_genres/));
    status(await bad("writer/novels", { method: "POST", cookie: result.cookie, body: novelForm(prefix + " rollback") }), 409);
    assert.equal((await admin.query("SELECT role FROM public.users WHERE user_id=$1", [user.id])).rows[0].role, "reader");
    assert.equal((await admin.query("SELECT count(*)::int AS n FROM public.novels WHERE author_id=$1", [user.id])).rows[0].n, 0);
  });
  await checked("real cover size/MIME validation, CSRF and anonymous write denial", async () => {
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: ac, body: novelForm(title, { size: COVER_MAX_BYTES }) }), 200);
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: ac, body: novelForm(title, { size: COVER_MAX_BYTES + 1 }) }), 400);
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: ac, body: novelForm(title, { size: 3 * 1024 * 1024 }) }), 413);
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: ac, body: novelForm(title, { bytes: Buffer.from("not-an-image") }) }), 400);
    status(await request(`writer/novels/${novel}`, { method: "PUT", cookie: ac, body: novelForm(title), headers: { Origin: "" } }), 403);
    const form = novelForm(title); form.set("role", "admin"); status(await request("writer/novels", { method: "POST", cookie: ac, body: form }), 400);
    const key = `${a.id}/${randomUUID()}.png`; objects.push({ bucket: "covers", key, actor: a.id, url: `${config.coverStorage.url}/storage/v1/object/public/covers/${key}` });
    const denied = await fetch(`${config.coverStorage.url}/storage/v1/object/covers/${key}`, { method: "POST",
      headers: { apikey: settings.source.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, "Content-Type": "image/png" }, body: png, redirect: "error", signal: AbortSignal.timeout(15000) });
    assert.ok([400, 401, 403].includes(denied.status)); await denied.body?.cancel(); receipt.anonymousWriteHttp = denied.status;
  });
  await checked("MAX+1 concurrent chapter writes and first30/seven-day statistics", async () => {
    await admin.query(`INSERT INTO public.chapters(novel_id,chapter_number,title,status,content,published_at)
      SELECT $1,i,'Synthetic statistics '||i,'published','Synthetic PG17 statistics',now() FROM generate_series(4,34) i`, [novel]);
    const results = await Promise.all(Array.from({ length: 4 }, (_, i) => request(`writer/novels/${novel}/chapters`, { method: "POST", cookie: ac,
      body: { ...input, title: "Concurrent " + i, intent: i % 2 ? "draft" : "publish" } })));
    for (const result of results) status(result, 201);
    const numbers = (await admin.query("SELECT chapter_number FROM public.chapters WHERE novel_id=$1 AND chapter_number>34 ORDER BY chapter_number", [novel])).rows.map(c => c.chapter_number);
    assert.deepEqual(numbers, [35, 36, 37, 38]);
    await admin.query("INSERT INTO public.interact_novel(novel_id,view,under_eighteen,male) VALUES($1,123,2,2)", [novel]);
    await admin.query("INSERT INTO public.interact_novel_day(novel_id,day,count_view,count_like) VALUES($1,CURRENT_DATE,12,4)", [novel]);
    const statistics = status(await request(`writer/novels/${novel}/statistics`, { cookie: ac }), 200);
    assert.equal(statistics.daily.dates.length, 7); assert.equal(statistics.daily.readers.at(-1), 12); assert.equal(statistics.chapterEngagement.chapters.length, 30);
    assert.deepEqual(statistics.demographics.age, [["Dưới 18", 100]]);
    const totals = (await admin.query("SELECT n.count_chapter,(SELECT count(*)::int FROM public.chapters c WHERE c.novel_id=n.novel_id AND c.status='published') AS actual FROM public.novels n WHERE novel_id=$1", [novel])).rows[0];
    assert.equal(totals.count_chapter, totals.actual);
  });
  await checked("least privilege/RLS, role escalation, invoker-only legacy writes and FK protections", async () => {
    foreign = status(await request("writer/novels", { method: "POST", cookie: bc, body: novelForm(prefix + " foreign") }), 201).novelId;
    status(await request(`writer/novels/${foreign}/chapters/${third}`, { cookie: bc }), 404);
    status(await request(`writer/novels/${foreign}/chapters/${third}`, { method: "PUT", cookie: bc, body: input }), 404);
    const client = await pool.connect();
    try {
      await client.query("BEGIN"); await client.query("SELECT set_config('novely.actor_id',$1,true)", [String(a.id)]);
      await denied(client, "INSERT INTO public.novels(author_id,title,slug) VALUES($1,'forbidden','forbidden')", [a.id]);
      await denied(client, "UPDATE public.users SET role='admin' WHERE user_id=$1", [a.id]);
      await denied(client, "UPDATE public.users SET password_hash='forbidden' WHERE user_id=$1", [a.id]);
      await denied(client, "UPDATE public.novels SET count_like=900 WHERE novel_id=$1", [novel]);
      await denied(client, "UPDATE public.chapters SET count_comment=900 WHERE chapter_id=$1", [first]);
      await denied(client, "SELECT nextval('public.users_user_id_seq')");
      await denied(client, "CREATE TABLE public.be046_forbidden(id integer)");
      assert.equal((await client.query("UPDATE public.novels SET title='forbidden' WHERE novel_id=$1", [foreign])).rowCount, 0);
      assert.equal((await client.query("UPDATE public.chapter_contents SET content='forbidden' WHERE chapter_id=$1", [first])).rowCount, 0);
    } finally { await client.query("ROLLBACK"); client.release(); }
  });
  await checked("actual PG17 deadlock abort and ordered locks, no partial transaction", async () => {
    const left = await pool.connect(), right = await pool.connect();
    try {
      for (const client of [left, right]) { await client.query("BEGIN"); await client.query("SELECT set_config('novely.actor_id',$1,true)", [String(moderator.id)]); }
      await left.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE", [novel]);
      await right.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE", [foreign]);
      const results = await Promise.all([
        left.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE", [foreign]).then(() => ({}), error => ({ error })),
        right.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE", [novel]).then(() => ({}), error => ({ error })),
      ]);
      assert.equal(results.filter(r => r.error?.code === "40P01").length, 1);
      await assert.rejects((results[0].error ? left : right).query("SELECT 1"), e => e.code === "25P02");
    } finally { await left.query("ROLLBACK"); await right.query("ROLLBACK"); left.release(); right.release(); }
  });
  await checked("commit acknowledgement unknown: actual commit and rollback retain images without retry", async () => {
    for (const rollback of [false, true]) {
      const call = await serve(uncertain(prisma, rollback)), name = prefix + " unknown " + rollback;
      const result = await call("writer/novels", { method: "POST", cookie: ac, body: novelForm(name) });
      status(result, 503); assert.equal(result.body.error.code, "COMMIT_OUTCOME_UNKNOWN");
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM public.novels WHERE title=$1 AND author_id=$2", [name, a.id])).rows[0].n, rollback ? 0 : 1);
    }
  });
  await checked("child-first replies/likes/progress cleanup, rollback and other novel preservation", async () => {
    const parent = (await admin.query("INSERT INTO public.comments(user_id,chapter_id,content) VALUES($1,$2,'Synthetic parent') RETURNING comment_id", [b.id, first])).rows[0].comment_id;
    await admin.query("BEGIN");
    try { await assert.rejects(admin.query("INSERT INTO public.comments(user_id,chapter_id,parent_id,content) VALUES($1,$2,$3,'Cross-chapter forbidden')", [b.id, third, parent]), error => error.code === "23503"); }
    finally { await admin.query("ROLLBACK"); }
    const reply = (await admin.query("INSERT INTO public.comments(user_id,chapter_id,parent_id,content) VALUES($1,$2,$3,'Synthetic reply') RETURNING comment_id", [a.id, first, parent])).rows[0].comment_id;
    await admin.query("INSERT INTO public.comments(user_id,chapter_id,parent_id,content) VALUES($1,$2,$3,'Synthetic grandchild')", [b.id, first, reply]);
    await admin.query("INSERT INTO public.chapter_likes(user_id,chapter_id) VALUES($1,$2)", [b.id, first]);
    await admin.query("INSERT INTO public.reading_progress(user_id,novel_id,chapter_id,progress_percent,scroll_position) VALUES($1,$2,$3,0.5,42)", [b.id, novel, first]);
    assert.deepEqual((await admin.query("SELECT count_comment,count_like FROM public.chapters WHERE chapter_id=$1", [first])).rows[0], { count_comment: 3, count_like: 1 });
    const counters = status(await request(`writer/novels/${novel}/statistics`, { cookie: ac }), 200);
    assert.equal(counters.chapterEngagement.votes[0], 1); assert.equal(counters.chapterEngagement.comments[0], 3);
    const beforeDelete = await fingerprints(), bad = await serve(failAfter(prisma, /DELETE FROM public.chapter_contents/));
    status(await bad(`writer/novels/${novel}/chapters/${first}`, { method: "DELETE", cookie: ac }), 409); assert.deepEqual(await fingerprints(), beforeDelete);
    status(await request(`writer/novels/${novel}/chapters/${first}`, { method: "DELETE", cookie: ac }), 200);
    assert.deepEqual((await admin.query("SELECT chapter_id,progress_percent,scroll_position FROM public.reading_progress WHERE user_id=$1 AND novel_id=$2", [b.id, novel])).rows[0], { chapter_id: null, progress_percent: 0.5, scroll_position: 42 });
    for (const table of ["comments", "chapter_likes", "chapter_contents", "chapters"]) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM public.${table} WHERE chapter_id=$1`, [first])).rows[0].n, 0);
    await admin.query("INSERT INTO public.novel_likes(user_id,novel_id) VALUES($1,$2)", [b.id, novel]);
    await admin.query("INSERT INTO public.bookshelves(user_id,novel_id) VALUES($1,$2)", [b.id, novel]);
    await admin.query("INSERT INTO public.reviews(user_id,novel_id,rating) VALUES($1,$2,4)", [b.id, novel]);
    const preserved = (await admin.query("SELECT md5(row_to_json(n)::text) AS hash FROM public.novels n WHERE novel_id=$1", [foreign])).rows[0];
    status(await request(`writer/novels/${novel}`, { method: "DELETE", cookie: bc }), 403);
    const beforeWhole = await fingerprints(), badWhole = await serve(failAfter(prisma, /DELETE FROM public.interact_novel_day/));
    status(await badWhole(`writer/novels/${novel}`, { method: "DELETE", cookie: ac }), 409); assert.deepEqual(await fingerprints(), beforeWhole);
    status(await request(`writer/novels/${novel}`, { method: "DELETE", cookie: ac }), 200);
    assert.equal((await admin.query("SELECT count(*)::int AS n FROM public.novels WHERE novel_id=$1", [novel])).rows[0].n, 0);
    assert.deepEqual((await admin.query("SELECT md5(row_to_json(n)::text) AS hash FROM public.novels n WHERE novel_id=$1", [foreign])).rows[0], preserved);
  });
  await checked("last published chapter deletion unpublishes parent, no stale counters", async () => {
    const chapter = status(await request(`writer/novels/${foreign}/chapters`, { method: "POST", cookie: bc, body: input }), 201).chapterId;
    status(await request(`writer/novels/${foreign}/chapters/${chapter}`, { method: "DELETE", cookie: bc }), 200);
    assert.deepEqual((await admin.query("SELECT published,count_chapter,last_chapter_at FROM public.novels WHERE novel_id=$1", [foreign])).rows[0], { published: false, count_chapter: 0, last_chapter_at: null });
  });
  await checked("actor context is cleared on every physical pooled connection", async () => {
    const clients = await Promise.all(Array.from({ length: 4 }, () => pool.connect()));
    try { for (const client of clients) assert.ok([null, ""].includes((await client.query("SELECT current_setting('novely.actor_id',true) AS actor")).rows[0].actor)); }
    finally { for (const client of clients) client.release(); }
  });
  receipt.passed = true;
} catch (error) {
  receipt.passed = false; receipt.failure = { phase, code: error.code ?? error.name,
    ...(Number.isInteger(error.actualStatus) ? { actualStatus: error.actualStatus, expectedStatus: error.expectedStatus, responseCode: error.responseCode } : {}) };
  console.log("FAIL " + phase); process.exitCode = 1;
} finally {
  for (const server of servers) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  try { if (before) await cleanFixtures(); }
  catch (error) { receipt.fixtureCleanup = false; receipt.cleanupFailure = error.code ?? error.name; process.exitCode = 1; }
  await prisma?.$disconnect(); await pool.end();
  if (!receipt.passed || !receipt.fixtureCleanup) {
    try { await recoverBe03(); } catch { receipt.recoveryPending = true; }
  } else {
    const final = await readStagingSnapshot(admin);
    assert.equal(final.audit.policies.length, 41); assert.equal(final.columnRights.length, 134);
    saveEvidence("after.json", final); receipt.admittedConnections = admissions;
  }
  await admin.end(); saveEvidence("live-result.json", receipt);
  console.log(JSON.stringify(receipt));
}
