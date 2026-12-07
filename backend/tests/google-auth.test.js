import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { buildGoogleUsername, createGoogleVerifier } from "../src/modules/auth/google.js";
import { createAuthService } from "../src/modules/auth/auth.service.js";
import { createSessionTokens } from "../src/modules/auth/token.js";
import { verifyPassword } from "../src/modules/auth/password.js";

const secret = randomBytes(48).toString("base64url");
const clientId = "test-client-id.apps.googleusercontent.com";
const origin = "http://localhost:3000";
const logger = { error() {} };

const { publicKey, privateKey } = await generateKeyPair("RS256");
const jwk = await exportJWK(publicKey);
jwk.kid = "google-test-key";
jwk.alg = "RS256";
jwk.use = "sig";
const jwks = createLocalJWKSet({ keys: [jwk] });

function signGoogleToken(claims, { issuer = "https://accounts.google.com", audience = clientId, exp = "5m" } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(privateKey);
}

function createMemoryRepository(initialUsers = []) {
  const users = new Map();
  let nextId = 100;
  for (const u of initialUsers) users.set(u.email, { ...u });
  return {
    users,
    async findCredentials() { return null; },
    async findSessionUser(id) {
      for (const u of users.values()) if (u.userId === id) return u;
      return null;
    },
    async findByEmail(email) {
      return users.get(email.toLowerCase()) ?? null;
    },
    async register({ username, email, passwordHash }, createSession) {
      for (const u of users.values()) {
        if (u.email === email) throw Object.assign(new Error("dup email"), { code: "P2002", meta: { target: ["email"] } });
        if (u.username === username) throw Object.assign(new Error("dup username"), { code: "P2002", meta: { target: ["username"] } });
      }
      const user = { userId: nextId++, username, email, role: "reader", passwordHash, profile: { avatar: null } };
      users.set(email, user);
      return createSession(user);
    },
  };
}

test("buildGoogleUsername normalizes invalid chars, pads short names, and enforces 50-char cap", () => {
  assert.equal(buildGoogleUsername("Nguyen.Van+Test@gmail.com"), "nguyen.vantest");
  assert.equal(buildGoogleUsername("a@gmail.com"), "auser");
  const long = buildGoogleUsername(`${"a".repeat(60)}@gmail.com`, "_123456");
  assert.equal(long.length, 50);
  assert.match(long, /^[a-z0-9_.]+$/);
  assert.ok(long.endsWith("_123456"));
});

test("Google verifier validates RS256 ID tokens and rejects invalid/unverified/unconfigured cases", async () => {
  const verifier = createGoogleVerifier({ clientId, jwks });
  const goodToken = await signGoogleToken({ sub: "google-sub-1", email: "Reader@Example.com", email_verified: true });
  assert.deepEqual(await verifier.verifyIdToken(goodToken), { sub: "google-sub-1", email: "reader@example.com" });

  const unverified = await signGoogleToken({ sub: "google-sub-1", email: "reader@example.com", email_verified: false });
  await assert.rejects(verifier.verifyIdToken(unverified), (e) => e.status === 401 && e.code === "GOOGLE_TOKEN_INVALID");

  const wrongAud = await signGoogleToken({ sub: "google-sub-1", email: "reader@example.com", email_verified: true }, { audience: "other-client" });
  await assert.rejects(verifier.verifyIdToken(wrongAud), (e) => e.status === 401 && e.code === "GOOGLE_TOKEN_INVALID");

  const wrongIss = await signGoogleToken({ sub: "google-sub-1", email: "reader@example.com", email_verified: true }, { issuer: "https://evil.example" });
  await assert.rejects(verifier.verifyIdToken(wrongIss), (e) => e.status === 401 && e.code === "GOOGLE_TOKEN_INVALID");

  const unconfigured = createGoogleVerifier({ clientId: undefined, jwks });
  await assert.rejects(unconfigured.verifyIdToken(goodToken), (e) => e.status === 503 && e.code === "GOOGLE_AUTH_UNCONFIGURED");
});

test("AuthService.googleLogin creates reader with unusable password, resolves collisions, and blocks admin auto-link", async () => {
  const repo = createMemoryRepository([
    { userId: 1, username: "admin", email: "admin@example.com", role: "admin", profile: { avatar: null } },
    { userId: 2, username: "alice", email: "other@example.com", role: "reader", profile: { avatar: null } },
  ]);
  const service = createAuthService({
    repository: repo,
    tokens: createSessionTokens({ secret }),
    google: createGoogleVerifier({ clientId, jwks }),
  });

  // Auto-create new user when username 'alice' is already taken -> adds suffix.
  const aliceToken = await signGoogleToken({ sub: "sub-alice", email: "alice@gmail.com", email_verified: true });
  const first = await service.googleLogin({ idToken: aliceToken });
  assert.equal(first.created, true);
  assert.equal(first.session.user.role, "reader");
  assert.ok(first.session.user.username.startsWith("alice_"));
  const stored = repo.users.get("alice@gmail.com");
  assert.equal(await verifyPassword("123456", stored.passwordHash), false);

  // Repeat login signs in the same existing account without creating a second user.
  const second = await service.googleLogin({ idToken: aliceToken });
  assert.equal(second.created, false);
  assert.equal(second.session.user.id, first.session.user.id);

  // Admin account cannot be auto-linked via Google OAuth.
  const adminToken = await signGoogleToken({ sub: "sub-admin", email: "admin@example.com", email_verified: true });
  await assert.rejects(service.googleLogin({ idToken: adminToken }), (e) => e.status === 403 && e.code === "GOOGLE_ADMIN_FORBIDDEN");
});

test("POST /api/v1/auth/google enforces Origin, sets novely_session cookie, and returns 200/201", async (t) => {
  const config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: secret, CORS_ORIGINS: origin, GOOGLE_CLIENT_ID: clientId });
  const existingUser = { userId: 42, username: "reader42", email: "reader42@gmail.com", role: "reader", profile: { avatar: null } };
  const fakePrisma = {
    user: { findUnique: async ({ where }) => (where.email === existingUser.email ? existingUser : null) },
  };
  const server = createApp({
    config,
    getClient: async () => fakePrisma,
    logger,
    google: createGoogleVerifier({ clientId, jwks }),
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((e) => (e ? reject(e) : resolve()));
    server.closeAllConnections();
  }));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/auth/google`;

  const idToken = await signGoogleToken({ sub: "sub-42", email: "reader42@gmail.com", email_verified: true });

  // Untrusted Origin is rejected before touching verifier/DB.
  const blocked = await fetch(url, {
    method: "POST",
    headers: { Origin: "https://evil.invalid", "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("set-cookie"), null);

  // Trusted Origin logs in and sets httpOnly session cookie.
  const ok = await fetch(url, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.data.user.id, 42);
  assert.equal(body.data.user.username, "reader42");
  const cookie = ok.headers.get("set-cookie");
  assert.match(cookie, /^novely_session=/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\//i);
});
