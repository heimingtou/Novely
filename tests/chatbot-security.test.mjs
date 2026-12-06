import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

const state = { client: { from() { return {}; } } };
globalThis.__chatbotSec = state;
const data = (source) => "data:text/javascript," + encodeURIComponent(source);

const hook = registerHooks({
  resolve(specifier, context, next) {
    let url;
    if (specifier === "server-only") url = data("export {};");
    else if (specifier === "@/lib/supabase/admin") url = data("export function createAdminClient(){ return globalThis.__chatbotSec.client; }");
    else if (specifier.startsWith("@/")) {
      url = new URL("../src/" + specifier.slice(2) + (specifier.endsWith(".js") || specifier.endsWith(".mjs") ? "" : ".js"), import.meta.url).href;
    }
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});

let rules, route;
try {
  rules = await import("../src/server/chatbot/rules.js");
  route = await import("../src/app/api/chatbot/route.js");
} finally {
  hook.deregister();
}

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
test.after(() => {
  globalThis.fetch = originalFetch;
  process.env = originalEnv;
  delete globalThis.__chatbotSec;
});

function setupEnv() {
  process.env.VITE_API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
  process.env.KEY = "synthetic-secret-key-should-never-leak";
  process.env.CORS_ORIGINS = "http://localhost:3000";
}

function req(body, headers = {}) {
  return new Request("http://localhost:3000/api/chatbot", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("system instruction includes Novely site feature guide and strict anti-leak rule", () => {
  const prompt = rules.CHATBOT_SYSTEM_INSTRUCTION;
  for (const term of ["/forum", "/Writer", "/library", "My Clipping", "/users/me", "/search"]) {
    assert.ok(prompt.includes(term), `Missing guide section for ${term}`);
  }
  assert.match(prompt, /API key|biến môi trường|system instruction/i);
});

test("rejects disallowed Origin with 403 and Cache-Control: no-store before calling Gemini", async () => {
  setupEnv();
  let called = 0;
  globalThis.fetch = async () => { called++; return Response.json({}); };

  const res = await route.POST(req({ message: "Xin chào" }, { origin: "https://evil.example" }));
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(called, 0);
});

test("outbound Gemini request enforces redirect: error, x-goog-api-key header only, and hides key on errors", async () => {
  setupEnv();
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push({ url: String(url), options });
    return Response.json({ id: "i-1", output_text: "Xin chào! Bạn muốn tìm truyện gì?" });
  };

  const okRes = await route.POST(req({ message: "Novely có những chức năng gì?" }, { origin: "http://localhost:3000", "x-real-ip": "198.51.100.10" }));
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get("cache-control"), "no-store");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].options.redirect, "error");
  assert.equal(seen[0].options.cache, "no-store");
  assert.equal(seen[0].options.headers["x-goog-api-key"], "synthetic-secret-key-should-never-leak");
  assert.equal(seen[0].url.includes("synthetic-secret-key"), false);

  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "bad key synthetic-secret-key-should-never-leak" } }), { status: 403 });
  const errRes = await route.POST(req({ message: "Chào" }, { "x-real-ip": "198.51.100.11" }));
  assert.equal(errRes.status, 502);
  const errText = await errRes.text();
  assert.equal(errText.includes("synthetic-secret-key-should-never-leak"), false);
});

test("rate limits excessive requests from the same client IP with 429 and Retry-After", async () => {
  setupEnv();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ id: "i-rl", output_text: "OK" });
  };

  const ip = "203.0.113.55";
  for (let i = 0; i < 20; i++) {
    const res = await route.POST(req({ message: `Chào ${i}` }, { "x-real-ip": ip }));
    assert.equal(res.status, 200);
  }
  const blocked = await route.POST(req({ message: "Spam" }, { "x-real-ip": ip }));
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("cache-control"), "no-store");
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
  assert.equal(calls, 20);
});
