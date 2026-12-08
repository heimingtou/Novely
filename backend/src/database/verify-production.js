import {BE07_FORUM_FUNCTIONS,verifyProductionWorkflows} from './verify-production-workflows.js';
import { productionFunctionEvidence } from './production-canonical.js';
import { isApprovedProductionReview, productionApprovalBinding } from './production-approval.js';
import { verifyProductionPlatformTrust } from './production-platform-trust.js';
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
  const forumEnabled = config.forumEnabled === true;
  const expectedTables = forumEnabled ? [...plan.transitionTables, "forum_saved_post"].sort() : plan.transitionTables;
  phase = "tables";
  const { rows: tables } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  if (!isDeepStrictEqual(tables.map(t => t.tablename), expectedTables)) fail();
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
  if (!isDeepStrictEqual(rights.filter(t => t.schema === "public").map(t => t.table).sort(), expectedTables)) fail();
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
  const forumByName = new Map(BE07_FORUM_FUNCTIONS.map(fn => [fn.name, fn]));
  const baselineFns = forumEnabled ? fns.filter(fn => !forumByName.has(fn.name)) : fns;
  const functionEvidence=baselineFns.map(fn=>productionFunctionEvidence(fn,plan.reviewedPublicFunctions.find(expected=>expected.name===fn.name)));
  if (!isDeepStrictEqual(functionEvidence.map(e=>e.descriptor), plan.reviewedPublicFunctions)) fail();
  if (forumEnabled) {
    const forumFns = fns.filter(fn => forumByName.has(fn.name));
    if (!isDeepStrictEqual(
      forumFns.map(({ name, args, owner, securityDefiner, returnType }) => ({ name, args, owner, securityDefiner, returnType })),
      BE07_FORUM_FUNCTIONS.map(({ name, args, owner, returnType }) => ({ name, args, owner, securityDefiner: true, returnType })),
    )) fail();
  }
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
  if (!forumEnabled) {
    for (const [key, expectedHash] of Object.entries(plan.schemaHashes)) {
      if (createHash("sha256").update(JSON.stringify(catalog[key])).digest("hex") !== expectedHash) fail();
    }
  } else {
    if (!Array.isArray(catalog?.tables)
      || !isDeepStrictEqual(catalog.tables.map(t => t.name).sort(), expectedTables)
      || catalog.tables.find(t => t.name === "forum_saved_post")?.rls !== true) fail();
  }
  if (!isDeepStrictEqual(catalog.sequences.map(s => s.sequencename).sort(), plan.sequenceNames)) fail();
  phase = "workflow-acl";
  await verifyProductionWorkflows(client, plan, { forumEnabled });
  phase = "preserved-security";
  const { rows: [preserved] } = await client.query(readFileSync(new URL("../../scripts/sql/production-preserved-security.sql", import.meta.url), "utf8"));
  if (!forumEnabled) {
    if (preserved?.fingerprint !== plan.preservedSecuritySha256) fail();
  } else {
    const metadata = preserved?.metadata;
    if (!metadata || typeof metadata !== "object" || !Array.isArray(metadata.acls) || !Array.isArray(metadata.functions)) fail();
    const savedPostAcls = metadata.acls.filter(entry => entry.name === "public.forum_saved_post");
    if (savedPostAcls.length === 0 || savedPostAcls.some(entry => entry.owner !== "postgres" || entry.grantee !== "postgres")) fail();
    const forumMetadataFns = metadata.functions.filter(entry => /^(?:public\.)?novely_be07_/.test(entry.signature ?? ""));
    const allowedForumSignatures = new Set(BE07_FORUM_FUNCTIONS.map(fn => fn.signature.replace(/^public\./, "")));
    if (forumMetadataFns.length !== allowedForumSignatures.size
      || new Set(forumMetadataFns.map(entry => entry.signature.replace(/^public\./, ""))).size !== allowedForumSignatures.size
      || forumMetadataFns.some(entry => !allowedForumSignatures.has(entry.signature.replace(/^public\./, "")) || entry.owner !== "postgres" || entry.prosecdef !== true)) fail();
  }
  phase='platform-trust';
  await verifyProductionPlatformTrust(client,plan.platformTrust);
  return {functionEvidence:functionEvidence.map(({descriptor,...evidence})=>({name:descriptor.name,...evidence}))};
}


// A pending or incomplete baseline cannot be enabled by environment flags.
// Test-only plans exercise this function in isolation; runtime always loads the
// checked-in productionPlan. Never learn/accept a fingerprint from a live target.
export function assertProductionPlan(plan) {
  const hash = value => typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
  const fail = () => { throw Object.assign(new Error('Production admission rejected: baseline/budget review pending or invalid'),{code:'DATABASE_ADMISSION_FAILED'}); };
  if (!plan || plan.activation?.status==='BLOCKED' || plan.mode!==PRODUCTION_PROFILE || plan.target?.projectRef!==PRODUCTION_TARGET.projectRef
    || plan.target.host!==PRODUCTION_TARGET.host || plan.target.role!==PRODUCTION_TARGET.role
    || plan.target.port!==5432 || plan.target.database!=='postgres' || plan.target.postgresMajor!==17
    || plan.target.reviewedVersion!==170012 || !isApprovedProductionReview(plan.review)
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
    || !plan.platformTrust || plan.platformTrust.projectRef!==PRODUCTION_TARGET.projectRef
    || (plan.platformTrust.status==='APPROVED_OWNER_REVIEW'
      ? !isApprovedProductionReview(plan.platformTrust)
      : plan.platformTrust.status!=='APPROVED_INDEPENDENT_REVIEW')
    || !hash(plan.platformTrust.identitySha256) || !hash(plan.platformTrust.evidenceReceiptSha256)
    || !/^[a-f0-9]{40}$/.test(plan.platformTrust.sourceGitSha ?? '')
    || !Array.isArray(plan.transitionTables) || plan.transitionTables.length!==21
    || Object.keys(plan.sqlSha256 ?? {}).length!==4 || !Object.values(plan.sqlSha256).every(hash)) fail();
  if(plan.review.status==='APPROVED_OWNER_REVIEW'){
    if(plan.platformTrust.status!=='APPROVED_OWNER_REVIEW'
      ||plan.review.candidateBindingSha256!==productionApprovalBinding(plan)
      ||!isDeepStrictEqual(plan.review,Object.fromEntries(Object.keys(plan.review).map(key=>[key,plan.platformTrust[key]]))))fail();
  }else if(plan.platformTrust.status==='APPROVED_OWNER_REVIEW')fail();
}
