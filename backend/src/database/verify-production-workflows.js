import {isDeepStrictEqual} from 'node:util';

export const BE07_FORUM_FUNCTIONS = Object.freeze([
  Object.freeze({
    name: 'novely_be07_categories',
    signature: 'public.novely_be07_categories()',
    args: '',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze([]),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_comments',
    signature: 'public.novely_be07_comments(text,bigint,text,bigint,boolean,integer,integer)',
    args: 'p_action text, p_id bigint, p_content text, p_parent bigint, p_spoiler boolean, p_page integer, p_limit integer',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_action', 'p_id', 'p_content', 'p_parent', 'p_spoiler', 'p_page', 'p_limit']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_posts',
    signature: 'public.novely_be07_posts(text,bigint,text,integer,text,text,boolean,text,text,boolean,integer,integer)',
    args: 'p_action text, p_post_id bigint, p_category_slug text, p_novel_id integer, p_title text, p_content text, p_spoiler boolean, p_sort text, p_query text, p_saved boolean, p_page integer, p_limit integer',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_action', 'p_post_id', 'p_category_slug', 'p_novel_id', 'p_title', 'p_content', 'p_spoiler', 'p_sort', 'p_query', 'p_saved', 'p_page', 'p_limit']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_reaction',
    signature: 'public.novely_be07_reaction(bigint,text,text)',
    args: 'p_post_id bigint, p_action text, p_reaction_type text',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_post_id', 'p_action', 'p_reaction_type']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_report',
    signature: 'public.novely_be07_report(bigint,text)',
    args: 'p_post_id bigint, p_reason text',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_post_id', 'p_reason']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_save',
    signature: 'public.novely_be07_save(bigint,text)',
    args: 'p_post_id bigint, p_action text',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_post_id', 'p_action']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_user_posts',
    signature: 'public.novely_be07_user_posts(integer,integer)',
    args: 'p_user_id integer, p_limit integer',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_user_id', 'p_limit']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
  Object.freeze({
    name: 'novely_be07_view',
    signature: 'public.novely_be07_view(bigint)',
    args: 'p_post_id bigint',
    owner: 'postgres',
    returnType: 'jsonb',
    names: Object.freeze(['p_post_id']),
    settings: Object.freeze(['search_path=pg_catalog, public, pg_temp']),
  }),
]);

// One real catalog snapshot replaces 21 sequential metadata round trips. Same
// owner/body/settings/arguments/direct and effective EXECUTE predicates as the
// promotion, aggregate and Social verifiers. Staging verifiers remain unchanged.
export async function verifyProductionWorkflows(client,plan,{forumEnabled=false}={}){
  const expected=[{name:'novely_be04_create_novel',signature:plan.promotion.signature,
    owner:plan.promotion.owner,returnType:'integer',definitionSha256:plan.promotion.definitionSha256,
    names:['p_title','p_slug','p_description','p_status','p_cover_url'],settings:['search_path=pg_catalog']},
    ...plan.aggregateFunctions.map(f=>({...f,signature:`public.${f.name}(integer)`,names:['p_novel_id'],settings:['search_path=pg_catalog']})),
    ...plan.socialFunctions.map(f=>({...f,settings:['search_path=pg_catalog, public, pg_temp']})),
    ...(forumEnabled?BE07_FORUM_FUNCTIONS:[])];
  const expectedCount=forumEnabled?15:7;
  const fail=()=>{throw Error('Production admission rejected: workflow-acl');};
  if(expected.length!==expectedCount||new Set(expected.map(f=>f.signature)).size!==expectedCount)fail();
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
  if(rows.length!==expectedCount||new Set(rows.map(r=>r.signature)).size!==expectedCount)fail();
  for(const f of expected){
    const actual=rows.find(r=>r.signature===f.signature);
    if(!actual||actual.owner!==f.owner||actual.definer!==true||actual.type!==f.returnType
      ||(f.definitionSha256!==undefined&&actual.hash!==f.definitionSha256)
      ||!isDeepStrictEqual(actual.names??[],f.names)
      ||!isDeepStrictEqual(actual.settings,f.settings)||actual.executable!==true||actual.unexpected!==false
      ||!Array.isArray(actual.acl)||!isDeepStrictEqual(actual.acl.map(a=>a.role).sort(),[f.owner,plan.target.role].sort())
      ||actual.acl.some(a=>a.privilege!=='EXECUTE'||typeof a.grantable!=='boolean'||(a.role!==f.owner&&a.grantable)))fail();
  }
}
