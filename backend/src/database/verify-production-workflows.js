import {isDeepStrictEqual} from 'node:util';

// One real catalog snapshot replaces 21 sequential metadata round trips. Same
// owner/body/settings/arguments/direct and effective EXECUTE predicates as the
// promotion, aggregate and Social verifiers. Staging verifiers remain unchanged.
export async function verifyProductionWorkflows(client,plan){
  const expected=[{name:'novely_be04_create_novel',signature:plan.promotion.signature,
    owner:plan.promotion.owner,returnType:'integer',definitionSha256:plan.promotion.definitionSha256,
    names:['p_title','p_slug','p_description','p_status','p_cover_url'],settings:['search_path=pg_catalog']},
    ...plan.aggregateFunctions.map(f=>({...f,signature:`public.${f.name}(integer)`,names:['p_novel_id'],settings:['search_path=pg_catalog']})),
    ...plan.socialFunctions.map(f=>({...f,settings:['search_path=pg_catalog, public, pg_temp']}))];
  const fail=()=>{throw Error('Production admission rejected: workflow-acl');};
  if(expected.length!==7||new Set(expected.map(f=>f.signature)).size!==7)fail();
  const {rows}=await client.query(`/* production_workflow_snapshot */
    SELECT input.signature,pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer,
      p.proconfig AS settings,p.proargnames AS names,p.prorettype::regtype::text AS type,
      encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS hash,
      has_function_privilege(current_user,p.oid,'EXECUTE') AS executable,
      (SELECT jsonb_agg(jsonb_build_object('role',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
        'privilege',a.privilege_type,'grantable',a.is_grantable))
       FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a) AS acl,
      EXISTS(SELECT FROM pg_roles r WHERE r.rolname<>$2 AND r.oid<>p.proowner AND has_function_privilege(r.oid,p.oid,'EXECUTE')
        AND (r.rolname IN ('anon','authenticated','service_role','authenticator')
          OR (NOT r.rolsuper AND NOT pg_has_role(r.oid,p.proowner,'USAGE')))) AS unexpected
    FROM unnest($1::text[]) input(signature) JOIN pg_proc p ON p.oid=to_regprocedure(input.signature)
    ORDER BY input.signature`,[expected.map(f=>f.signature),plan.target.role]);
  if(rows.length!==7||new Set(rows.map(r=>r.signature)).size!==7)fail();
  for(const f of expected){
    const actual=rows.find(r=>r.signature===f.signature);
    if(!actual||actual.owner!==f.owner||actual.definer!==true||actual.type!==f.returnType
      ||actual.hash!==f.definitionSha256||!isDeepStrictEqual(actual.names,f.names)
      ||!isDeepStrictEqual(actual.settings,f.settings)||actual.executable!==true||actual.unexpected!==false
      ||!Array.isArray(actual.acl)||!isDeepStrictEqual(actual.acl.map(a=>a.role).sort(),[f.owner,plan.target.role].sort())
      ||actual.acl.some(a=>a.privilege!=='EXECUTE'||typeof a.grantable!=='boolean'||(a.role!==f.owner&&a.grantable)))fail();
  }
}
