import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migrationPath = "database/migrations/20261206_01_expand_forum.sql";
const accessPath = "database/proposals/be07-forum-access.sql";
const recoveryPath = "database/proposals/be07-forum-recovery.sql";

const EXPECTED_FUNCTIONS = [
  "novely_be07_categories",
  "novely_be07_posts",
  "novely_be07_comments",
  "novely_be07_reaction",
  "novely_be07_save",
  "novely_be07_view",
  "novely_be07_report",
  "novely_be07_user_posts",
];

test("BE07 SQL files use strict LF line endings", () => {
  for (const path of [migrationPath, accessPath, recoveryPath]) {
    const raw = readFileSync(path, "utf8");
    assert.equal(raw.includes("\r"), false, `${path} must use LF line endings`);
  }
});

test("BE07 migration expands forum tables, seeds 8 categories, and enables RLS on forum_saved_post", () => {
  const sql = readFileSync(migrationPath, "utf8");
  assert.doesNotMatch(sql, /^\s*(?:BEGIN|COMMIT);/m);
  for (const column of ["slug", "label", "icon", "sort_order", "novel_id", "spoiler", "view_count", "edited_at", "deleted_at"]) {
    assert.ok(sql.includes(column), `Missing column ${column} in migration`);
  }
  for (const slug of ["novel-discussion", "theory", "writer-corner", "find-a-novel", "promote-your-novel", "creative-corner", "general", "help"]) {
    assert.ok(sql.includes(`'${slug}'`), `Missing seeded category ${slug}`);
  }
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.forum_saved_post/);
  assert.match(sql, /ALTER TABLE public\.forum_saved_post ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /REVOKE ALL PRIVILEGES ON TABLE public\.forum_saved_post FROM/);
});

test("BE07 access proposal defines all 8 SECURITY DEFINER functions with strict search_path and ACL hardening", () => {
  const sql = readFileSync(accessPath, "utf8");
  for (const fn of EXPECTED_FUNCTIONS) {
    assert.match(sql, new RegExp(`CREATE FUNCTION public\\.${fn}\\(`));
    assert.ok(sql.includes(`'${fn}'`), `Missing ${fn} in ACL hardening loop`);
  }
  const definerCount = (sql.match(/LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp/g) || []).length;
  assert.equal(definerCount, EXPECTED_FUNCTIONS.length);
  assert.match(sql, /ALTER FUNCTION %s OWNER TO __NOVELY_BE07_OWNER__/);
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM %s/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION %s TO __NOVELY_BE07_ROLE__/);
});

test("BE07 recovery drops only the 8 net-new functions without destructive statements", () => {
  const sql = readFileSync(recoveryPath, "utf8");
  for (const fn of EXPECTED_FUNCTIONS) {
    assert.match(sql, new RegExp(`DROP FUNCTION IF EXISTS public\\.${fn}\\(`));
  }
  const statements = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(statements, /\bCOMMIT\s*;|DROP OWNED|\bCASCADE\b|ALTER TABLE|DROP TABLE/i);
});
