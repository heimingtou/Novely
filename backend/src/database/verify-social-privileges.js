import {isDeepStrictEqual} from 'node:util';
export async function verifySocialPrivileges(client,expected,runtimeRole){
 await verifySocialWorkflowPrivileges(client,expected,runtimeRole);
 await verifySocialSchemaTrust(client,expected,runtimeRole);
}
export async function verifySocialWorkflowPrivileges(client,expected,runtimeRole){
 const fail=()=>{throw Error('Social workflow admission rejected');};
 for(const f of expected){
  const {rows:[actual]}=await client.query(`SELECT pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer,p.proconfig AS settings,p.proargnames AS names,
   p.prorettype::regtype::text AS type,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS hash FROM pg_proc p WHERE p.oid=to_regprocedure($1)`,[f.signature]);
  if(!actual||actual.owner!==f.owner||!actual.definer||actual.type!=='jsonb'||actual.hash!==f.definitionSha256||!isDeepStrictEqual(actual.names,f.names)||!isDeepStrictEqual(actual.settings,['search_path=pg_catalog, public, pg_temp']))fail();
  const {rows:acl}=await client.query(`SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS role,a.privilege_type AS privilege,a.is_grantable AS grantable FROM pg_proc p,LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=$1::regprocedure`,[f.signature]);
  if(!isDeepStrictEqual(acl.map(a=>a.role).sort(),[f.owner,runtimeRole].sort())||acl.some(a=>a.privilege!=='EXECUTE'||(a.role!==f.owner&&a.grantable)))fail();
  const {rows:[leak]}=await client.query(`SELECT EXISTS(SELECT FROM pg_roles r JOIN pg_proc p ON p.oid=$1::regprocedure WHERE r.rolname<>$2 AND r.oid<>p.proowner AND has_function_privilege(r.oid,p.oid,'EXECUTE') AND (r.rolname IN ('anon','authenticated','service_role','authenticator') OR (NOT r.rolsuper AND NOT pg_has_role(r.oid,p.proowner,'USAGE')))) AS bad`,[f.signature,runtimeRole]);
  if(leak.bad)fail();
 }
}
async function verifySocialSchemaTrust(client,expected,runtimeRole){
 const fail=()=>{throw Error('Social workflow admission rejected');};
 // public is in the definer path because legacy INVOKER triggers use bare
 // relation names. Trust only reviewed owners/platform administrators, never
 // infer trust from NOLOGIN, NOINHERIT, BYPASSRLS or an owner membership.
 const {rows:[schema]}=await client.query(`WITH untrusted AS (
  SELECT r.oid FROM pg_roles r WHERE
   r.rolname=ANY(ARRAY[$1::text,'anon','authenticated','service_role','authenticator'])
   OR (NOT r.rolsuper AND NOT (r.rolname=ANY($2::text[])))
 ) SELECT
  EXISTS(SELECT FROM pg_namespace n,LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
   WHERE n.nspname='public' AND a.grantee=0 AND a.privilege_type='CREATE') AS public_create,
  EXISTS(SELECT FROM untrusted u CROSS JOIN pg_roles target
   WHERE has_schema_privilege(target.oid,'public','CREATE')
    AND (u.oid=target.oid OR pg_has_role(u.oid,target.oid,'USAGE')
     OR pg_has_role(u.oid,target.oid,'SET') OR pg_has_role(u.oid,target.oid,'MEMBER WITH ADMIN OPTION'))) AS unsafe_path,
  EXISTS(SELECT FROM pg_roles WHERE rolname=$1) AS runtime_exists`,
 [runtimeRole,[...new Set([...expected.map(f=>f.owner),'supabase_admin','pg_database_owner'])]]);
 if(!schema?.runtime_exists||schema.public_create||schema.unsafe_path)fail();
}
