import {isDeepStrictEqual} from 'node:util';
export async function verifySocialPrivileges(client,expected,runtimeRole){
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
 const {rows:[schema]}=await client.query("SELECT has_schema_privilege($1,'public','CREATE') AS writable",[runtimeRole]);if(schema.writable)fail();
}
