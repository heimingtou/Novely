// Explicit BE05.5 Staging activation. No connection on import into other modules.
import assert from "node:assert/strict";
import pg from "pg";
import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from "node:fs";
import { parseEnv } from "node:util";
import { createHash } from "node:crypto";
import { loadStaging, openStagingAdmin, readStagingSnapshot, stagingRef, stagingRole } from "./helpers/novel-target.js";
import { verifyNovelStaging } from "../src/database/verify-novel-staging.js";
import { verifyLibraryStaging, stagingPlan } from "../src/database/verify-library-staging.js";
import { parseDatabaseConfig } from "../src/config/database.js";

const phase = process.argv[2];
assert.equal(process.env.NOVELY_LIBRARY_STAGING_APPROVED, stagingRef, "Explicit Staging approval required");
assert.ok(["preflight", "apply", "recover", "enable"].includes(phase), "Unknown activation phase");
const settings = loadStaging();
assert.equal(settings.environment.DATABASE_PROFILE, "supabase-novel-staging", "Pre-cutover Novel env required");
const libraryConfig = parseDatabaseConfig({ ...settings.runtime, DATABASE_PROFILE: "supabase-library-staging" });
const directory = "backend/.local/library-staging";
mkdirSync(directory, { recursive: true });
const save = (name, value) => writeFileSync(`${directory}/${name}.json`, JSON.stringify(value, null, 2) + "\n");
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
let stage = "connect", admin, deltaCommitted = false;
// Admin has no SET ROLE membership on Supabase. This is a grantee-targeted
// metadata audit, NOT evidence of runtime LOGIN. The real verifier is run on an
// independent runtime connection after commit; no verifier or grant is relaxed.
async function auditGrantee(verifier, config) {
  const actual = (await admin.query("SELECT current_user AS role")).rows[0].role;
  assert.equal(actual, "postgres");
  await verifier({ connection: admin.connection,
    query(sql, args) { return admin.query(sql.replace(/\bcurrent_user\b/g, "'novely_auth_staging'"), args); } }, config);
}
async function recover() {
  stage = "controlled-recovery";
  const before = JSON.parse(readFileSync(`${directory}/before.json`, "utf8"));
  await admin.query("BEGIN");
  try {
    await admin.query("SET LOCAL search_path=pg_catalog,public,pg_temp; SET LOCAL statement_timeout='15s'");
    await admin.query(readFileSync("database/proposals/be05-library-recovery.sql", "utf8").replaceAll("__NOVELY_BE05_ROLE__", '"novely_auth_staging"'));
    await auditGrantee(verifyNovelStaging, settings.config);
    await admin.query("COMMIT");
  } catch (error) { await admin.query("ROLLBACK"); throw error; }
  await login(verifyNovelStaging, settings.config);
  const restored = await snapshot();
  for (const key of ["columnRights", "tableRights", "columnAcls", "roleSettings", "policies", "functions", "data"]) assert.deepEqual(restored[key], before[key], "Recovery mismatch: " + key);
  for (const key of Object.keys(before.catalog).filter(k=>k!=="sequences")) assert.deepEqual(restored.catalog[key],before.catalog[key],"Recovery catalog mismatch: "+key);
  const sequenceDDL=rows=>rows.map(({last_value:_value,...ddl})=>ddl);
  assert.deepEqual(sequenceDDL(restored.catalog.sequences),sequenceDDL(before.catalog.sequences));
  save("recovery", { passed: true, exactBe04Restored: true, independentRuntimeLogin: true, dataPreserved: true });
}
async function enable() {
  stage = "enablement-gates";
  for (const name of ["live", "regression"]) {
    const result = JSON.parse(readFileSync(`${directory}/${name}.json`, "utf8"));
    assert.equal(result.passed, true, name + " did not pass"); assert.equal(result.cleanup, true, name + " cleanup did not pass");
  }
  await login(verifyLibraryStaging, libraryConfig);
  const state = await snapshot(), before = JSON.parse(readFileSync(`${directory}/before.json`, "utf8"));
  assert.deepEqual(state.data, before.data);
  for (const key of ["tables", "columns", "constraints", "indexes", "triggers"]) assert.deepEqual(state.catalog[key], before.catalog[key]);
  assert.deepEqual(state.audit.defaultAcls, before.audit.defaultAcls);
  assert.equal(state.policies.length, 44); assert.equal(state.columnRights.length, 156); assert.equal(state.functions.length, 12);
  save("final-state", state);
  const path = "C:/Novely_Backups/novely-staging-runtime.env", temporary = path + ".be05-cutover.tmp";
  const original = readFileSync(path, "utf8"), previous = parseEnv(original);
  assert.equal(previous.DATABASE_PROFILE, "supabase-novel-staging");
  assert.equal((original.match(/^DATABASE_PROFILE\s*=/gm) ?? []).length, 1);
  const updated = original.replace(/^DATABASE_PROFILE\s*=[^\r\n]*/m, "DATABASE_PROFILE=supabase-library-staging");
  const next = parseEnv(updated); assert.equal(next.DATABASE_PROFILE, "supabase-library-staging");
  for (const key of Object.keys(previous).filter(k => k !== "DATABASE_PROFILE")) assert.equal(next[key], previous[key], "Environment value must be preserved");
  parseDatabaseConfig(next);
  stage = "environment-cutover";
  let temporaryCreated = false;
  try {
    writeFileSync(temporary, updated, { flag: "wx", mode: 0o600 }); temporaryCreated = true;
    renameSync(temporary, path); temporaryCreated = false;
    assert.deepEqual(parseEnv(readFileSync(path, "utf8")), next);
  } catch (error) {
    if (temporaryCreated) unlinkSync(temporary);
    if (parseEnv(readFileSync(path, "utf8")).DATABASE_PROFILE === "supabase-library-staging") writeFileSync(path, original);
    throw error;
  }
  save("environment", { updated: true, profile: next.DATABASE_PROFILE, authSecretPreserved: true, credentialAndStorageValuesPreserved: true, administratorCredentialAdded: false });
  save("enablement", { enabled: true, healthPending: true, nextMustRemainStopped: true });
  console.log("PASS Library env cutover; all other values preserved; start Express and check readiness");
}
export async function fingerprint(client) {
  const data = {};
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    for (const table of stagingPlan.transitionTables) {
      assert.match(table, /^[a-z_]+$/);
      data[table] = (await client.query(`SELECT count(*)::int AS count,md5(COALESCE(string_agg(h,'' ORDER BY h),'')) AS hash
        FROM (SELECT md5(row_to_json(t)::text) AS h FROM public."${table}" t) rows`)).rows[0];
    }
  } finally { await client.query("ROLLBACK"); }
  return data;
}
async function login(verifier, config) {
  const client = new pg.Client({ ...config.pool, connectionTimeoutMillis: 20000 });
  try { await client.connect(); await verifier(client, config); } finally { await client.end(); }
}
async function snapshot() {
  const state = await readStagingSnapshot(admin);
  const policies = (await admin.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname")).rows;
  const functions = (await admin.query("SELECT proname AS name,pg_get_function_identity_arguments(oid) AS args,pg_get_userbyid(proowner) AS owner,prosecdef AS definer,proconfig AS settings,encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex') AS hash FROM pg_proc WHERE pronamespace='public'::regnamespace AND prokind='f' ORDER BY proname")).rows;
  return { ...state, policies, functions, data: await fingerprint(admin) };
}
try {
  admin = await openStagingAdmin(settings);
  if (phase === "recover") {
    await admin.query("BEGIN; SET LOCAL search_path=pg_catalog,public,pg_temp; SET LOCAL statement_timeout='15s'");
    try { await auditGrantee(verifyLibraryStaging,libraryConfig); } finally { await admin.query("ROLLBACK"); }
    await recover();
    console.log("PASS controlled recovery: exact BE04 restored, sequence values not reset");
  } else if (phase === "enable") {
    await enable();
  } else {
  stage = "baseline-login";
  await login(verifyNovelStaging, settings.config);
  for (const [path, expected] of Object.entries(stagingPlan.sqlSha256)) assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), expected, "SQL hash mismatch");
  stage = "baseline-snapshot";
  const before = await snapshot();
  assert.equal(before.catalog.tables.length, 21); assert.equal(before.policies.length, 41);
  assert.equal(before.columnRights.length, 134); assert.equal(before.tableRights.filter(r => r.privilege_type === "DELETE").length, 13);
  assert.equal(before.functions.length, 10);
  if (phase === "preflight") {
    save("before", before); save("preflight", { passed: true, projectRef: stagingRef, tlsVerified: true, baselineAdmission: true,
      counts: { tables: 21, policies: 41, columnPrivileges: 134, functions: 10, deleteGrants: 13 }, dataFingerprint: hash(before.data), recoverySha256: stagingPlan.sqlSha256["database/proposals/be05-library-recovery.sql"] });
    console.log("PASS BE04 Staging baseline, verified TLS/runtime LOGIN and SQL fingerprints");
  } else {
    const recorded = JSON.parse(readFileSync(`${directory}/before.json`, "utf8"));
    for (const key of ["catalog", "columnRights", "tableRights", "columnAcls", "roleSettings", "policies", "functions", "data"]) assert.deepEqual(before[key], recorded[key], "Baseline drift: " + key);
    const stopped = JSON.parse(readFileSync(`${directory}/stopped-servers.json`, "utf8").replace(/^\uFEFF/, ""));
    assert.equal(stopped.confirmed, true, "Drained server receipt required");
    stage = "candidate-transaction";
    await admin.query("BEGIN");
    try {
      await admin.query("SET LOCAL search_path=pg_catalog,public,pg_temp; SET LOCAL statement_timeout='15s'; SET LOCAL lock_timeout='5s'");
      await admin.query(readFileSync("database/proposals/be05-library-access.sql", "utf8")
        .replaceAll("__NOVELY_BE05_ROLE__", '"' + stagingRole + '"').replaceAll("__NOVELY_BE05_OWNER__", '"postgres"'));
      stage = "candidate-fingerprints";
      const functions = (await admin.query(`SELECT proname AS name,encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex') AS hash
        FROM pg_proc WHERE proname LIKE 'novely_be05_%' ORDER BY proname`)).rows;
      save("pg17-function-comparison", functions.map(f => ({ ...f, expected: stagingPlan.aggregateFunctions.find(e => e.name === f.name)?.definitionSha256 })));
      assert.equal(functions.length, 2);
      for (const f of functions) assert.equal(f.hash, stagingPlan.aggregateFunctions.find(e => e.name === f.name).definitionSha256, "PG17 canonical function mismatch: " + f.name);
      await auditGrantee(verifyLibraryStaging, libraryConfig);
      stage = "candidate-commit";
      await admin.query("COMMIT");
      deltaCommitted = true;
      save("delta", { committed: true, projectRef: stagingRef, candidateAdmission: true });
    } catch (error) {
      await admin.query("ROLLBACK"); save("delta", { committed: false, rolledBack: true, phase: stage }); throw error;
    }
    stage = "independent-runtime-login";
    await login(verifyLibraryStaging, libraryConfig);
    const expanded = await snapshot();
    assert.deepEqual(expanded.data, before.data);
    for (const key of ["tables", "columns", "constraints", "indexes", "triggers"]) assert.deepEqual(expanded.catalog[key], before.catalog[key]);
    assert.equal(expanded.columnRights.length, 156); assert.equal(expanded.policies.length, 44); assert.equal(expanded.functions.length, 12);
    save("expanded", expanded);
    save("apply", { passed: true, committed: true, independentRuntimeAdmission: true, enabled: false });
    console.log("PASS candidate transaction and independent PG17 runtime admission; not enabled");
  }
  }
} catch (error) {
  save("failure", { phase: stage, name: error.name, code: error.code ?? null, reason: error.message?.slice(0, 1200) });
  console.error("FAIL BE05.5 gate: " + stage + "; inspect ignored receipt"); process.exitCode = 1;
  if ((phase === "apply" && deltaCommitted) || phase === "enable") {
    try { await recover(); console.log("PASS controlled recovery: exact BE04 restored"); }
    catch { save("recovery", { passed: false, keepServersStopped: true }); console.error("FAIL controlled recovery; servers must stay stopped"); }
  }
} finally { await admin?.end(); }
