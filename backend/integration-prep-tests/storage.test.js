import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createSupabaseAvatarStorage } from "../src/modules/users/supabase-avatar-storage.js";
import { prepareAvatar } from "../src/modules/users/avatar.js";
import { loadConfig } from "../src/config/env.js";
import { createApp } from "../src/app.js";

const projectRef = "abcdefghijklmnopqrst";
const settings = { projectRef, url: `https://${projectRef}.supabase.co`, secretKey: "sb_secret_" + "synthetic".repeat(5) };
const object = () => prepareAvatar(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "fake.jpg"), 7);

test("BE03.5a native Storage adapter — intercepted HTTP only", async (t) => {
  const calls = [];
  const fetchImpl = async (url, options) => { calls.push({ url, options }); return new Response("{}", { status: 200 }); };
  const adapter = createSupabaseAvatarStorage(settings, { fetchImpl });
  await t.test("upload builds canonical URL, uses apikey/no Bearer, POST and upsert false", async () => {
    const image = await object(), result = await adapter.upload(image);
    const { url, options } = calls.at(-1);
    assert.equal(url, `${settings.url}/storage/v1/object/avatars/${image.key}`);
    assert.equal(result, `${settings.url}/storage/v1/object/public/avatars/${image.key}`);
    assert.equal(options.method, "POST"); assert.equal(options.headers.apikey, settings.secretKey);
    assert.equal(options.headers.Authorization, undefined); assert.equal(options.headers["x-upsert"], "false");
    assert.equal(options.headers["Content-Type"], "image/png"); assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal); assert.equal(adapter.deleteOldAfterCommit, false);
  });
  await t.test("cleanup DELETE is scoped to the exact actor/UUID key", async () => {
    const image = await object(), publicUrl = await adapter.upload(image);
    await adapter.removeOwned(publicUrl, 7);
    const { url, options } = calls.at(-1);
    assert.equal(url, `${settings.url}/storage/v1/object/avatars`); assert.equal(options.method, "DELETE");
    assert.deepEqual(JSON.parse(options.body), { prefixes: [image.key] });
    const before = calls.length;
    for (const candidate of [publicUrl + "?x=y", publicUrl + "#fragment", publicUrl.replace("avatars/", "covers/"),
      publicUrl.replace("7/", "8/"), publicUrl.replace("https://", "http://"),
      publicUrl.replace(projectRef, "attacker"), publicUrl.replace("7/", "7%2F"),
      `${settings.url}/storage/v1/object/public/avatars/7/../${randomUUID()}.png`, "https://example.invalid/seed.png"]) {
      await adapter.removeOwned(candidate, 7);
    }
    await adapter.removeOwned(publicUrl, 0); await adapter.removeOwned(publicUrl, 8);
    assert.equal(calls.length, before);
  });
  await t.test("bad descriptors cannot escape bucket/key/size/magic bounds", async () => {
    const image = await object(), before = calls.length;
    for (const change of [{ bucket: "covers" }, { key: "7/../../escape.png" }, { key: `2147483648/${randomUUID()}.png` },
      { key: `7/${randomUUID()}.jpg` }, { key: `0/${randomUUID()}.png` }, { bytes: new Uint8Array(2 * 1024 * 1024 + 1) },
      { bytes: new Uint8Array([1, 2, 3]) }, { contentType: "text/plain" }]) {
      await assert.rejects(adapter.upload({ ...image, ...change }), (e) => e.code === "BAD_FILE");
    }
    assert.equal(calls.length, before);
  });
  await t.test("missing configuration fails closed; malformed/production origins cannot start adapter", async () => {
    await assert.rejects(createSupabaseAvatarStorage().upload(await object()), (e) => e.code === "STORAGE_UNAVAILABLE");
    for (const changed of [{ url: settings.url + "/" }, { url: settings.url + ".attacker.invalid" },
      { url: "http://localhost:1234" }, { secretKey: "sb_publishable_untrusted" },
      { projectRef: "sctbtzvlzrhrhqveceln", url: "https://sctbtzvlzrhrhqveceln.supabase.co" }]) {
      assert.throws(() => createSupabaseAvatarStorage({ ...settings, ...changed }));
    }
    const config = loadConfig({ SUPABASE_STORAGE_PROJECT_REF: projectRef, SUPABASE_STORAGE_URL: settings.url,
      SUPABASE_STORAGE_SECRET_KEY: settings.secretKey });
    assert.equal(config.avatarStorage.projectRef, projectRef);
    assert.equal(config.avatarStorage.deleteOldAfterCommit, false);
    const saved = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    try { process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; assert.throws(() => createSupabaseAvatarStorage(settings)); }
    finally {
      if (saved === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      else process.env.NODE_TLS_REJECT_UNAUTHORIZED = saved;
    }
    // Construction creates the actual adapter lazily without making an HTTP call.
    assert.ok(createApp({ config }));
  });
  await t.test("HTTP errors, redirect/network/timeout errors are sanitized and never retried", async () => {
    for (const kind of ["http", "redirect", "network", "timeout"]) {
      let attempts = 0;
      const failing = createSupabaseAvatarStorage(settings, { timeoutMs: 20, fetchImpl: async (_url, options) => {
        attempts++;
        if (kind === "http") return new Response(settings.secretKey, { status: 403 });
        if (kind === "timeout") {
          await new Promise((resolve) => setTimeout(resolve, 30));
          options.signal.throwIfAborted();
        }
        throw new Error(settings.secretKey);
      } });
      await assert.rejects(failing.upload(await object()), (e) => e.code === "UPLOAD_FAILED" && !e.message.includes(settings.secretKey));
      assert.equal(attempts, 1);
      await assert.rejects(failing.removeOwned(`${settings.url}/storage/v1/object/public/avatars/7/${randomUUID()}.png`, 7),
        (e) => e.code === "STORAGE_CLEANUP_FAILED" && !e.message.includes(settings.secretKey));
      assert.equal(attempts, 2);
    }
  });
});
