import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  authErrorRedirectUrl,
  createGoogleAuthRequest,
  mapGoogleErrorCode,
  parseGoogleStateCookie,
  resolveGoogleOrigin,
  safeNext,
  verifyGoogleState,
} from "../src/server/auth/google.js";

test("createGoogleAuthRequest generates valid PKCE S256 parameters and safe next path", () => {
  const req = createGoogleAuthRequest({
    clientId: "cid.apps.googleusercontent.com",
    origin: "https://novely-two.vercel.app",
    next: "/library",
  });
  const parsed = new URL(req.url);
  assert.equal(parsed.origin, "https://accounts.google.com");
  assert.equal(parsed.searchParams.get("client_id"), "cid.apps.googleusercontent.com");
  assert.equal(parsed.searchParams.get("redirect_uri"), "https://novely-two.vercel.app/api/auth/google/callback");
  assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
  const expectedChallenge = createHash("sha256").update(req.verifier).digest("base64url");
  assert.equal(parsed.searchParams.get("code_challenge"), expectedChallenge);

  const cookie = parseGoogleStateCookie(req.cookieValue);
  assert.deepEqual(cookie, { state: req.state, verifier: req.verifier, next: "/library" });
  assert.equal(verifyGoogleState(cookie.state, req.state), true);
  assert.equal(verifyGoogleState(cookie.state, "tampered"), false);
});

test("safeNext blocks open redirects and /auth loops", () => {
  assert.equal(safeNext("/Writer"), "/Writer");
  assert.equal(safeNext("https://evil.invalid"), "/");
  assert.equal(safeNext("//evil.invalid"), "/");
  assert.equal(safeNext("/auth?next=/"), "/");
});

test("resolveGoogleOrigin enforces CORS_ORIGINS allowlist against spoofed hosts", () => {
  const env = { CORS_ORIGINS: "https://novely-two.vercel.app,http://localhost:3000" };
  const okVercel = {
    url: "http://127.0.0.1:3000/api/auth/google",
    headers: new Headers({ "x-forwarded-host": "novely-two.vercel.app", "x-forwarded-proto": "https" }),
  };
  assert.equal(resolveGoogleOrigin(okVercel, env), "https://novely-two.vercel.app");

  const spoofed = {
    url: "http://localhost:3000/api/auth/google",
    headers: new Headers({ "x-forwarded-host": "evil.invalid", "x-forwarded-proto": "https" }),
  };
  assert.equal(resolveGoogleOrigin(spoofed, env), null);

  const localOk = { url: "http://localhost:3000/api/auth/google", headers: new Headers() };
  assert.equal(resolveGoogleOrigin(localOk, env), "http://localhost:3000");
});

test("error code mapping and redirect URL whitelist error codes", () => {
  assert.equal(mapGoogleErrorCode({ code: "GOOGLE_ADMIN_FORBIDDEN" }), "google_admin_forbidden");
  assert.equal(mapGoogleErrorCode({ code: "ORIGIN_DENIED" }), "origin_denied");
  assert.equal(mapGoogleErrorCode({ code: "UNKNOWN" }), "google_failed");

  const safeUrl = authErrorRedirectUrl("http://localhost:3000", "spoofed_text", "//evil.invalid");
  assert.equal(safeUrl.pathname, "/auth");
  assert.equal(safeUrl.searchParams.get("error"), "google_failed");
  assert.equal(safeUrl.searchParams.get("next"), null);
});
