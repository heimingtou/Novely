import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migrationPath = "database/migrations/20261206_02_be06_notifications.sql";
const accessPath = "database/proposals/be06-notifications-access.sql";
const recoveryPath = "database/proposals/be06-notifications-recovery.sql";

const EXPECTED_FUNCTIONS = [
  "novely_be06_notifications_list",
  "novely_be06_notifications_read",
  "novely_be06_notifications_create",
];

test("BE06.7 Notifications SQL files use strict LF line endings", () => {
  for (const path of [migrationPath, accessPath, recoveryPath]) {
    const raw = readFileSync(path, "utf8");
    assert.equal(raw.includes("\r"), false, `${path} must use LF line endings`);
  }
});

test("BE06.7 migration creates notifications table with RLS and revokes direct table access", () => {
  const sql = readFileSync(migrationPath, "utf8");
  assert.doesNotMatch(sql, /^\s*(?:BEGIN|COMMIT);/m);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.notifications/);
  assert.match(sql, /ALTER TABLE public\.notifications ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /REVOKE ALL ON public\.notifications FROM PUBLIC, anon, authenticated;/);
});

test("BE06.7 access proposal defines all 3 SECURITY DEFINER functions with strict search_path and ACL hardening", () => {
  const sql = readFileSync(accessPath, "utf8");
  for (const fn of EXPECTED_FUNCTIONS) {
    assert.match(sql, new RegExp(`CREATE FUNCTION public\\.${fn}\\(`));
    assert.ok(sql.includes(`OWNER TO __NOVELY_BE06_OWNER__`));
    assert.ok(sql.includes(`TO __NOVELY_BE06_ROLE__`));
  }
  const definerCount = (sql.match(/LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp/g) || []).length;
  assert.equal(definerCount, EXPECTED_FUNCTIONS.length);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.novely_be06_notifications_list/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.novely_be06_notifications_read/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.novely_be06_notifications_create/);
});

test("BE06.7 recovery drops only the 3 net-new functions without destructive statements", () => {
  const sql = readFileSync(recoveryPath, "utf8");
  for (const fn of EXPECTED_FUNCTIONS) {
    assert.match(sql, new RegExp(`DROP FUNCTION IF EXISTS public\\.${fn}\\(`));
  }
  const statements = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(statements, /\bCOMMIT\s*;|DROP OWNED|\bCASCADE\b|ALTER TABLE|DROP TABLE/i);
});
