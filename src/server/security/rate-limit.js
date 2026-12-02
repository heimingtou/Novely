import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";

const MAX_BUCKETS = 20_000;
const buckets = new Map();
const processKey = randomBytes(32);

function digest(value) {
  const key = process.env.AUTH_SECRET || processKey;
  return createHmac("sha256", key).update(value).digest("hex");
}

// Prefer the address set by the hosting proxy. The host must overwrite incoming
// forwarding headers; otherwise clients could choose their own rate-limit key.
export function getClientIp(headers) {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp)) return realIp;

  const forwardedIp = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedIp && isIP(forwardedIp) ? forwardedIp : "unknown";
}

function expireBucket(key, now) {
  const bucket = buckets.get(key);
  if (!bucket) return null;
  while (bucket.timestamps.length && now - bucket.timestamps[0] >= bucket.windowMs) {
    bucket.timestamps.shift();
  }
  if (!bucket.timestamps.length) {
    buckets.delete(key);
    return null;
  }
  return bucket;
}

function makeRoom(now) {
  for (const [key] of buckets) {
    if (!expireBucket(key, now) && buckets.size < MAX_BUCKETS) return;
  }
  while (buckets.size >= MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
}

/** Fixed-size process-local sliding window. Store only keyed digests, never raw IPs or identifiers. */
export function consumeRateLimit(scope, identity, { limit, windowMs, now = Date.now() }) {
  const key = digest(`${scope}\n${identity}`);
  const bucket = expireBucket(key, now);
  if (bucket && bucket.timestamps.length >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.timestamps[0] + windowMs - now) / 1000)),
    };
  }

  const current = bucket || { timestamps: [], windowMs };
  current.timestamps.push(now);
  buckets.delete(key);
  buckets.set(key, current);
  if (buckets.size > MAX_BUCKETS) makeRoom(now);
  return { allowed: true, remaining: Math.max(0, limit - current.timestamps.length) };
}
