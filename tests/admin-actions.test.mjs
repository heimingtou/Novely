import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const state = { user: { id: 2, role: "admin" }, calls: [], revalidated: [] };
globalThis.__adminActions = state;
const moduleURL = (source) => "data:text/javascript," + encodeURIComponent(source);
const hook = registerHooks({
  resolve(specifier, context, next) {
    let url;
    if (specifier === "server-only") url = moduleURL("export {};");
    else if (specifier === "next/cache") {
      url = moduleURL("export function revalidatePath(path){ globalThis.__adminActions.revalidated.push(path); }");
    } else if (specifier === "@/server/auth/dal") {
      url = moduleURL("export async function getCurrentUser(){return globalThis.__adminActions.user;}");
    } else if (specifier === "@/server/backend-auth-user") {
      url = moduleURL("export async function authUserRequest(path,options={}){return globalThis.__adminActions.request(path,options);}");
    } else if (specifier.startsWith("@/")) {
      url = new URL("../src/" + specifier.slice(2) + ".js", import.meta.url).href;
    }
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});

let actions;
try {
  actions = await import("../src/app/admin/actions.js");
} finally {
  hook.deregister();
}

state.request = async (path, options) => {
  state.calls.push({ path, options });
  return { ok: true };
};

test.after(() => delete globalThis.__adminActions);

test("adminAction blocks guests, non-admin roles, and account mismatches before transport", async () => {
  state.calls = [];
  state.user = null;
  assert.equal((await actions.adminAction(2, "overview")).status, 401);

  state.user = { id: 2, role: "reader" };
  assert.equal((await actions.adminAction(2, "overview")).status, 403);

  state.user = { id: 3, role: "admin" };
  assert.equal((await actions.adminAction(2, "overview")).code, "ACCOUNT_CHANGED");
  assert.equal(state.calls.length, 0);

  state.user = { id: 2, role: "admin" };
});

test("adminAction routes all 8 admin operations and revalidates /admin + /forum on mutations", async () => {
  state.calls = [];
  state.revalidated = [];

  await actions.adminAction(2, "overview", null, { days: 14 });
  await actions.adminAction(2, "systemStatus");
  await actions.adminAction(2, "listUsers", null, { role: "reader", q: "alice" });
  await actions.adminAction(2, "updateUserRole", 1, { role: "author" });
  await actions.adminAction(2, "listNovels", null, { published: "true" });
  await actions.adminAction(2, "moderateNovel", 5, { action: "unpublish" });
  await actions.adminAction(2, "listReports", null, { status: "pending" });
  await actions.adminAction(2, "resolveReport", "9", { status: "resolved", hidePost: true });

  assert.deepEqual(
    state.calls.map((c) => [c.path, c.options.method ?? "GET"]),
    [
      ["/admin/analytics/overview?days=14", "GET"],
      ["/admin/system/status", "GET"],
      ["/admin/users?page=1&limit=20&role=reader&q=alice", "GET"],
      ["/admin/users/1/role", "PATCH"],
      ["/admin/novels?page=1&limit=20&published=true", "GET"],
      ["/admin/novels/5/moderation", "PATCH"],
      ["/admin/reports?page=1&limit=20&status=pending", "GET"],
      ["/admin/reports/9", "PATCH"],
    ],
  );
  assert.ok(state.revalidated.includes("/admin"));
  assert.ok(state.revalidated.includes("/forum"));
});
