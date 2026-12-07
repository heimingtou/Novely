import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { PRODUCTION_PROFILE, PRODUCTION_TARGET, PRODUCTION_WEB_ORIGIN } from './production.js';

const DEFAULT_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:3100",
  "http://127.0.0.1:3100",
];

// Keep validation separate from loading so tests never need real credentials.
export function loadConfig(environment = process.env) {
  const nodeEnv = environment.NODE_ENV ?? "development";
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new Error("NODE_ENV phải là development, test hoặc production.");
  }

  const portValue = String(environment.PORT ?? "4000");
  const port = Number(portValue);
  if (!/^\d+$/.test(portValue) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT phải là số nguyên từ 1 đến 65535.");
  }

  const entries = environment.CORS_ORIGINS === undefined
    ? DEFAULT_ORIGINS
    : environment.CORS_ORIGINS.split(",").map((entry) => entry.trim());
  const corsOrigins = entries.map((entry) => {
    try {
      const url = new URL(entry);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
        || url.pathname !== "/" || url.search || url.hash) throw new Error();
      return url.origin;
    } catch {
      // Do not include configuration values in errors.
      throw new Error("CORS_ORIGINS phải chứa các HTTP/HTTPS origin hợp lệ, phân cách bằng dấu phẩy.");
    }
  });
  const production = environment.DATABASE_PROFILE === PRODUCTION_PROFILE;
  if (production && (nodeEnv !== 'production' || corsOrigins.length !== 1
    || corsOrigins[0] !== PRODUCTION_WEB_ORIGIN || typeof environment.AUTH_SECRET !== 'string'
    || environment.AUTH_SECRET.length < 32 || environment.NODE_TLS_REJECT_UNAUTHORIZED === '0')) {
    throw new Error('Production runtime requires NODE_ENV, exact HTTPS browser origin, server AUTH_SECRET and verified TLS.');
  }
  if (production) {
    for (const prefix of ['SUPABASE_STORAGE','SUPABASE_COVER_STORAGE']) {
      if (environment[prefix+'_PROJECT_REF'] !== PRODUCTION_TARGET.projectRef
        || environment[prefix+'_URL'] !== `https://${PRODUCTION_TARGET.projectRef}.supabase.co`
        || !/^sb_secret_[A-Za-z0-9_-]{20,}$/.test(environment[prefix+'_SECRET_KEY'] ?? '')) {
        throw new Error('Production Storage requires explicit same-project server-only configuration.');
      }
    }
    if (environment.SUPABASE_STORAGE_DELETE_OLD) throw new Error('Production old-image deletion remains disabled during cutover.');
  }

  const businessIngress = production ? (environment.PRODUCTION_BUSINESS_INGRESS ?? 'closed') : 'open';
  if (production && !['closed','pilot'].includes(businessIngress)) {
    throw new Error('Production ingress must be closed or explicitly approved pilot.');
  }

  // Auth validates this lazily so liveness remains independent of auth credentials.
  return Object.freeze({ nodeEnv, port, businessIngress, corsOrigins: Object.freeze([...new Set(corsOrigins)]), authSecret: environment.AUTH_SECRET,
    googleClientId: environment.GOOGLE_CLIENT_ID?.trim() || undefined,
    socialEnabled: production || environment.DATABASE_PROFILE === 'supabase-social-staging' || (environment.DATABASE_PROFILE === 'local-transition' && environment.LOCAL_SOCIAL_ACCESS === 'approved-local'),
    forumEnabled: (environment.DATABASE_PROFILE === "local-transition" && environment.LOCAL_FORUM_ACCESS === "approved-local")
      || environment.DATABASE_PROFILE === "supabase-forum-staging"
      || (production && environment.PRODUCTION_FORUM_ENABLED === "approved-production"),
    notificationsEnabled: (environment.DATABASE_PROFILE === "local-transition" && environment.LOCAL_NOTIFICATIONS_ACCESS === "approved-local")
      || environment.DATABASE_PROFILE === "supabase-notifications-staging"
      || (production && environment.PRODUCTION_NOTIFICATIONS_ENABLED === "approved-production"),
    adminEnabled: (environment.DATABASE_PROFILE === "local-transition" && environment.LOCAL_ADMIN_ACCESS === "approved-local")
      || environment.DATABASE_PROFILE === "supabase-admin-staging"
      || (production && environment.PRODUCTION_ADMIN_ENABLED === "approved-production"),
    databaseProfile: environment.DATABASE_PROFILE ?? "local", libraryPrivacy: production || ['supabase-library-staging','supabase-social-staging'].includes(environment.DATABASE_PROFILE)
      || (environment.DATABASE_PROFILE === "local-transition" && environment.LOCAL_LIBRARY_PRIVACY === "approved-local"),
    avatarStorage: Object.freeze({ mode: production ? PRODUCTION_PROFILE : undefined, projectRef: environment.SUPABASE_STORAGE_PROJECT_REF,
      url: environment.SUPABASE_STORAGE_URL, secretKey: environment.SUPABASE_STORAGE_SECRET_KEY,
      deleteOldAfterCommit: environment.SUPABASE_STORAGE_DELETE_OLD === "exclusive-writers" }),
    coverStorage: Object.freeze({mode:production ? PRODUCTION_PROFILE : undefined,projectRef:environment.SUPABASE_COVER_STORAGE_PROJECT_REF,
      url:environment.SUPABASE_COVER_STORAGE_URL,secretKey:environment.SUPABASE_COVER_STORAGE_SECRET_KEY}),
  });
}

export function loadBackendEnvironment() {
  // Resolve from this module, not cwd, to avoid loading the frontend .env.
  const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
  try {
    loadEnvFile(envPath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return process.env;
}

export function loadEnvironment() {
  return loadConfig(loadBackendEnvironment());
}
