import { loadBackendEnvironment } from "./env.js";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { X509Certificate, createHash } from "node:crypto";
import { PRODUCTION_PROFILE, PRODUCTION_TARGET, PRODUCTION_POOL_MAX } from './production.js';

const ADMIN_ROLES = new Set(["postgres", "supabase_admin", "authenticator", "anon", "authenticated", "service_role"]);

export function parseDatabaseConfig(environment = process.env, { readCa = (path) => readFileSync(path, "utf8") } = {}) {
  const profile = environment.DATABASE_PROFILE ?? "local";
  if (!["local", "local-transition", "supabase", "supabase-auth-staging", "supabase-novel-staging", "supabase-library-staging", "supabase-social-staging", PRODUCTION_PROFILE].includes(profile)) {
    throw new Error("DATABASE_PROFILE phải là local, local-transition hoặc supabase.");
  }
  const value = environment.DATABASE_URL;
  let url;
  try {
    url = new URL(value);
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
  } catch {
    throw new Error("DATABASE_URL phải là PostgreSQL URL hợp lệ; giá trị được giữ kín.");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.username || !url.password
    || url.hash || [...url.searchParams.keys()].some((key) => key !== "schema")
    || url.searchParams.getAll("schema").length > 1
    || (url.searchParams.get("schema") ?? "public") !== "public") {
    throw new Error("DATABASE_URL phải có tài khoản, database và chỉ được dùng schema public; không thêm SSL/options vào URL.");
  }

  let ssl = false;
  let expectedIdentity;
  const staging = ["supabase-auth-staging", "supabase-novel-staging", "supabase-library-staging", "supabase-social-staging"].includes(profile);
  const production = profile === PRODUCTION_PROFILE;
  if (profile === "supabase" || staging || production) {
    const projectRef = environment.SUPABASE_PROJECT_REF;
    const role = environment.SUPABASE_DB_ROLE;
    const approvedHost = environment.SUPABASE_DB_HOST;
    const direct = url.hostname === `db.${projectRef}.supabase.co`;
    const pooler = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname);
    if (production && (projectRef !== PRODUCTION_TARGET.projectRef || role !== PRODUCTION_TARGET.role
      || approvedHost !== PRODUCTION_TARGET.host || !pooler)) {
      throw new Error('Production write profile requires its separately reviewed project, Session Pooler and runtime role.');
    }
    if (staging && (projectRef !== "bcttdqldlvqtmepxhxwz"
      || role !== "novely_auth_staging" || approvedHost !== "aws-1-ap-northeast-1.pooler.supabase.com")) {
      throw new Error("Auth write profile is restricted to the approved Staging target.");
    }
    if (!/^[a-z]{20}$/.test(projectRef ?? "") || !/^[a-z][a-z0-9_]{0,62}$/.test(role ?? "")
      || ADMIN_ROLES.has(role) || /^(pg_|supabase_)/.test(role)
      || !approvedHost || approvedHost !== url.hostname || (!direct && !pooler)
      || (url.port || "5432") !== "5432" || url.pathname !== "/postgres"
      || decodeURIComponent(url.username) !== (pooler ? `${role}.${projectRef}` : role)
      || environment.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
      throw new Error("Supabase runtime yêu cầu host/project/role riêng đã duyệt, database postgres, cổng 5432 và TLS xác minh đầy đủ.");
    }
    const caPath = environment.DATABASE_CA_FILE;
    let caReason='path_not_absolute';
    let caDiagnostic={};
    try {
      if (!caPath || !isAbsolute(caPath)) throw new Error();
      caReason='read_failed';
      let ca = readCa(caPath);
      caReason='invalid_certificate';
      const pem=Buffer.from(ca).toString('utf8');
      const normalizedPem=pem.replace(/^\uFEFF/,'').trim().replaceAll('\r\n','\n')+'\n';
      const certificate = new X509Certificate(production ? normalizedPem : ca);
      // Diagnostics only for one PUBLIC certificate, never arbitrary file bytes.
      if(/^\s*-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*$/.test(pem)){
        const digest=value=>createHash('sha256').update(value).digest('hex');
        caDiagnostic={observedSha256:digest(ca),expectedSha256:PRODUCTION_TARGET.caSha256,
          crlf:pem.includes('\r\n'),bom:pem.charCodeAt(0)===0xfeff,
          lfOnlyWouldMatch:digest(pem.replaceAll('\r\n','\n'))===PRODUCTION_TARGET.caSha256,
          trimAndLfWouldMatch:digest(normalizedPem)===PRODUCTION_TARGET.caSha256};
      }
      caReason='not_ca';
      if (certificate.ca !== true) throw new Error();
      caReason='hash_mismatch';
      // Accept only the reviewed bytes after this exact transport-format repair.
      // TLS and downstream admission must receive the same hash-verified CA.
      if (production) ca=normalizedPem;
      if (production && createHash('sha256').update(ca).digest('hex') !== PRODUCTION_TARGET.caSha256) throw new Error();
      caReason='certificate_time_invalid';
      if (production && (Date.now()<Date.parse(certificate.validFrom)||Date.now()>Date.parse(certificate.validTo))) throw new Error();
      ssl = Object.freeze({ ca, rejectUnauthorized: true, servername: url.hostname });
    } catch(cause) {
      const error=new Error("DATABASE_CA_FILE phải trỏ tới CA tin cậy đọc được; không bỏ xác minh chứng chỉ hoặc hostname.",{cause});
      error.code='DATABASE_CA_INVALID';error.databasePhase='configuration';
      error.caDiagnostic={reason:caReason,...caDiagnostic};throw error;
    }
    expectedIdentity = Object.freeze({ projectRef, role });
  } else {
    const database = profile === "local" ? "novely_reconcile_test" : "novely_restore_test";
    if (url.hostname !== "127.0.0.1" || (url.port || "5432") !== "5432" || url.pathname !== `/${database}`) {
      throw new Error("Profile Local chỉ cho phép database thử nghiệm đã duyệt tại 127.0.0.1:5432.");
    }
  }

  // schema is a Prisma option, not a node-postgres connection parameter.
  url.search = "";
  return Object.freeze({
    url: value,
    profile,
    client: profile === "local" ? "baseline" : "transition",
    schema: "public",
    forumEnabled: production && environment.PRODUCTION_FORUM_ENABLED === "approved-production",
    expectedIdentity,
    pool: Object.freeze({
      connectionString: url.toString(),
      ssl,
      max: production ? PRODUCTION_POOL_MAX : 5,
      ...(staging || production ? { min: production ? PRODUCTION_POOL_MAX : 5 } : {}),
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 10_000,
      statement_timeout: 15_000,
      application_name: "novely-backend",
      // Prisma 7 adapter-pg assumes UTC when normalizing timestamptz values.
      // Startup options affect only these sessions, never ALTER DATABASE/SYSTEM.
      options: staging || production
        ? "-c timezone=UTC -c default_transaction_read_only=off -c search_path=pg_catalog,public,pg_temp"
        : profile === "supabase" ? "-c timezone=UTC -c default_transaction_read_only=on" : "-c timezone=UTC",
    }),
  });
}

export function loadDatabaseConfig() {
  try { return parseDatabaseConfig(loadBackendEnvironment()); }
  catch(error){error.code??='DATABASE_CONFIG_INVALID';error.databasePhase='configuration';throw error;}
}
