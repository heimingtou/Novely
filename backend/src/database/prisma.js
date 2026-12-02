import { verifySocialStaging } from './verify-social-staging.js';
import { verifyProductionConnection, assertProductionPlan, productionPlan } from './verify-production.js';
import { loadDatabaseConfig } from "../config/database.js";
import { verifySupabaseConnection } from "./verify-supabase.js";
import { verifyAuthStaging } from "./verify-auth-staging.js";
import { verifyNovelStaging } from "./verify-novel-staging.js";
import { verifyLibraryStaging } from "./verify-library-staging.js";
import { createAdmittedPool, bindAdmission, ACQUISITION_MAX_WAIT_MS } from './admitted-pool.js';
import {databaseStartupDiagnostic} from './startup-diagnostic.js';

let runtimePromise;
let shutdownPromise;

async function createRuntime() {
  const config = loadDatabaseConfig();
  // An unreviewed Production candidate must not even open a TCP connection.
  if (config.profile === 'supabase-social-production') assertProductionPlan(productionPlan);
  // Lazy imports keep health/BE01 independent of credentials and generated files.
  const [{ PrismaClient }, { PrismaPg }, { default: pg }] = await Promise.all([
    config.client === "transition" ? import("../generated/prisma-transition/index.js") : import("../generated/prisma/index.js"),
    import("@prisma/adapter-pg"), import("pg"),
  ]);
  const verifier = { 'supabase-auth-staging': verifyAuthStaging, 'supabase-novel-staging': verifyNovelStaging,
    'supabase-library-staging': verifyLibraryStaging, 'supabase-social-staging': verifySocialStaging,
    'supabase-social-production': verifyProductionConnection }[config.profile];
  const state = verifier ? createAdmittedPool(pg.Pool, config.pool, async client => {
    const started=performance.now();
    const result=await verifier(client, config);
    if(config.profile==='supabase-social-production')console.info('[database] Production admission completed',
      {elapsedMs:Math.round(performance.now()-started)});
    return result;
  }) : null;
  const pool = state?.pool ?? new pg.Pool({ ...config.pool,
    ...(config.profile === 'supabase' ? { onConnect: client => verifySupabaseConnection(client, config) } : {}) });
  pool.on("error", () => console.error("[database] Idle connection failed; details hidden."));
  let phase='pool-admission';
  try {
    if (state) await state.initialize();
    else if (config.profile === 'supabase') {
      // Finish remote TLS/admission before an interactive transaction starts
      // its maxWait deadline. Readiness remains unavailable while this drains.
      const initialConnection = await pool.connect();
      initialConnection.release();
    }
    phase='prisma-construction';
    const adapter = new PrismaPg(pool, { schema: config.schema, disposeExternalPool: false });
    const prisma = new PrismaClient({ adapter, log: [], errorFormat: "minimal",
      ...(state ? { transactionOptions: { maxWait: ACQUISITION_MAX_WAIT_MS, timeout: 5_000 } } : {}) });
    if (state) bindAdmission(prisma, state);
    return { pool, prisma, state };
  } catch (cause) {
    try { await pool.end(); }
    catch { console.error('[database] Pool cleanup failed; original initialization cause retained.'); }
    const error = new Error("Không khởi tạo được Prisma Client; kiểm tra generation và cấu hình database.", {cause});
    if (state) error.code = 'DATABASE_ADMISSION_FAILED';
    error.databasePhase=phase;
    console.error('[database] Runtime initialization failed',databaseStartupDiagnostic(error));
    throw error;
  }
}

// Await this accessor from repositories. Concurrent callers share one client/pool.
// Constructing the Express app or importing this module never opens a connection.
export async function getPrisma() {
  if (shutdownPromise) await shutdownPromise;
  const current = runtimePromise ??= createRuntime();
  let runtime;
  try {
    runtime = await current;
  } catch (error) {
    if (runtimePromise === current) runtimePromise = undefined;
    throw error;
  }
  // Replenish lost sockets before starting another interactive transaction.
  // A repair failure keeps the same pool, never leaks a discarded singleton.
  if (runtime.state && !runtime.state.ready()) await runtime.state.initialize();
  return runtime.prisma;
}

export function disconnectDatabase() {
  if (shutdownPromise) return shutdownPromise;
  if (!runtimePromise) return Promise.resolve();
  const current = runtimePromise;
  shutdownPromise = (async () => {
    let runtime;
    try { runtime = await current; } catch { return; }
    try {
      await runtime.prisma.$disconnect();
    } finally {
      // The adapter does not own this external pool; close it exactly once here.
      await runtime.pool.end();
    }
  })().finally(() => {
    if (runtimePromise === current) runtimePromise = undefined;
    shutdownPromise = undefined;
  });
  return shutdownPromise;
}
