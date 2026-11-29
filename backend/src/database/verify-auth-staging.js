import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
export const stagingPlan = JSON.parse(readFileSync(new URL("./staging-auth-plan.json", import.meta.url), "utf8"));

export async function verifyAuthStaging(client, config) {
  let phase = "identity";
  const fail = () => { throw new Error("Staging Auth admission rejected: " + phase); };
  if (!client.connection?.stream?.encrypted || !client.connection.stream.authorized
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
    has_table_privilege(current_user,c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS extra
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_'
      AND n.nspname<>'information_schema' AND has_schema_privilege(current_user,n.oid,'USAGE') AND c.relkind IN ('r','p','v','m','f')`);
  if (rights.some(t => t.extra || t.del !== (t.schema === "public" && t.table === "follows"))) fail();
  phase = "sequences";
  const { rows: [seq] } = await client.query(`SELECT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind='S' AND n.nspname !~ '^pg_' AND has_schema_privilege(current_user,n.oid,'USAGE') AND has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')) AS extra`);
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
  const expected = JSON.parse(readFileSync(new URL("./staging-auth-policies.json", import.meta.url), "utf8"));
  if (!isDeepStrictEqual(policies, expected)) fail();
}
