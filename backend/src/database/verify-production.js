import { verifySocialWorkflowPrivileges } from './verify-social-privileges.js';
import { productionFunctionEvidence } from './production-canonical.js';
import { verifyProductionPlatformTrust } from './production-platform-trust.js';
import { verifyAggregatePrivileges } from './verify-social-staging.js';
import { PRODUCTION_PROFILE, PRODUCTION_TARGET, PRODUCTION_POOL_MAX, PRODUCTION_ROLE_LIMIT, PRODUCTION_MAX_CONCURRENT_INSTANCES } from '../config/production.js';
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
export const productionPlan = JSON.parse(readFileSync(new URL("./production-plan.json", import.meta.url), "utf8"));
const catalogSql = readFileSync(new URL("../../scripts/sql/catalog-snapshot.sql", import.meta.url), "utf8");

export async function verifyProductionConnection(client, config, { plan = productionPlan } = {}) {
  assertProductionPlan(plan);
  let phase = "identity";
  const fail = () => { throw new Error("Production admission rejected: " + phase); };
  if (config.profile !== PRODUCTION_PROFILE || client.connection?.stream?.encrypted !== true || client.connection.stream.authorized !== true
    || config.expectedIdentity.projectRef !== plan.target.projectRef || config.expectedIdentity.role !== plan.target.role) fail();
  if (config.pool?.ssl?.rejectUnauthorized !== true || config.pool.ssl.servername !== PRODUCTION_TARGET.host
    || config.pool.max !== PRODUCTION_POOL_MAX || config.pool.min !== PRODUCTION_POOL_MAX
    || createHash('sha256').update(config.pool.ssl.ca ?? '').digest('hex') !== PRODUCTION_TARGET.caSha256) fail();
  let configured;
  try { configured = new URL(config.pool.connectionString); } catch { fail(); }
  if (!configured || configured.hostname !== PRODUCTION_TARGET.host || (configured.port || '5432') !== '5432'
    || configured.pathname !== '/postgres' || decodeURIComponent(configured.username) !== `${PRODUCTION_TARGET.role}.${PRODUCTION_TARGET.projectRef}`) fail();
  const { rows: [r] } = await client.query(`SELECT current_database() AS db,current_user AS role,
    current_setting('server_version_num')::int AS version,current_setting('supabase.project_ref',true) AS project_ref,current_setting('search_path') AS path,
    current_setting('default_transaction_read_only') AS ro,current_setting('timezone') AS timezone,
    current_setting('statement_timeout') AS timeout,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,rolcanlogin,rolconnlimit,
    has_database_privilege(current_user,current_database(),'CONNECT') AS database_connect,
    has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
    has_database_privilege(current_user,current_database(),'TEMP') AS temp,
    EXISTS(SELECT FROM pg_database d,LATERAL aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
      WHERE d.datname=current_database() AND a.grantee=0 AND a.privilege_type='TEMPORARY') AS public_temp,
    EXISTS(SELECT FROM pg_database d,LATERAL aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
      WHERE d.datname=current_database() AND a.grantee=0 AND a.privilege_type='CONNECT') AS public_connect,
    EXISTS(SELECT FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
      JOIN pg_roles member_role ON member_role.oid=m.member JOIN pg_roles grantor ON grantor.oid=m.grantor
      WHERE (m.member=r.oid OR m.roleid=r.oid) AND NOT (m.roleid=r.oid AND parent.rolname='novely_runtime_prod'
       AND member_role.rolname='postgres' AND grantor.rolname='supabase_admin'
       AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)) AS membership,
    (SELECT count(*)::integer FROM pg_auth_members WHERE roleid=r.oid) AS incoming_memberships,
    EXISTS(SELECT FROM pg_database d WHERE d.datdba=r.oid)
      OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relowner=r.oid AND n.nspname !~ '^pg_')
      OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.proowner=r.oid AND n.nspname !~ '^pg_')
      OR EXISTS(SELECT FROM pg_namespace WHERE nspowner=r.oid AND nspname !~ '^pg_') AS ownership
    FROM pg_roles r WHERE rolname=current_user`);
  if (!r || r.db !== "postgres" || r.role !== plan.target.role || r.version !== plan.target.reviewedVersion
    || ![null,'',PRODUCTION_TARGET.projectRef].includes(r.project_ref)
    || r.path.replaceAll(" ", "") !== "pg_catalog,public,pg_temp" || r.ro !== "off" || r.timezone !== "UTC" || r.timeout !== "15s"
    || r.rolcanlogin !== true || r.rolconnlimit !== PRODUCTION_ROLE_LIMIT || r.temp !== true || r.public_temp !== true || r.public_connect !== true
    || r.database_connect !== true || r.database_create !== false || r.incoming_memberships !== 1
    || ![r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolinherit,r.membership,r.ownership].every(value=>value===false)) fail();
  phase = "proposal";
  for (const [path, hash] of Object.entries(plan.sqlSha256)) {
    if (createHash("sha256").update(readFileSync(new URL("../../../" + path, import.meta.url))).digest("hex") !== hash) fail();
  }
  phase = "schemas";
  const { rows: schemas } = await client.query(`SELECT nspname,has_schema_privilege(current_user,oid,'USAGE') AS usage,
    has_schema_privilege(current_user,oid,'CREATE') AS create FROM pg_namespace
    WHERE nspname !~ '^pg_' AND nspname<>'information_schema'`);
  if (schemas.some(s => typeof s.create!=='boolean' || typeof s.usage!=='boolean' || s.create || (s.usage && s.nspname !== "public")) || !schemas.some(s => s.nspname === "public" && s.usage)) fail();
  phase = "tables";
  const { rows: tables } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  if (!isDeepStrictEqual(tables.map(t => t.tablename), plan.transitionTables)) fail();
  phase = "columns";
  const { rows: columns } = await client.query(`SELECT n.nspname AS schema,c.relname AS table,a.attname AS column,
    has_column_privilege(current_user,c.oid,a.attnum,'SELECT') AS "SELECT",
    has_column_privilege(current_user,c.oid,a.attnum,'INSERT') AS "INSERT",
    has_column_privilege(current_user,c.oid,a.attnum,'UPDATE') AS "UPDATE",
    has_column_privilege(current_user,c.oid,a.attnum,'REFERENCES') AS refs
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND has_schema_privilege(current_user,n.oid,'USAGE') AND c.relkind IN ('r','p','v','m','f')
      AND a.attnum>0 AND NOT a.attisdropped`);
  for (const c of columns) {
    for (const op of ["SELECT","INSERT","UPDATE"]) if (c[op] !== Boolean(c.schema === "public" && plan.columns[c.table]?.[op]?.includes(c.column))) fail();
    if (c.refs !== false) fail();
  }
  phase = "rights";
  const { rows: rights } = await client.query(`SELECT n.nspname AS schema,c.relname AS table,
    has_table_privilege(current_user,c.oid,'DELETE') AS del,
    has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE') AS broad,
    has_table_privilege(current_user,c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS extra
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_'
      AND n.nspname<>'information_schema' AND has_schema_privilege(current_user,n.oid,'USAGE') AND c.relkind IN ('r','p','v','m','f')`);
  if (rights.some(t => t.extra !== false || t.broad !== false || t.del !== (t.schema === "public" && plan.deleteTables.includes(t.table)))) fail();
  if (!isDeepStrictEqual(rights.filter(t => t.schema === "public").map(t => t.table).sort(), plan.transitionTables)) fail();
  phase = 'grant-options';
  const {rows:[delegation]}=await client.query(`WITH actor AS (SELECT oid FROM pg_roles WHERE rolname=current_user),
    grants AS (
      SELECT a.grantee,a.is_grantable FROM pg_database d,LATERAL aclexplode(d.datacl) a WHERE d.datname=current_database()
      UNION ALL SELECT a.grantee,a.is_grantable FROM pg_namespace n,LATERAL aclexplode(n.nspacl) a
      UNION ALL SELECT a.grantee,a.is_grantable FROM pg_class c,LATERAL aclexplode(c.relacl) a
      UNION ALL SELECT a.grantee,a.is_grantable FROM pg_attribute att,LATERAL aclexplode(att.attacl) a
      UNION ALL SELECT a.grantee,a.is_grantable FROM pg_proc p,LATERAL aclexplode(p.proacl) a
    ) SELECT EXISTS(SELECT FROM grants g JOIN actor r ON r.oid=g.grantee WHERE g.is_grantable) AS delegated`);
  if (delegation?.delegated !== false) fail();
  phase = "sequences";
  const { rows: [seq] } = await client.query(`SELECT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname !~ '^pg_' AND has_schema_privilege(current_user,n.oid,'USAGE')
      AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE') ELSE false END) AS extra`);
  if (seq?.extra !== false) fail();
  phase = "fns";
  const { rows: fns } = await client.query(`SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,
    pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS "securityDefiner",p.prorettype::regtype::text AS "returnType",
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS "definitionSha256",
    pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f' ORDER BY p.proname`);
  const functionEvidence=fns.map(fn=>productionFunctionEvidence(fn,plan.reviewedPublicFunctions.find(expected=>expected.name===fn.name)));
  if (!isDeepStrictEqual(functionEvidence.map(e=>e.descriptor), plan.reviewedPublicFunctions)) fail();
  phase = "events";
  const { rows: events } = await client.query(`SELECT e.evtname AS name,e.evttags AS tags,e.evtevent AS event,
    n.nspname AS schema,e.evtenabled AS enabled,p.proname AS function,pg_get_userbyid(p.proowner) AS owner,
    p.prosecdef AS definer,p.proconfig AS settings,
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS definition_sha256
    FROM pg_event_trigger e JOIN pg_proc p ON p.oid=e.evtfoid JOIN pg_namespace n ON n.oid=p.pronamespace ORDER BY e.evtname`);
  if (!isDeepStrictEqual(events, plan.platformEventTriggers)) fail();
  phase = "rls";
  const { rows: rls } = await client.query(`SELECT relname,relrowsecurity FROM pg_class WHERE oid IN
    ('public.users'::regclass,'public.profiles'::regclass,'public.follows'::regclass,'public.novels'::regclass,'public.reviews'::regclass)`);
  if (rls.length !== 5 || rls.some(t => !t.relrowsecurity)) fail();
  phase = "policies";
  const { rows: policies } = await client.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname");
  const expected = JSON.parse(readFileSync(new URL("./production-policies.json", import.meta.url), "utf8"));
  if (!isDeepStrictEqual(policies, expected)) fail();
  phase = "schema-fingerprints";
  const { rows: [{ catalog }] } = await client.query(catalogSql);
  for (const [key, expectedHash] of Object.entries(plan.schemaHashes)) {
    if (createHash("sha256").update(JSON.stringify(catalog[key])).digest("hex") !== expectedHash) fail();
  }
  if (!isDeepStrictEqual(catalog.sequences.map(s => s.sequencename).sort(), plan.sequenceNames)) fail();
  phase = "promotion-acl";
  const signature = plan.promotion.signature;
  const { rows: [promotion] } = await client.query(`SELECT p.proconfig AS settings,p.proargnames AS names,
    has_function_privilege(current_user,p.oid,'EXECUTE') AS executable
    FROM pg_proc p WHERE p.oid=$1::regprocedure`, [signature]);
  if (!promotion?.executable || !isDeepStrictEqual(promotion.settings, ["search_path=pg_catalog"])
    || !isDeepStrictEqual(promotion.names, ["p_title", "p_slug", "p_description", "p_status", "p_cover_url"])) fail();
  const { rows: grants } = await client.query(`SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type AS privilege,a.is_grantable AS grantable FROM pg_proc p,
    LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=$1::regprocedure`, [signature]);
  if (!isDeepStrictEqual([...new Set(grants.map(g => g.grantee))].sort(), [plan.target.role, "postgres"].sort())
    || grants.some(g => g.privilege !== "EXECUTE" || (g.grantee !== "postgres" && g.grantable))) fail();
  // Platform superusers/owner-capable administrators retain inherent PostgreSQL
  // authority. No ordinary role or application-facing role may inherit execution.
  const { rows: [leak] } = await client.query(`SELECT EXISTS(SELECT FROM pg_roles r JOIN pg_proc p ON p.oid=$1::regprocedure
    WHERE r.rolname<>$2 AND r.oid<>p.proowner AND has_function_privilege(r.oid,p.oid,'EXECUTE')
      AND (r.rolname IN ('anon','authenticated','service_role','authenticator')
        OR (NOT r.rolsuper AND NOT pg_has_role(r.oid,p.proowner,'USAGE')))) AS unexpected`, [signature, plan.target.role]);
  if (leak?.unexpected !== false) fail();
  phase = "preserved-security";
  const { rows: [preserved] } = await client.query(readFileSync(new URL("../../scripts/sql/production-preserved-security.sql", import.meta.url), "utf8"));
  if (preserved?.fingerprint !== plan.preservedSecuritySha256) fail();
  await verifyAggregatePrivileges(client, fail, plan.target.role);
  await verifySocialWorkflowPrivileges(client, plan.socialFunctions, plan.target.role);
  phase='platform-trust';
  await verifyProductionPlatformTrust(client,plan.platformTrust);
  return {functionEvidence:functionEvidence.map(({descriptor,...evidence})=>({name:descriptor.name,...evidence}))};
}


// A pending or incomplete baseline cannot be enabled by environment flags.
// Test-only plans exercise this function in isolation; runtime always loads the
// checked-in productionPlan. Never learn/accept a fingerprint from a live target.
export function assertProductionPlan(plan) {
  const hash = value => typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
  const fail = () => { throw Object.assign(new Error('Production admission rejected: independent baseline/budget review pending'),{code:'DATABASE_ADMISSION_FAILED'}); };
  if (!plan || plan.mode!==PRODUCTION_PROFILE || plan.target?.projectRef!==PRODUCTION_TARGET.projectRef
    || plan.target.host!==PRODUCTION_TARGET.host || plan.target.role!==PRODUCTION_TARGET.role
    || plan.target.port!==5432 || plan.target.database!=='postgres' || plan.target.postgresMajor!==17
    || plan.target.reviewedVersion!==170012 || plan.review?.status!=='APPROVED_INDEPENDENT_REVIEW'
    || typeof plan.review.reviewer!=='string' || !plan.review.reviewer.trim() || !hash(plan.review.receiptSha256)
    || !/^[a-f0-9]{40}$/.test(plan.review.sourceGitSha ?? '')
    || plan.connectionBudget?.status!=='APPROVED_REVIEWED_RENDER_PILOT'
    || plan.connectionBudget.backendInstances!==1 || plan.connectionBudget.maxPool!==PRODUCTION_POOL_MAX || plan.connectionBudget.roleConnectionLimit!==PRODUCTION_ROLE_LIMIT
    || plan.connectionBudget.maxConcurrentInstances!==PRODUCTION_MAX_CONCURRENT_INSTANCES
    || plan.connectionBudget.nodeProcessesPerInstance!==1 || plan.connectionBudget.aggregatePoolMax!==PRODUCTION_ROLE_LIMIT
    || plan.connectionBudget.acquisitionMaxWaitMs!==12000 || plan.connectionBudget.executionTimeoutMs!==5000
    || plan.connectionBudget.admissionTimeoutMs!==6000
    || !['tables','columns','constraints','indexes','triggers'].every(key=>hash(plan.schemaHashes?.[key]))
    || !hash(plan.preservedSecuritySha256) || !Array.isArray(plan.platformEventTriggers) || plan.platformEventTriggers.length!==6
    || !plan.platformEventTriggers.every(event=>hash(event.definition_sha256))
    || !Array.isArray(plan.reviewedPublicFunctions) || plan.reviewedPublicFunctions.length!==15
    || !plan.reviewedPublicFunctions.every(fn=>hash(fn.definitionSha256))
    || plan.platformTrust?.status!=='APPROVED_INDEPENDENT_REVIEW' || plan.platformTrust.projectRef!==PRODUCTION_TARGET.projectRef
    || !hash(plan.platformTrust.identitySha256) || !hash(plan.platformTrust.evidenceReceiptSha256)
    || !/^[a-f0-9]{40}$/.test(plan.platformTrust.sourceGitSha ?? '')
    || !Array.isArray(plan.transitionTables) || plan.transitionTables.length!==21
    || Object.keys(plan.sqlSha256 ?? {}).length!==4 || !Object.values(plan.sqlSha256).every(hash)) fail();
}
