import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {PRODUCTION_TARGET} from '../config/production.js';
import {isApprovedProductionReview} from './production-approval.js';

const runtime=PRODUCTION_TARGET.role;
const roots=['postgres','supabase_admin','pg_database_owner'];
const application=['anon','authenticated','service_role','authenticator','novely_backend',runtime];
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const reject=()=>{throw Error('Production admission rejected: platform trust');};
const roleFields=['rolname','rolsuper','rolinherit','rolcanlogin','rolcreatedb','rolcreaterole',
  'rolreplication','rolbypassrls','rolconnlimit','rolvaliduntil','public_create','database_owner'];
const edgeFields=['role','member','grantor','admin_option','inherit_option','set_option'];
const pick=(row,fields)=>Object.fromEntries(fields.map(key=>[key,row[key]]));

// One bounded metadata round trip on every new physical Production connection.
// No pg_authid/passwords, user rows, secret GUC values or platform mutations.
export const PRODUCTION_TRUST_SQL=`SELECT jsonb_build_object(
 'roles',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.rolname) FROM (
  SELECT r.rolname,r.rolsuper,r.rolinherit,r.rolcanlogin,r.rolcreatedb,r.rolcreaterole,
   r.rolreplication,r.rolbypassrls,r.rolconnlimit,r.rolvaliduntil::text,
   has_schema_privilege(r.oid,'public','CREATE') AS public_create,
   EXISTS(SELECT FROM pg_database d WHERE d.datdba=r.oid AND d.datname=current_database()) AS database_owner FROM pg_roles r) x),
 'memberships',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.member,x.role,x.grantor) FROM (
  SELECT role.rolname AS role,member.rolname AS member,grantor.rolname AS grantor,m.admin_option,m.inherit_option,m.set_option
  FROM pg_auth_members m JOIN pg_roles role ON role.oid=m.roleid JOIN pg_roles member ON member.oid=m.member
  JOIN pg_roles grantor ON grantor.oid=m.grantor) x),
 'capabilities',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.source,x.target) FROM (
  SELECT r.rolname AS source,t.rolname AS target,pg_has_role(r.oid,t.oid,'USAGE') AS inherit,
   pg_has_role(r.oid,t.oid,'SET') AS set_role,pg_has_role(r.oid,t.oid,'MEMBER WITH ADMIN OPTION') AS admin
  FROM pg_roles r CROSS JOIN pg_roles t WHERE r.oid<>t.oid) x),
 'schema',(SELECT jsonb_build_object('owner',pg_get_userbyid(n.nspowner),'public_create',
  EXISTS(SELECT FROM aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a WHERE a.grantee=0 AND a.privilege_type='CREATE'))
  FROM pg_namespace n WHERE n.nspname='public'),
 'roleSecuritySettings',(SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
  SELECT r.rolname,d.datname,
   ARRAY(SELECT v FROM unnest(s.setconfig) v WHERE lower(split_part(v,'=',1)) IN ('role','session_authorization','search_path') ORDER BY v) AS settings,
   ARRAY(SELECT split_part(v,'=',1) FROM unnest(s.setconfig) v WHERE lower(split_part(v,'=',1)) NOT IN ('role','session_authorization','search_path') ORDER BY v) AS other_setting_names
  FROM pg_db_role_setting s JOIN pg_roles r ON r.oid=s.setrole LEFT JOIN pg_database d ON d.oid=s.setdatabase
  WHERE r.rolname='cli_login_postgres') x),
 'cliOwnership',(SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
  SELECT 'relation' AS kind,n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname='cli_login_postgres'
  UNION ALL SELECT 'function',n.nspname,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE r.rolname='cli_login_postgres'
  UNION ALL SELECT 'schema',n.nspname,n.nspname FROM pg_namespace n JOIN pg_roles r ON r.oid=n.nspowner WHERE r.rolname='cli_login_postgres') x)
) AS production_trust`;

export function isRuntimeManagementEdge(edge){
  return Boolean(edge)&&isDeepStrictEqual(pick(edge,edgeFields),{role:runtime,member:'postgres',grantor:'supabase_admin',
    admin_option:true,inherit_option:false,set_option:false});
}

// This is an evidence digest, never an approval. The checked-in plan must obtain
// explicit source/evidence review before this digest can be used by admission.
export function productionPlatformIdentitySha256(snapshot){
  return hash({roles:[...roots,'cli_login_postgres'].map(name=>{
    const row=snapshot.roles.find(r=>r.rolname===name);if(!row)reject();return pick(row,roleFields);
  }),cliEdges:snapshot.memberships.filter(e=>e.member==='cli_login_postgres'||e.role==='cli_login_postgres')
    .map(e=>pick(e,edgeFields)).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))});
}

export function inspectProductionPlatformEvidence(snapshot,{phase='candidate'}={}){
  if(!snapshot||!['roles','memberships','capabilities','roleSecuritySettings','cliOwnership'].every(k=>Array.isArray(snapshot[k])))reject();
  const {roles,memberships,capabilities}=snapshot;
  if([...roles,...memberships,...capabilities,...snapshot.roleSecuritySettings].some(r=>!r||typeof r!=='object'))reject();
  const names=roles.map(r=>r.rolname),nameSet=new Set(names);
  if(names.some(n=>typeof n!=='string'||!n)||nameSet.size!==names.length
    ||roles.some(r=>roleFields.some(k=>!Object.hasOwn(r,k))||roleFields.filter(k=>!['rolname','rolconnlimit','rolvaliduntil'].includes(k)).some(k=>typeof r[k]!=='boolean')
      ||!Number.isInteger(r.rolconnlimit)||(r.rolvaliduntil!==null&&typeof r.rolvaliduntil!=='string'))
    ||memberships.some(e=>!['role','member','grantor'].every(k=>nameSet.has(e[k]))
      ||!['admin_option','inherit_option','set_option'].every(k=>typeof e[k]==='boolean')))reject();
  const pairs=new Set();
  if(capabilities.length!==roles.length*(roles.length-1))reject();
  for(const c of capabilities){
    const key=JSON.stringify([c.source,c.target]);
    if(!nameSet.has(c.source)||!nameSet.has(c.target)||c.source===c.target||pairs.has(key)
      ||!['inherit','set_role','admin'].every(k=>typeof c[k]==='boolean'))reject();
    pairs.add(key);
  }
  const cli=roles.find(r=>r.rolname==='cli_login_postgres'),owner=roles.find(r=>r.rolname==='postgres'),bootstrap=roles.find(r=>r.rolname==='supabase_admin');
  if(snapshot.schema?.public_create!==false||snapshot.schema.owner!=='pg_database_owner'
    ||!cli||!owner?.database_owner||bootstrap?.rolsuper!==true
    ||cli.rolcanlogin!==true||cli.rolinherit!==false||cli.rolconnlimit!==-1||cli.database_owner||cli.public_create
    ||typeof cli.rolvaliduntil!=='string'||!Number.isFinite(Date.parse(cli.rolvaliduntil))
    ||['rolsuper','rolcreatedb','rolcreaterole','rolreplication','rolbypassrls'].some(k=>cli[k]!==false)
    ||snapshot.roleSecuritySettings.some(r=>r.rolname==='cli_login_postgres')||snapshot.cliOwnership.length)reject();
  const cliEdges=memberships.filter(e=>e.member==='cli_login_postgres'||e.role==='cli_login_postgres');
  if(cliEdges.length!==1||!isDeepStrictEqual(pick(cliEdges[0],edgeFields),{role:'postgres',member:'cli_login_postgres',grantor:'supabase_admin',
    admin_option:false,inherit_option:false,set_option:true}))reject();
  const runtimeEdges=memberships.filter(e=>e.member===runtime||e.role===runtime);
  if(phase==='candidate'){
    if(!nameSet.has(runtime)||runtimeEdges.length!==1||!isRuntimeManagementEdge(runtimeEdges[0]))reject();
  }else if(phase!=='baseline'||nameSet.has(runtime)||runtimeEdges.length)reject();
  const trusted=new Set([...roots,'cli_login_postgres']);
  const adjacency=new Map(names.map(n=>[n,[]]));
  for(const c of capabilities)if(c.inherit||c.set_role||c.admin)adjacency.get(c.source).push(c.target);
  // ADMIN can permit self-granting SET; walk combined paths conservatively,
  // including SET -> ADMIN chains rather than checking only the last edge.
  for(const start of names.filter(n=>application.includes(n)||!trusted.has(n))){
    const seen=new Set([start]),queue=[start];
    for(let i=0;i<queue.length;i++){
      const role=queue[i];
      if(role==='cli_login_postgres'||roles.find(r=>r.rolname===role).public_create)reject();
      for(const next of adjacency.get(role))if(!seen.has(next)){seen.add(next);queue.push(next);}
    }
  }
  return {status:'STRUCTURAL_MATCH_PENDING_REVIEW',identitySha256:productionPlatformIdentitySha256(snapshot),
    roleCount:roles.length,capabilityPairs:capabilities.length};
}

export function assertProductionPlatformTrust(snapshot,review,options){
  if(!review||review.projectRef!==PRODUCTION_TARGET.projectRef
    ||(review.status==='APPROVED_OWNER_REVIEW'?!isApprovedProductionReview(review):review.status!=='APPROVED_INDEPENDENT_REVIEW')
    ||!isHash(review.evidenceReceiptSha256)||!isHash(review.identitySha256)
    ||!/^[a-f0-9]{40}$/.test(review.sourceGitSha??''))reject();
  const evidence=inspectProductionPlatformEvidence(snapshot,options);
  if(evidence.identitySha256!==review.identitySha256)reject();
  return {...evidence,status:'PASS'};
}

export async function verifyProductionPlatformTrust(client,review){
  const {rows:[row]}=await client.query(PRODUCTION_TRUST_SQL);
  return assertProductionPlatformTrust(row?.production_trust,review);
}
