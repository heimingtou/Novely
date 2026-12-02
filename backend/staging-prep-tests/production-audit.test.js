import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {
  productionAdminComplete,stagingCandidateComplete,transaction,TRANSITION_TABLES,
  REQUIRED_INTEGRITY_METRICS,STAGING_ADMISSION_SESSION,socialAuditEvidence,sourceProvenance,
} from './production-audit.pg17.mjs';
import {stagingPlan} from '../src/database/verify-social-staging.js';

// Entirely synthetic receipts and clients: importing the runner must not run main.
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const prod={ref:'sctbtzvlzrhrhqveceln',host:'aws-0-ap-southeast-2.pooler.supabase.com'};
const stage={ref:'bcttdqldlvqtmepxhxwz',host:'aws-1-ap-northeast-1.pooler.supabase.com'};
const now='2026-12-02T00:00:00.000Z';
const ca='700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7';
const seal=metadata=>{
  delete metadata.metadataFingerprint;
  metadata.metadataFingerprint=hash(metadata);
  return metadata;
};
function envelope(target,role='postgres'){
  return {status:'PASS',target:{projectRef:target.ref,host:target.host,port:5432,database:'postgres',role,caSha256:ca},
    identity:{database:'postgres',role,version:170012,project_ref:null,read_only:true},
    tls:{encrypted:true,authorized:true},transaction:'READ ONLY',statementTimeoutMs:60000,
    auditWindow:{startedAt:now,completedAt:'2026-12-02T00:01:00.000Z'}};
}
function metadata(){
  return seal({counts:{tables:21,indexes:70,triggers:14,public_functions:0,policies:0,sequences:10,
    invalid_indexes:0,unvalidated_constraints:0,event_triggers:0},
  schemaFingerprints:{...stagingPlan.schemaHashes,functions:hash('functions'),policies:hash('policies')},
  relations:TRANSITION_TABLES.map(relname=>({relname,relkind:'r',owner:'postgres',relrowsecurity:true,
    relforcerowsecurity:false,can_select:false,can_insert:false,can_update:false,can_delete:false,extra_privileges:false,sequence_rights:false})),
  columnRights:[],policies:[],functions:[],allRoleMemberships:[],columnAcls:[],defaultPrivileges:[],eventTriggers:[],
  databaseAcls:[{datname:'postgres',owner:'postgres',grantee:'PUBLIC',privilege_type:'CONNECT',is_grantable:false}],
  relationAcls:[{schema_name:'public',object_name:'genres',relkind:'r',owner:'postgres',grantee:'postgres',privilege_type:'SELECT',is_grantable:true}],
  schemas:[{nspname:'public',owner:'postgres',runtime_usage:true,runtime_create:false,public_create:false}],
  rolesWithPublicCreate:[{rolname:'postgres',rolsuper:false,rolcreatedb:true,rolcreaterole:true,rolreplication:false,rolbypassrls:false,rolinherit:true,public_create:true}],
  constraintTypes:[{contype:'p',count:21,unvalidated:0}],
  schemaTrust:{public_create:false,unsafe_path:false,runtime_exists:true}});
}
function storage(){
  return {status:'PASS',buckets:['avatars','covers'].map(name=>({name,public:true,file_size_limit:2097152,
    allowed_mime_types:['image/png'],object_count:0})),policies:[],
  rls:['buckets','objects'].map(relname=>({relname,owner:'supabase_storage_admin',relrowsecurity:true,relforcerowsecurity:false})),
  effectiveRights:['anon','authenticated','service_role','postgres','supabase_admin'].map(rolname=>({rolname,
    buckets_select:true,buckets_insert:false,objects_select:true,objects_insert:false,objects_update:false,objects_delete:false}))};
}
function data(){
  return {metadata:metadata(),rowCountsAndFingerprints:Object.fromEntries(TRANSITION_TABLES.map(name=>[name,{rows:'0',fingerprint:hash(name)}])),
    dataIntegrity:{integrity:Object.fromEntries(REQUIRED_INTEGRITY_METRICS.map(key=>[key,0])),missingStatistics:[],
      novelViewRollup:{statistics_rows:0,equal:0,lifetime_greater:0,daily_greater:0,first_daily_date:null,last_daily_date:null}},
    storage:storage()};
}
function production(){
  const result={...envelope(prod),...data(),tableSet:{count:21,matchesExpected:true,names:[...TRANSITION_TABLES]}};
  result.socialAudit=socialAuditEvidence(result.metadata,'OBSERVED_NOT_CANDIDATE');
  return result;
}
function staging(){
  const candidate={...data(),socialFunctionAndTrustAudit:'PASS',tableSetCount:21,tableNames:[...TRANSITION_TABLES],
    schemaHashes:Object.fromEntries(Object.entries(stagingPlan.schemaHashes).map(([key,actual])=>[key,{actual,matchesCandidate:true}])),
    runtimeAdmission:{...envelope(stage,'novely_auth_staging'),verifier:'verifySocialStaging',statementTimeoutMs:15000}};
  candidate.counts={...candidate.metadata.counts,runtime_column_grants:156,runtime_delete_grants:13};
  candidate.socialAudit=socialAuditEvidence(candidate.metadata,'PASS');
  return {...envelope(stage),candidate};
}
const cases=[['Production',production,productionAdminComplete,result=>result],
  ['Staging',staging,stagingCandidateComplete,result=>result.candidate]];
function remove(object,path){
  const keys=path.split('.');
  const parent=keys.slice(0,-1).reduce((value,key)=>value[key],object);
  delete parent[keys.at(-1)];
}

for(const [name,build,complete,payload] of cases){
  test(`${name}: complete synthetic receipt; completeness is not activation approval`,()=>assert.equal(complete(build()),true));
  for(const path of ['target','target.projectRef','target.host','target.port','target.caSha256','identity','identity.role',
    'identity.database','identity.version','identity.project_ref','identity.read_only','tls','tls.authorized','tls.encrypted',
    'transaction','auditWindow','auditWindow.startedAt','auditWindow.completedAt','statementTimeoutMs']){
    test(`${name}: missing ${path} fails closed`,()=>{const r=build();remove(r,path);assert.equal(complete(r),false);});
  }
  for(const path of ['metadata','metadata.counts','metadata.schemaFingerprints','metadata.metadataFingerprint',
    'metadata.schemaTrust','metadata.relations','metadata.functions','metadata.allRoleMemberships','metadata.defaultPrivileges',
    'metadata.databaseAcls','metadata.columnAcls','metadata.relationAcls','metadata.schemas','metadata.constraintTypes',
    'metadata.rolesWithPublicCreate','metadata.eventTriggers','dataIntegrity','dataIntegrity.integrity','dataIntegrity.missingStatistics',
    'dataIntegrity.novelViewRollup','rowCountsAndFingerprints','storage','storage.buckets','storage.policies',
    'storage.rls','storage.effectiveRights','socialAudit','socialAudit.functionsFingerprint','socialAudit.trustFingerprint']){
    test(`${name}: missing ${path} fails closed`,()=>{const r=build();remove(payload(r),path);assert.equal(complete(r),false);});
  }
  for(const key of REQUIRED_INTEGRITY_METRICS){
    test(`${name}: missing integrity ${key} fails closed`,()=>{
      const r=build();delete payload(r).dataIntegrity.integrity[key];assert.equal(complete(r),false);
    });
  }
  test(`${name}: wrong identity, TLS and malformed required values fail closed`,()=>{
    for(const mutate of [r=>r.target.projectRef=prod.ref===r.target.projectRef?stage.ref:prod.ref,
      r=>r.target.role='other',r=>r.identity.version=180001,r=>r.identity.project_ref='wrong',r=>r.tls.authorized=false,
      r=>r.identity.read_only=false,r=>r.transaction='READ WRITE',r=>r.auditWindow.startedAt='invalid',
      r=>payload(r).rowCountsAndFingerprints.users.rows='-1',r=>payload(r).rowCountsAndFingerprints.users.fingerprint='x',
      r=>payload(r).dataIntegrity.integrity.missing_statistics=null,r=>payload(r).storage.effectiveRights=[],
      r=>delete payload(r).storage.buckets[0].object_count,r=>delete payload(r).storage.rls[0].relrowsecurity,
      r=>delete payload(r).storage.effectiveRights[0].objects_insert]){
      const r=build();mutate(r);assert.equal(complete(r),false);
    }
  });
  test(`${name}: metadata fields cannot be omitted by recomputing its envelope hash`,()=>{
    for(const key of ['counts','schemaFingerprints','schemas','relations','databaseAcls','rolesWithPublicCreate','schemaTrust']){
      const r=build();delete payload(r).metadata[key];seal(payload(r).metadata);assert.equal(complete(r),false);
    }
  });
  test(`${name}: nonzero legacy anomalies are complete evidence`,()=>{
    const r=build(),d=payload(r);
    d.rowCountsAndFingerprints.novels.rows='62';
    d.rowCountsAndFingerprints.interact_novel.rows='60';
    d.rowCountsAndFingerprints.bookshelves.rows='642';
    d.dataIntegrity.integrity.reading_status_null=642;
    d.dataIntegrity.integrity.missing_statistics=2;
    d.dataIntegrity.missingStatistics=[{published:true,status:'ongoing',count:2,created_since_be024:1}];
    d.dataIntegrity.integrity.novel_daily_view_counter_mismatches=51;
    d.dataIntegrity.novelViewRollup={statistics_rows:60,equal:9,lifetime_greater:51,daily_greater:0,
      first_daily_date:'2026-10-24',last_daily_date:'2026-11-22'};
    assert.equal(complete(r),true);
  });
  test(`${name}: wrong table set or missing per-table evidence fails closed`,()=>{
    const r=build();delete payload(r).rowCountsAndFingerprints.users;assert.equal(complete(r),false);
    const s=build();(name==='Production'?s.tableSet.names:s.candidate.tableNames)[0]='unexpected';assert.equal(complete(s),false);
  });
  test(`${name}: malformed nested rows fail closed without throwing`,()=>{
    for(const mutate of [d=>d.storage.buckets=[null],d=>d.storage.rls=[null],d=>d.storage.effectiveRights=[null],
      d=>{d.metadata.relations=[null];seal(d.metadata);},d=>{d.metadata.schemas=[null];seal(d.metadata);},
      d=>d.dataIntegrity.missingStatistics=[null]]){
      const r=build();mutate(payload(r));assert.equal(complete(r),false);
    }
  });
}

for(const path of ['runtimeAdmission','runtimeAdmission.identity','runtimeAdmission.tls','runtimeAdmission.target',
  'runtimeAdmission.verifier','runtimeAdmission.auditWindow','runtimeAdmission.statementTimeoutMs',
  'socialFunctionAndTrustAudit','schemaHashes','schemaHashes.columns.actual','counts.runtime_column_grants','counts.runtime_delete_grants']){
  test(`Staging: missing ${path} cannot be replaced by status PASS`,()=>{
    const r=staging();remove(r.candidate,path);assert.equal(stagingCandidateComplete(r),false);
  });
}
test('Staging: stale/skipped/rejected runtime admission and false schema matches fail',()=>{
  for(const mutate of [c=>c.runtimeAdmission.status='SKIPPED_NO_CONNECTION_BUDGET',c=>c.runtimeAdmission.verifier='other',
    c=>c.runtimeAdmission.auditWindow.startedAt='2026-12-01T00:00:00Z',c=>c.runtimeAdmission.statementTimeoutMs=30000,
    c=>c.schemaHashes.columns.actual=hash('wrong'),c=>c.socialFunctionAndTrustAudit='REJECTED',
    c=>{c.metadata.schemaTrust.unsafe_path=true;seal(c.metadata);c.socialAudit=socialAuditEvidence(c.metadata,'PASS');}]){
    const r=staging();mutate(r.candidate);assert.equal(stagingCandidateComplete(r),false);
  }
});

function fakeClient({encrypted=true,authorized=true,identity,connectError=false}={}){
  const calls=[];
  return {calls,connection:{stream:{encrypted,authorized}},ended:false,
    async connect(){if(connectError)throw Object.assign(Error('synthetic'),{code:'53300'});},
    async query(sql){calls.push(sql);return {rows:[identity??{database:'postgres',role:'novely_auth_staging',version:170012,project_ref:null,read_only:true}]};},
    async end(){this.ended=true;}};
}
test('admission session uses 15000ms in READ ONLY and always ROLLBACK',async()=>{
  const client=fakeClient();
  const result=await transaction(client,{stage:'test',...STAGING_ADMISSION_SESSION},async()=>({verifier:'synthetic offline callback'}));
  assert.equal(result.status,'PASS');assert.equal(result.statementTimeoutMs,15000);
  assert.deepEqual(client.calls.filter(sql=>/^(BEGIN|SET|ROLLBACK)/.test(sql)),[
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',"SET LOCAL statement_timeout='15000ms'",'ROLLBACK']);
  assert.equal(client.ended,true);
  const source=readFileSync(new URL('./production-audit.pg17.mjs',import.meta.url),'utf8');
  assert.match(source,/stage:'staging_runtime_admission',\s*\.\.\.STAGING_ADMISSION_SESSION/);
  assert.match(source,/await verifySocialStaging\(runtime,config\)/);
});
test('transaction blocks unverified TLS, identity failures, work failure and cleans connect failures',async()=>{
  for(const options of [{authorized:false},{encrypted:false},{identity:{database:'other'}},{connectError:true}]){
    const client=fakeClient(options);
    const r=await transaction(client,{stage:'test',...STAGING_ADMISSION_SESSION},async()=>assert.fail('must not reach work'));
    assert.equal(r.status,'BLOCKED');assert.equal(client.ended,true);
    if(options.authorized===false||options.encrypted===false)assert.equal(client.calls.some(sql=>sql.startsWith('BEGIN')),false);
  }
  const client=fakeClient();
  const r=await transaction(client,{stage:'test',...STAGING_ADMISSION_SESSION},async()=>{throw Error('must not log sensitive payload');});
  assert.equal(r.status,'BLOCKED');assert.equal(client.calls.at(-1),'ROLLBACK');assert.equal(client.ended,true);
  assert.doesNotMatch(JSON.stringify(r),/sensitive/);
});
test('work payload cannot forge verified identity/TLS/window',async()=>{
  const r=await transaction(fakeClient(),{stage:'test',...STAGING_ADMISSION_SESSION},async()=>({identity:null,tls:null,auditWindow:null,status:'forged'}));
  assert.equal(r.status,'PASS');assert.equal(r.identity.role,'novely_auth_staging');assert.equal(r.tls.authorized,true);
  assert.ok(r.auditWindow.startedAt);
});
test('provenance identifies current source bytes, not historical execution',()=>{
  const p=sourceProvenance();assert.match(p.sourceGitSha,/^[a-f0-9]{40}$/);assert.match(p.runnerSha256,/^[a-f0-9]{64}$/);
  assert.ok(p.runnerGitStatus);assert.equal(p.receiptPath,null);assert.ok(p.limitation);
});
