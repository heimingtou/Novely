import { verifySocialPrivileges } from './verify-social-privileges.js';
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
export const stagingPlan = JSON.parse(readFileSync(new URL("./staging-social-plan.json", import.meta.url), "utf8"));
const catalogSql = readFileSync(new URL("../../scripts/sql/catalog-snapshot.sql", import.meta.url), "utf8");

export async function verifySocialStaging(client, config) {
  let phase = "identity";
  const fail = () => { throw new Error("Staging Social admission rejected: " + phase); };
  if (config.profile !== "supabase-social-staging" || !client.connection?.stream?.encrypted || !client.connection.stream.authorized
    || config.expectedIdentity.projectRef !== stagingPlan.target.projectRef || config.expectedIdentity.role !== stagingPlan.target.role) fail();
  const { rows: [r] } = await client.query(`SELECT current_database() AS db,current_user AS role,
    current_setting('server_version_num')::int AS version,current_setting('search_path') AS path,
    current_setting('default_transaction_read_only') AS ro,current_setting('timezone') AS timezone,
    current_setting('statement_timeout') AS timeout,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,rolcanlogin,rolconnlimit,
    has_database_privilege(current_user,current_database(),'TEMP') AS temp,
    EXISTS(SELECT FROM pg_database d,LATERAL aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
      WHERE d.datname=current_database() AND a.grantee=0 AND a.privilege_type='TEMPORARY') AS public_temp,
    EXISTS(SELECT FROM pg_database d,LATERAL aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
      WHERE d.datname=current_database() AND a.grantee=0 AND a.privilege_type='CONNECT') AS public_connect,
    EXISTS(SELECT FROM pg_auth_members WHERE member=r.oid) AS membership,
    EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relowner=r.oid AND n.nspname !~ '^pg_')
      OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.proowner=r.oid AND n.nspname !~ '^pg_')
      OR EXISTS(SELECT FROM pg_namespace WHERE nspowner=r.oid AND nspname !~ '^pg_') AS ownership
    FROM pg_roles r WHERE rolname=current_user`);
  if (!r || r.db !== "postgres" || r.role !== stagingPlan.target.role || Math.floor(r.version / 10000) !== 17
    || r.path.replaceAll(" ", "") !== "pg_catalog,public,pg_temp" || r.ro !== "off" || r.timezone !== "UTC" || r.timeout !== "15s"
    || !r.rolcanlogin || r.rolconnlimit !== 5 || !r.temp || !r.public_temp || !r.public_connect
    || [r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolinherit,r.membership,r.ownership].some(Boolean)) fail();
  phase = "proposal";
  for (const [path, hash] of Object.entries(stagingPlan.sqlSha256)) {
    if (createHash("sha256").update(readFileSync(new URL("../../../" + path, import.meta.url))).digest("hex") !== hash) fail();
  }
  phase = "schemas";
  const { rows: schemas } = await client.query(`SELECT nspname,has_schema_privilege(current_user,oid,'USAGE') AS usage,
    has_schema_privilege(current_user,oid,'CREATE') AS create FROM pg_namespace
    WHERE nspname !~ '^pg_' AND nspname<>'information_schema'`);
  if (schemas.some(s => s.create || (s.usage && s.nspname !== "public")) || !schemas.some(s => s.nspname === "public" && s.usage)) fail();
  phase = "tables";
  const { rows: tables } = await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  if (!isDeepStrictEqual(tables.map(t => t.tablename), stagingPlan.transitionTables)) fail();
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
    for (const op of ["SELECT","INSERT","UPDATE"]) if (c[op] !== Boolean(c.schema === "public" && stagingPlan.columns[c.table]?.[op]?.includes(c.column))) fail();
    if (c.refs) fail();
  }
  phase = "rights";
  const { rows: rights } = await client.query(`SELECT n.nspname AS schema,c.relname AS table,
    has_table_privilege(current_user,c.oid,'DELETE') AS del,
    has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE') AS broad,
    has_table_privilege(current_user,c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS extra
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_'
      AND n.nspname<>'information_schema' AND has_schema_privilege(current_user,n.oid,'USAGE') AND c.relkind IN ('r','p','v','m','f')`);
  if (rights.some(t => t.extra || t.broad || t.del !== (t.schema === "public" && stagingPlan.deleteTables.includes(t.table)))) fail();
  if (!isDeepStrictEqual(rights.filter(t => t.schema === "public").map(t => t.table).sort(), stagingPlan.transitionTables)) fail();
  phase = "sequences";
  const { rows: [seq] } = await client.query(`SELECT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname !~ '^pg_' AND has_schema_privilege(current_user,n.oid,'USAGE')
      AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE') ELSE false END) AS extra`);
  if (seq.extra) fail();
  phase = "fns";
  const { rows: fns } = await client.query(`SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,
    pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS "securityDefiner",p.prorettype::regtype::text AS "returnType",
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS "definitionSha256"
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f' ORDER BY p.proname`);
  if (!isDeepStrictEqual(fns, stagingPlan.reviewedPublicFunctions)) fail();
  phase = "events";
  const { rows: events } = await client.query(`SELECT e.evtname AS name,e.evttags AS tags,e.evtevent AS event,
    n.nspname AS schema,e.evtenabled AS enabled,p.proname AS function FROM pg_event_trigger e
    JOIN pg_proc p ON p.oid=e.evtfoid JOIN pg_namespace n ON n.oid=p.pronamespace WHERE e.evtname='ensure_rls'`);
  if (!isDeepStrictEqual(events[0], stagingPlan.approvedDefinerEventTrigger.binding)) fail();
  phase = "rls";
  const { rows: rls } = await client.query(`SELECT relname,relrowsecurity FROM pg_class WHERE oid IN
    ('public.users'::regclass,'public.profiles'::regclass,'public.follows'::regclass,'public.novels'::regclass,'public.reviews'::regclass)`);
  if (rls.length !== 5 || rls.some(t => !t.relrowsecurity)) fail();
  phase = "policies";
  const { rows: policies } = await client.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname");
  const expected = JSON.parse(readFileSync(new URL("./staging-library-policies.json", import.meta.url), "utf8"));
  if (!isDeepStrictEqual(policies, expected)) fail();
  phase = "schema-fingerprints";
  const { rows: [{ catalog }] } = await client.query(catalogSql);
  for (const [key, expectedHash] of Object.entries(stagingPlan.schemaHashes)) {
    if (createHash("sha256").update(JSON.stringify(catalog[key])).digest("hex") !== expectedHash) fail();
  }
  if (!isDeepStrictEqual(catalog.sequences.map(s => s.sequencename).sort(), stagingPlan.sequenceNames)) fail();
  phase = "promotion-acl";
  const signature = stagingPlan.promotion.signature;
  const { rows: [promotion] } = await client.query(`SELECT p.proconfig AS settings,p.proargnames AS names,
    has_function_privilege(current_user,p.oid,'EXECUTE') AS executable
    FROM pg_proc p WHERE p.oid=$1::regprocedure`, [signature]);
  if (!promotion?.executable || !isDeepStrictEqual(promotion.settings, ["search_path=pg_catalog"])
    || !isDeepStrictEqual(promotion.names, ["p_title", "p_slug", "p_description", "p_status", "p_cover_url"])) fail();
  const { rows: grants } = await client.query(`SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type AS privilege,a.is_grantable AS grantable FROM pg_proc p,
    LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=$1::regprocedure`, [signature]);
  if (!isDeepStrictEqual([...new Set(grants.map(g => g.grantee))].sort(), ["novely_auth_staging", "postgres"])
    || grants.some(g => g.privilege !== "EXECUTE" || (g.grantee !== "postgres" && g.grantable))) fail();
  // Platform superusers/owner-capable administrators retain inherent PostgreSQL
  // authority. No ordinary role or application-facing role may inherit execution.
  const { rows: [leak] } = await client.query(`SELECT EXISTS(SELECT FROM pg_roles r JOIN pg_proc p ON p.oid=$1::regprocedure
    WHERE r.rolname<>$2 AND r.oid<>p.proowner AND has_function_privilege(r.oid,p.oid,'EXECUTE')
      AND (r.rolname IN ('anon','authenticated','service_role','authenticator')
        OR (NOT r.rolsuper AND NOT pg_has_role(r.oid,p.proowner,'USAGE')))) AS unexpected`, [signature, stagingPlan.target.role]);
  if (leak.unexpected) fail();
  await verifyAggregatePrivileges(client, fail); await verifySocialPrivileges(client, stagingPlan.socialFunctions, stagingPlan.target.role);
}

// Also exercised against a real limited Local LOGIN; cloud caller uses fixed plan.
export async function verifyAggregatePrivileges(client, fail = () => { throw new Error("Library aggregate admission rejected"); }, runtimeRole = stagingPlan.target.role) {
  for (const expected of stagingPlan.aggregateFunctions) {
    const signature = `public.${expected.name}(integer)`;
    const { rows: [actual] } = await client.query(`SELECT pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer,
      p.proconfig AS settings,p.proargnames AS names,p.prorettype::regtype::text AS type,
      encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS hash
      FROM pg_proc p WHERE p.oid=$1::regprocedure`, [signature]);
    if (!actual || actual.owner !== expected.owner || !actual.definer || actual.type !== "integer"
      || !isDeepStrictEqual(actual.settings, ["search_path=pg_catalog"]) || !isDeepStrictEqual(actual.names, ["p_novel_id"])
      || actual.hash !== expected.definitionSha256) fail();
    const { rows: grants } = await client.query(`SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS role,
      a.privilege_type AS privilege,a.is_grantable AS grantable FROM pg_proc p,
      LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=$1::regprocedure`, [signature]);
    if (!isDeepStrictEqual(grants.map(g => g.role).sort(), [runtimeRole, expected.owner].sort())
      || grants.some(g => g.privilege !== "EXECUTE" || (g.role !== expected.owner && g.grantable))) fail();
    const { rows: [leak] } = await client.query(`SELECT EXISTS(SELECT FROM pg_roles r JOIN pg_proc p ON p.oid=$1::regprocedure
      WHERE r.rolname<>$2 AND r.oid<>p.proowner AND has_function_privilege(r.oid,p.oid,'EXECUTE')
      AND (r.rolname IN ('anon','authenticated','service_role','authenticator')
        OR (NOT r.rolsuper AND NOT pg_has_role(r.oid,p.proowner,'USAGE')))) AS unexpected`, [signature, runtimeRole]);
    if (leak.unexpected) fail();
  }
}
