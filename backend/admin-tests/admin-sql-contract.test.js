import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const accessPath = "database/proposals/be08-admin-access.sql";
const recoveryPath = "database/proposals/be08-admin-recovery.sql";

const EXPECTED_FUNCTIONS = [
  "novely_be08_analytics_overview",
  "novely_be08_users_list",
  "novely_be08_user_role",
  "novely_be08_novels_list",
  "novely_be08_novel_moderation",
  "novely_be08_reports",
];

test("BE08 Admin SQL files use strict LF line endings", () => {
  for (const path of [accessPath, recoveryPath]) {
    const raw = readFileSync(path, "utf8");
    assert.equal(raw.includes("\r"), false, `${path} must use LF line endings`);
  }
});

test("BE08 access proposal enforces admin role in all 6 SECURITY DEFINER functions with strict search_path", () => {
  const sql = readFileSync(accessPath, "utf8");
  for (const fn of EXPECTED_FUNCTIONS) {
    assert.match(sql, new RegExp(`CREATE FUNCTION public\\.${fn}\\(`));
    assert.match(sql, new RegExp(`ALTER FUNCTION public\\.${fn}.*OWNER TO __NOVELY_BE08_OWNER__`));
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}.*FROM PUBLIC`));
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}.*TO __NOVELY_BE08_ROLE__`));
  }
  const definerCount = (sql.match(/LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp/g) || []).length;
  assert.equal(definerCount, EXPECTED_FUNCTIONS.length);
  const forbiddenGuardCount = (sql.match(/IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN'/g) || []).length;
  assert.equal(forbiddenGuardCount, EXPECTED_FUNCTIONS.length);
  assert.match(sql, /SELF_DEMOTION_FORBIDDEN/);
  assert.equal(sql.includes("password_hash"), false, "Admin user list must never project password_hash");
});

test("BE08 recovery drops only the 6 net-new functions without destructive statements", () => {
  const sql = readFileSync(recoveryPath, "utf8");
  for (const fn of EXPECTED_FUNCTIONS) {
    assert.match(sql, new RegExp(`DROP FUNCTION IF EXISTS public\\.${fn}\\(`));
  }
  const statements = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(statements, /\bCOMMIT\s*;|DROP OWNED|\bCASCADE\b|ALTER TABLE|DROP TABLE/i);
});
