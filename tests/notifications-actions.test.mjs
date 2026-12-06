import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const state = { user: { id: 1 }, calls: [] };
globalThis.__notifActions = state;
const moduleURL = (source) => "data:text/javascript," + encodeURIComponent(source);
const hook = registerHooks({
  resolve(specifier, context, next) {
    let url;
    if (specifier === "server-only") url = moduleURL("export {};");
    else if (specifier === "@/server/auth/dal") {
      url = moduleURL("export async function getCurrentUser(){return globalThis.__notifActions.user;}");
    } else if (specifier === "@/server/backend-auth-user") {
      url = moduleURL("export async function authUserRequest(path,options={}){return globalThis.__notifActions.request(path,options);}");
    } else if (specifier.startsWith("@/")) {
      url = new URL("../src/" + specifier.slice(2) + ".js", import.meta.url).href;
    }
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});

let actions;
try {
  actions = await import("../src/app/notifications/actions.js");
} finally {
  hook.deregister();
}

state.request = async (path, options) => {
  state.calls.push({ path, options });
  return { ok: true };
};

test.after(() => delete globalThis.__notifActions);

test("notifications actions guard session and account mismatch before transport", async () => {
  state.calls = [];
  state.user = null;
  assert.equal((await actions.getNotifications(1)).status, 401);
  assert.equal(state.calls.length, 0);

  state.user = { id: 2 };
  assert.equal((await actions.markNotificationRead(1, "10")).code, "ACCOUNT_CHANGED");
  assert.equal(state.calls.length, 0);
  state.user = { id: 1 };
});

test("notifications actions route all 4 operations cleanly and validate IDs", async () => {
  state.calls = [];
  await actions.getNotifications(1, { unreadOnly: true, page: 2, limit: 15 });
  await actions.markNotificationRead(1, "42");
  await actions.markAllNotificationsRead(1);
  await actions.deleteNotification(1, "42");

  assert.deepEqual(
    state.calls.map((c) => [c.path, c.options.method ?? "GET"]),
    [
      ["/notifications?page=2&limit=15&unreadOnly=1", "GET"],
      ["/notifications/42/read", "PATCH"],
      ["/notifications/read-all", "POST"],
      ["/notifications/42", "DELETE"],
    ],
  );

  state.calls = [];
  const bad = await actions.deleteNotification(1, "../99");
  assert.equal(bad.status, 400);
  assert.equal(state.calls.length, 0);
});
