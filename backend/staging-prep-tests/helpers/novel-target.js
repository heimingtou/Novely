// Explicit Staging utilities, no connection or environment mutation on import.
import assert from "node:assert/strict";
import pg from "pg";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseEnv } from "node:util";
import { parseDatabaseConfig } from "../../src/config/database.js";

export const stagingRef = "bcttdqldlvqtmepxhxwz";
export const stagingRole = "novely_auth_staging";
export const evidenceDirectory = "backend/.local/novel-staging";
export function loadStaging({ novel = false } = {}) {
  const source = parseEnv(readFileSync("C:/Novely_Backups/novely-staging-integration.env", "utf8"));
  const environment = parseEnv(readFileSync("C:/Novely_Backups/novely-staging-runtime.env", "utf8"));
  const next = parseEnv(readFileSync("C:/Novely_Backups/novely-next-staging.env", "utf8"));
  assert.ok(source.NEXT_PUBLIC_SUPABASE_URL === `https://${stagingRef}.supabase.co`, "Staging API target required");
  assert.ok(next.NEXT_PUBLIC_SUPABASE_URL === source.NEXT_PUBLIC_SUPABASE_URL && next.AUTH_SECRET === environment.AUTH_SECRET, "Staging session configuration mismatch");
  assert.ok(source.SUPABASE_SECRET_KEY && source.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && source.NOVELY_STAGING_DB_PASSWORD, "Staging credential variables missing");
  assert.ok(["supabase-auth-staging", "supabase-novel-staging"].includes(environment.DATABASE_PROFILE), "Approved Staging runtime mode required");
  const runtime = { ...environment, ...(novel ? { DATABASE_PROFILE: "supabase-novel-staging" } : {}) };
  const config = parseDatabaseConfig(runtime);
  assert.ok(config.expectedIdentity.projectRef === stagingRef && config.expectedIdentity.role === stagingRole, "Staging runtime identity mismatch");
  return { source, environment, runtime, config };
}
export async function openStagingAdmin(settings = loadStaging()) {
  const client = new pg.Client({ host: settings.config.pool.ssl.servername, port: 5432,
    database: "postgres", user: `postgres.${stagingRef}`, password: settings.source.NOVELY_STAGING_DB_PASSWORD,
    ssl: settings.config.pool.ssl, connectionTimeoutMillis: 15000,
    application_name: "novely-be04.6-audit", options: "-c timezone=UTC -c statement_timeout=60000" });
  client.on("error", () => {});
  try {
    await client.connect();
    assert.ok(client.connection.stream.encrypted && client.connection.stream.authorized, "Verified Staging TLS required");
    const { rows: [identity] } = await client.query(`SELECT current_database() AS database,current_user AS role,
      current_setting('server_version_num')::int AS version,current_setting('supabase.project_ref',true) AS ref`);
    assert.ok(identity.database === "postgres" && identity.role === "postgres" && Math.floor(identity.version / 10000) === 17
      && (!identity.ref || identity.ref === stagingRef), "Staging PG17 audit identity required");
    return client;
  } catch (error) { await client.end(); throw error; }
}
export function saveEvidence(name, value) {
  if (!/^[a-z0-9-]+\.json$/.test(name)) throw Error("Invalid receipt filename");
  mkdirSync(evidenceDirectory, { recursive: true });
  writeFileSync(`${evidenceDirectory}/${name}`, JSON.stringify(value, null, 2) + "\n");
}
export async function readStagingSnapshot(client) {
  const result = await client.query(readFileSync("database/checks/be03-5b-staging-audit.sql", "utf8"));
  const audit = result.find(r => r.rows?.[0]?.audit)?.rows[0].audit;
  assert.ok(audit);
  await client.query("BEGIN READ ONLY");
  try {
    const catalog = (await client.query(readFileSync("backend/scripts/sql/catalog-snapshot.sql", "utf8"))).rows[0].catalog;
    const columnRights = (await client.query(`SELECT table_name,column_name,privilege_type,is_grantable
      FROM information_schema.column_privileges WHERE grantee=$1 AND table_schema='public'
      ORDER BY table_name,column_name,privilege_type`, [stagingRole])).rows;
    const tableRights = (await client.query(`SELECT table_name,privilege_type,is_grantable
      FROM information_schema.table_privileges WHERE grantee=$1 AND table_schema='public'
      ORDER BY table_name,privilege_type`, [stagingRole])).rows;
    const roleSettings = (await client.query(`SELECT setconfig FROM pg_db_role_setting WHERE
      setrole=(SELECT oid FROM pg_roles WHERE rolname=$1) AND setdatabase=(SELECT oid FROM pg_database WHERE datname=current_database())`, [stagingRole])).rows;
    const columnAcls = (await client.query(`SELECT c.relname AS table,a.attname AS column,a.attacl::text AS acl
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`)).rows;
    return { projectRef: stagingRef, readOnly: true, clientTlsVerified: true, audit, catalog, columnRights, tableRights, roleSettings, columnAcls };
  } finally { await client.query("ROLLBACK"); }
}
