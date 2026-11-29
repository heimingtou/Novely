import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import pg from "pg";
import { openRestore, restoreConfig } from "../../scripts/lib/restore-target.js";

// Auth/write defaults to three tables. Staging prep can opt into novels/reviews.
// Only metadata is copied into a NEW disposable Local database; never source data.
const baseTables = ["users", "profiles", "follows"];
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
async function definitions(client, tables) {
  const result = [];
  for (const table of tables) {
    const { rows: columns } = await client.query(`SELECT a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,
      a.attnotnull AS required,a.attidentity AS identity,pg_get_expr(d.adbin,d.adrelid) AS default
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`, ["public." + table]);
    const { rows: constraints } = await client.query(`SELECT conname AS name,contype AS type,pg_get_constraintdef(oid) AS definition
      FROM pg_constraint WHERE conrelid=$1::regclass ORDER BY conname`, ["public." + table]);
    result.push({ table, columns, constraints });
  }
  const { rows: triggers } = await client.query(`SELECT pg_get_triggerdef(t.oid) AS definition,
    pg_get_functiondef(p.oid) AS function,p.prosecdef AS definer FROM pg_trigger t
    JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid=ANY($1::regclass[]) AND NOT t.tgisinternal ORDER BY t.tgname`,
  [tables.map((table) => "public." + table)]);
  assert.ok(triggers.every((row) => !row.definer));
  return { tables: result, triggers };
}
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export async function limitedLocal({ includeReadTables = false, includeNovelTables = false, publicTemp = false } = {}) {
  const tables = includeNovelTables
    ? [...baseTables, "novels", "reviews", "genres", "novel_genres", "chapters", "chapter_contents",
      "chapter_likes", "comments", "novel_likes", "bookshelves", "reading_progress", "interact_novel", "interact_novel_day",
      "forum_category", "forum_post", "forum_comment", "forum_reaction", "forum_report"]
    : [...baseTables, ...(includeReadTables ? ["novels", "reviews"] : [])];
  const source = await openRestore(); // Rejects Supabase and verifies Local identity first.
  const metadata = await definitions(source.client, tables), before = digest(metadata);
  const suffix = randomBytes(6).toString("hex");
  const database = "novely_be035a_" + suffix, role = "novely_be035a_" + suffix;
  const password = randomBytes(48).toString("base64url");
  let admin, runtime, createdDb = false, createdRole = false;
  const adminUrl = new URL(restoreConfig().pool.connectionString); adminUrl.pathname = "/" + database;
  async function close() {
    await runtime?.end(); await admin?.end();
    try {
      if (createdDb) await source.client.query(`DROP DATABASE ${quote(database)} WITH (FORCE)`);
      if (createdRole) await source.client.query(`DROP ROLE ${quote(role)}`);
      assert.equal(digest(await definitions(source.client, tables)), before, "Source business schema changed");
      const { rows: [remaining] } = await source.client.query("SELECT EXISTS(SELECT FROM pg_roles WHERE rolname=$1) AS role,EXISTS(SELECT FROM pg_database WHERE datname=$2) AS database", [role, database]);
      assert.deepEqual(remaining, { role: false, database: false });
    } finally { source.client.release(); await source.pool.end(); }
  }
  try {
    // Password is generated in memory, never emitted, stored in Git, or in a log.
    await source.client.query(`CREATE ROLE ${quote(role)} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5 PASSWORD '${password}'`);
    createdRole = true;
    for (const table of tables) {
      const { rows: [rights] } = await source.client.query(`SELECT
        has_any_column_privilege($1,$2,'INSERT,UPDATE') OR has_table_privilege($1,$2,'DELETE,TRUNCATE') AS writable`, [role, "public." + table]);
      assert.equal(rights.writable, false, "Disposable role inherited source DML privileges");
    }
    await source.client.query(`CREATE DATABASE ${quote(database)} TEMPLATE template0`); createdDb = true;
    admin = new pg.Pool({ ...restoreConfig().pool, connectionString: adminUrl.toString() });
    await admin.query(`REVOKE CONNECT${publicTemp ? "" : ",TEMPORARY"} ON DATABASE ${quote(database)} FROM PUBLIC;
      GRANT CONNECT ON DATABASE ${quote(database)} TO ${quote(role)};
      REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO ${quote(role)}`);
    for (const { table, columns } of metadata.tables) {
      const ddl = columns.map((c) => `${quote(c.name)} ${c.type}${c.identity ? " GENERATED ALWAYS AS IDENTITY" : c.default ? " DEFAULT " + c.default : ""}${c.required ? " NOT NULL" : ""}`);
      await admin.query(`CREATE TABLE public.${quote(table)}(${ddl.join(",")})`);
    }
    for (const foreign of [false, true]) for (const { table, constraints } of metadata.tables) {
      for (const constraint of constraints.filter((c) => (c.type === "f") === foreign)) {
        await admin.query(`ALTER TABLE public.${quote(table)} ADD CONSTRAINT ${quote(constraint.name)} ${constraint.definition}`);
      }
    }
    for (const definition of new Set(metadata.triggers.map((row) => row.function))) await admin.query(definition);
    for (const row of metadata.triggers) await admin.query(row.definition);
    const r = quote(role), actor = "NULLIF(current_setting('novely.actor_id',true),'')::integer";
    await admin.query(`
      REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
      REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
      REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
      GRANT SELECT(user_id,username,email,password_hash,role,level,created_at,count_following,count_follower),
        INSERT(username,email,password_hash),UPDATE(username,email,updated_at,count_following,count_follower) ON public.users TO ${r};
      GRANT SELECT(user_id,avatar,bio,birthday,gender,phone_number,fb_link),
        INSERT(user_id,avatar,bio,birthday,gender,phone_number,fb_link),
        UPDATE(avatar,bio,birthday,gender,phone_number,fb_link) ON public.profiles TO ${r};
      -- Prisma explicitly supplies created_at's now() default for follows.create.
      GRANT SELECT(follower_id,follow_id,created_at),INSERT(follower_id,follow_id,created_at),DELETE ON public.follows TO ${r};
      ALTER TABLE public.users ENABLE ROW LEVEL SECURITY; ALTER TABLE public.users FORCE ROW LEVEL SECURITY;
      ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
      ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY; ALTER TABLE public.follows FORCE ROW LEVEL SECURITY;
      CREATE POLICY users_read ON public.users FOR SELECT TO ${r} USING(true);
      CREATE POLICY users_register ON public.users FOR INSERT TO ${r}
        WITH CHECK(role='reader' AND level=1 AND email_verified=false AND count_following=0 AND count_follower=0);
      CREATE POLICY users_update ON public.users FOR UPDATE TO ${r}
        USING(user_id=${actor} OR pg_trigger_depth()>0)
        WITH CHECK(pg_trigger_depth()>0 OR (user_id=${actor}
          AND count_following=(SELECT u.count_following FROM public.users u WHERE u.user_id=users.user_id)
          AND count_follower=(SELECT u.count_follower FROM public.users u WHERE u.user_id=users.user_id)));
      CREATE POLICY profiles_read ON public.profiles FOR SELECT TO ${r} USING(true);
      CREATE POLICY profiles_insert ON public.profiles FOR INSERT TO ${r} WITH CHECK(user_id=${actor});
      CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO ${r} USING(user_id=${actor}) WITH CHECK(user_id=${actor});
      CREATE POLICY follows_read ON public.follows FOR SELECT TO ${r} USING(true);
      CREATE POLICY follows_insert ON public.follows FOR INSERT TO ${r} WITH CHECK(follower_id=${actor});
      CREATE POLICY follows_delete ON public.follows FOR DELETE TO ${r} USING(follower_id=${actor});
    `);
    if (includeReadTables) await admin.query(`
      GRANT SELECT(novel_id,author_id,title,slug,description,cover_url,status,count_chapter,published,updated_at,last_chapter_at) ON public.novels TO ${r};
      GRANT SELECT(review_id,user_id,novel_id,rating,content,created_at) ON public.reviews TO ${r};
      ALTER TABLE public.novels ENABLE ROW LEVEL SECURITY; ALTER TABLE public.novels FORCE ROW LEVEL SECURITY;
      ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY; ALTER TABLE public.reviews FORCE ROW LEVEL SECURITY;
      CREATE POLICY novels_backend_read ON public.novels FOR SELECT TO ${r} USING(true);
      CREATE POLICY reviews_backend_read ON public.reviews FOR SELECT TO ${r} USING(true);
    `);
    const runtimeUrl = new URL(adminUrl); runtimeUrl.username = role; runtimeUrl.password = password;
    runtime = new pg.Pool({ connectionString: runtimeUrl.toString(), host: "127.0.0.1", max: 3,
      connectionTimeoutMillis: 5000, statement_timeout: 5000,
      options: `-c timezone=UTC -c search_path=pg_catalog,public${publicTemp ? ",pg_temp" : ""}` });
    return { admin, runtime, role, database, close };
  } catch {
    await close(); throw new Error("Limited Local setup failed; credentials and SQL details hidden.");
  }
}
