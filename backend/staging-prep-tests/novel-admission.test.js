import assert from "node:assert/strict";
import test from "node:test";
import { rootCertificates } from "node:tls";
import { resolve } from "node:path";
import { parseDatabaseConfig } from "../src/config/database.js";
import { verifyNovelStaging } from "../src/database/verify-novel-staging.js";

const environment = { DATABASE_PROFILE: "supabase-novel-staging",
  DATABASE_URL: "postgresql://novely_auth_staging.bcttdqldlvqtmepxhxwz:synthetic@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?schema=public",
  SUPABASE_PROJECT_REF: "bcttdqldlvqtmepxhxwz", SUPABASE_DB_ROLE: "novely_auth_staging",
  SUPABASE_DB_HOST: "aws-1-ap-northeast-1.pooler.supabase.com", DATABASE_CA_FILE: resolve("synthetic-ca.pem") };
const parse = (changes = {}) => parseDatabaseConfig({ ...environment, ...changes }, { readCa: () => rootCertificates[0] });
test("Novel Staging mode pins project/role/TLS; Auth and Production retain separate admission", () => {
  const config = parse();
  assert.equal(config.pool.ssl.rejectUnauthorized, true); assert.equal(config.pool.min, 5);
  assert.match(config.pool.options, /read_only=off/); assert.match(config.pool.options, /search_path=pg_catalog,public,pg_temp/);
  assert.equal(parse({ DATABASE_PROFILE: "supabase-auth-staging" }).profile, "supabase-auth-staging");
  assert.match(parse({ DATABASE_PROFILE: "supabase" }).pool.options, /read_only=on/);
  assert.equal(parse({ DATABASE_PROFILE: "supabase" }).pool.min, undefined);
  for (const override of [{ SUPABASE_PROJECT_REF: "sctbtzvlzrhrhqveceln" }, { SUPABASE_DB_ROLE: "postgres" },
    { SUPABASE_DB_HOST: "aws-0-ap-southeast-2.pooler.supabase.com" }, { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    { DATABASE_URL: environment.DATABASE_URL.replace(":5432", ":6543") }]) assert.throws(() => parse(override));
});
test("Novel admission rejects TLS/target before making catalog queries", async () => {
  for (const stream of [{ encrypted: true, authorized: false }, { encrypted: false, authorized: true }]) {
    await assert.rejects(verifyNovelStaging({ connection: { stream }, query() { throw Error("Must not query"); } }, parse()), /identity/);
  }
  await assert.rejects(verifyNovelStaging({ connection: { stream: { encrypted: true, authorized: true } }, query() { throw Error("Must not query"); } },
    { expectedIdentity: { projectRef: "sctbtzvlzrhrhqveceln", role: "novely_auth_staging" } }), /identity/);
});
test("Novel admission rejects unsafe role/session identities without reading further catalogs", async () => {
  const identity = { db: "postgres", role: "novely_auth_staging", version: 170012, path: "pg_catalog,public,pg_temp", ro: "off", timezone: "UTC", timeout: "15s",
    rolcanlogin: true, rolconnlimit: 5, temp: true, public_temp: true, public_connect: true,
    rolsuper: false, rolbypassrls: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolinherit: false, membership: false, ownership: false };
  for (const change of [{ version: 180003 }, { path: "pg_temp,public" }, { membership: true }, { ownership: true }, { rolsuper: true }, { rolbypassrls: true }, { rolinherit: true }]) {
    let queries = 0;
    await assert.rejects(verifyNovelStaging({ connection: { stream: { encrypted: true, authorized: true } },
      async query() { queries++; return { rows: [{ ...identity, ...change }] }; } }, parse()), /identity/);
    assert.equal(queries, 1);
  }
});
