import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const state = { user: { id: 1, username: "alice" }, calls: [], revalidated: [] };
globalThis.__forumActions = state;
const data = (source) => "data:text/javascript," + encodeURIComponent(source);

const hook = registerHooks({
  resolve(specifier, context, next) {
    let url;
    if (specifier === "server-only") url = data("export {};");
    else if (specifier === "next/cache") url = data("export function revalidatePath(path){ globalThis.__forumActions.revalidated.push(path); }");
    else if (specifier === "@/server/auth/dal") url = data("export async function getCurrentUser(){ return globalThis.__forumActions.user; }");
    else if (specifier === "@/server/backend-auth-user") url = data("export async function authUserRequest(path, options){ return globalThis.__forumActions.request(path, options); }");
    else if (specifier.startsWith("@/")) {
      url = new URL("../src/" + specifier.slice(2) + (specifier.endsWith(".mjs") ? "" : ".js"), import.meta.url).href;
    }
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});

let actions;
try {
  actions = await import("../src/app/forum/actions.js");
} finally {
  hook.deregister();
}

state.request = async (path, options) => {
  state.calls.push({ path, ...options });
  return { id: "42", synthetic: true };
};

test.after(() => { delete globalThis.__forumActions; });

test("session comparator protects all account actions including guest post views", async () => {
  state.calls = [];
  state.revalidated = [];
  state.user = { id: 2, username: "bob" };
  assert.equal((await actions.accountForum(1, "likePost", "10")).code, "ACCOUNT_CHANGED");
  assert.equal((await actions.accountForum(null, "viewPost", "10")).code, "ACCOUNT_CHANGED");
  state.user = null;
  assert.equal((await actions.accountForum(1, "createPost", null, { category: "general", title: "A", content: "B" })).status, 401);
  assert.equal(state.calls.length, 0);
  assert.equal((await actions.accountForum(null, "viewPost", "10")).ok, true);
  state.user = { id: 1, username: "alice" };
});

test("all 15 Forum endpoints route with exact methods, bodies, query params and revalidation", async () => {
  state.calls = [];
  state.revalidated = [];

  await actions.readForum("categories");
  await actions.readForum("listPosts", null, { sort: "latest", category: "theory", q: "trăng", saved: true, page: 2 });
  await actions.readForum("getPost", "9007199254740993");
  await actions.readForum("listComments", "10", { page: 2, parentId: "9007199254740993" });

  await actions.accountForum(1, "createPost", null, { category: "general", novelId: 5, title: "Title", content: "Body", spoiler: true, userId: 99, role: "admin" });
  await actions.accountForum(1, "editPost", "42", { category: "theory", novelId: null, title: "Updated", content: "New", spoiler: false });
  await actions.accountForum(1, "deletePost", "42");
  await actions.accountForum(1, "createComment", "42", { content: "Hi", parentId: "9007199254740993", spoiler: true });
  await actions.accountForum(1, "deleteComment", "9007199254740993", { postId: "42" });
  await actions.accountForum(1, "likePost", "42", { reactionType: "love" });
  await actions.accountForum(1, "unlikePost", "42");
  await actions.accountForum(1, "savePost", "42");
  await actions.accountForum(1, "unsavePost", "42");
  await actions.accountForum(1, "viewPost", "42");
  await actions.accountForum(1, "reportPost", "42", { reason: "Spam" });

  assert.equal(state.calls.length, 15);
  assert.deepEqual(
    state.calls.map((c) => c.method),
    ["GET", "GET", "GET", "GET", "POST", "PATCH", "DELETE", "POST", "DELETE", "PUT", "DELETE", "PUT", "DELETE", "POST", "POST"],
  );
  assert.equal(state.calls[0].path, "/forum/categories");
  assert.equal(state.calls[1].path, "/forum/posts?sort=latest&category=theory&page=2&limit=20&q=tr%C4%83ng&saved=1");
  assert.equal(state.calls[3].path, "/forum/posts/10/comments?page=2&limit=20&parentId=9007199254740993");
  assert.deepEqual(state.calls[4].body, { category: "general", novelId: 5, title: "Title", content: "Body", spoiler: true });
  assert.equal(state.calls[4].body.userId, undefined);
  assert.equal(state.calls[4].body.role, undefined);
  assert.deepEqual(state.calls[9].body, { reactionType: "love" });
  assert.deepEqual(state.calls[14].body, { reason: "Spam" });

  // Revalidation syncs Forum and User Profile
  assert.ok(state.revalidated.includes("/forum"));
  assert.ok(state.revalidated.includes("/forum/42"));
  assert.ok(state.revalidated.includes("/users/1"));
  assert.ok(state.revalidated.includes("/users/alice"));
});

test("invalid IDs, Unicode limits and unexpected failures never leak internals", async () => {
  state.calls = [];
  for (const badId of ["0", "-1", 42, "../42", "9223372036854775808"]) {
    assert.equal((await actions.readForum("getPost", badId)).status, 400);
  }
  assert.equal((await actions.accountForum(1, "createPost", null, { category: "general", title: "🌿".repeat(151), content: "ok" })).status, 400);
  assert.equal((await actions.accountForum(1, "createComment", "10", { content: "🌿".repeat(2001) })).status, 400);
  assert.equal((await actions.accountForum(1, "reportPost", "10", { reason: "   " })).status, 400);
  assert.equal((await actions.readForum("deletePost", "10")).status, 400);
  assert.equal((await actions.accountForum(1, "unknown", "10")).status, 400);
  assert.equal(state.calls.length, 0);

  state.request = async () => { throw new Error("secret SQL detail"); };
  const result = await actions.accountForum(1, "likePost", "10");
  assert.equal(result.status, 503);
  assert.ok(!JSON.stringify(result).includes("secret"));
});
