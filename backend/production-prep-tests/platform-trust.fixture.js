import {createHash} from 'node:crypto';
import {productionPlatformIdentitySha256} from '../src/database/production-platform-trust.js';
import {OWNER_REVIEW_LIMITATIONS,OWNER_REVIEW_SCOPES} from '../src/database/production-approval.js';
const digest=value=>createHash('sha256').update(value).digest('hex');
export function platformFixture({baseline=false}={}){
  const role=(rolname,extra={})=>({rolname,rolsuper:false,rolinherit:false,rolcanlogin:false,
    rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolbypassrls:false,rolconnlimit:-1,
    rolvaliduntil:null,public_create:false,database_owner:false,...extra});
  const roles=[role('postgres',{rolinherit:true,rolcanlogin:true,rolcreaterole:true,rolbypassrls:true,public_create:true,database_owner:true}),
    role('supabase_admin',{rolsuper:true,rolcanlogin:true,public_create:true}),role('pg_database_owner',{public_create:true}),
    role('cli_login_postgres',{rolcanlogin:true,rolvaliduntil:'2026-01-01 00:00:00+00'}),
    ...['anon','authenticated','service_role','authenticator','novely_backend'].map(n=>role(n)),
    ...(!baseline?[role('novely_runtime_prod',{rolcanlogin:true,rolconnlimit:2})]:[])];
  const capabilities=[];
  for(const r of roles)for(const t of roles)if(r!==t)capabilities.push({source:r.rolname,target:t.rolname,
    inherit:r.rolsuper,set_role:r.rolsuper,admin:r.rolsuper});
  const cap=(a,b)=>capabilities.find(c=>c.source===a&&c.target===b);
  cap('cli_login_postgres','postgres').set_role=true;
  cap('cli_login_postgres','pg_database_owner').set_role=true;
  cap('postgres','pg_database_owner').set_role=true;
  if(!baseline)cap('postgres','novely_runtime_prod').admin=true;
  return {roles,capabilities,memberships:[{role:'postgres',member:'cli_login_postgres',grantor:'supabase_admin',
    admin_option:false,inherit_option:false,set_option:true},...(!baseline?[{role:'novely_runtime_prod',member:'postgres',
    grantor:'supabase_admin',admin_option:true,inherit_option:false,set_option:false}]:[])],
    schema:{owner:'pg_database_owner',public_create:false},roleSecuritySettings:[],cliOwnership:[]};
}
export function platformReview(snapshot){
  return {status:'APPROVED_INDEPENDENT_REVIEW',projectRef:'sctbtzvlzrhrhqveceln',
    evidenceReceiptSha256:digest('synthetic review receipt'),sourceGitSha:'a'.repeat(40),
    identitySha256:productionPlatformIdentitySha256(snapshot)};
}
export function ownerReview(candidateBindingSha256='b'.repeat(64)){
  return {status:'APPROVED_OWNER_REVIEW',authority:'project-owner',reviewer:null,independentReview:false,
    projectRef:'sctbtzvlzrhrhqveceln',sourceGitSha:'a'.repeat(40),receiptSha256:digest('synthetic owner receipt'),
    candidateBindingSha256,provenance:{kind:'authorized-user-in-session',recordedAt:'2026-12-02T00:00:00.000Z',
      authorizationSha256:digest('SYNTHETIC OWNER INSTRUCTION, NOT AN ACTUAL APPROVAL')},
    acceptedLimitations:[...OWNER_REVIEW_LIMITATIONS],scopes:[...OWNER_REVIEW_SCOPES]};
}
