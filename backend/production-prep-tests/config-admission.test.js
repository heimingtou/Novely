import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {rootCertificates} from 'node:tls';
import {parseDatabaseConfig} from '../src/config/database.js';
import {loadConfig} from '../src/config/env.js';
import {PRODUCTION_PROFILE,PRODUCTION_TARGET as target,PRODUCTION_WEB_ORIGIN} from '../src/config/production.js';
import {productionPlan,assertProductionPlan,verifyProductionConnection} from '../src/database/verify-production.js';
import {createSupabaseAvatarStorage} from '../src/modules/users/supabase-avatar-storage.js';
import {createSupabaseCoverStorage,COVER_MAX_BYTES} from '../src/modules/novels/cover-storage.js';
import {createSessionTokens} from '../src/modules/auth/token.js';

const ca=JSON.parse(readFileSync(new URL('./public-ca.fixture.json',import.meta.url))).pem;
const key='sb_secret_'+'synthetic_test_only_'.repeat(3);
const secret='synthetic_auth_secret_not_a_credential_'.repeat(2);
const env={NODE_ENV:'production',DATABASE_PROFILE:PRODUCTION_PROFILE,
  DATABASE_URL:`postgresql://${target.role}.${target.projectRef}:synthetic@${target.host}:5432/postgres?schema=public`,
  SUPABASE_PROJECT_REF:target.projectRef,SUPABASE_DB_HOST:target.host,SUPABASE_DB_ROLE:target.role,
  DATABASE_CA_FILE:resolve('public-ca-fixture.pem'),CORS_ORIGINS:PRODUCTION_WEB_ORIGIN,AUTH_SECRET:secret,
  SUPABASE_STORAGE_PROJECT_REF:target.projectRef,SUPABASE_STORAGE_URL:`https://${target.projectRef}.supabase.co`,SUPABASE_STORAGE_SECRET_KEY:key,
  SUPABASE_COVER_STORAGE_PROJECT_REF:target.projectRef,SUPABASE_COVER_STORAGE_URL:`https://${target.projectRef}.supabase.co`,SUPABASE_COVER_STORAGE_SECRET_KEY:key};
const parse=changes=>parseDatabaseConfig({...env,...changes},{readCa:()=>ca});

test('Production uses dedicated strict target/CA/transition client and Render pool1 and unchanged timeout budgets',()=>{
  const c=parse();assert.equal(c.client,'transition');assert.equal(c.expectedIdentity.role,'novely_runtime_prod');
  assert.equal(c.pool.ssl.rejectUnauthorized,true);assert.equal(c.pool.ssl.servername,target.host);
  assert.equal(c.pool.max,1);assert.equal(c.pool.min,1);assert.equal(c.pool.connectionTimeoutMillis,5000);
  assert.equal(c.pool.statement_timeout,15000);assert.match(c.pool.options,/search_path=pg_catalog,public,pg_temp/);
  assert.match(c.pool.options,/read_only=off/);assert.equal(loadConfig(env).socialEnabled,true);assert.equal(loadConfig(env).libraryPrivacy,true);
  assert.equal(createHash('sha256').update(ca).digest('hex'),target.caSha256);
  const source=readFileSync('backend/src/database/prisma.js','utf8');assert.match(source,/'supabase-social-production': verifyProductionConnection/);
  assert.match(source,/createAdmittedPool\(pg.Pool/);assert.match(source,/maxWait: ACQUISITION_MAX_WAIT_MS, timeout: 5_000/);
});
for(const [name,change] of Object.entries({project:{SUPABASE_PROJECT_REF:'bcttdqldlvqtmepxhxwz'},role:{SUPABASE_DB_ROLE:'novely_backend'},
  admin:{SUPABASE_DB_ROLE:'postgres'},host:{SUPABASE_DB_HOST:'attacker.invalid'},tls:{NODE_TLS_REJECT_UNAUTHORIZED:'0'},
  transactionPooler:{DATABASE_URL:env.DATABASE_URL.replace(':5432',':6543')},
  direct:{DATABASE_URL:env.DATABASE_URL.replace(target.host,`db.${target.projectRef}.supabase.co`),SUPABASE_DB_HOST:`db.${target.projectRef}.supabase.co`},
  sslQuery:{DATABASE_URL:env.DATABASE_URL+'&sslmode=disable'},wrongUsername:{DATABASE_URL:env.DATABASE_URL.replace(target.role,'novely_backend')}})){
  test(`Production database rejects ${name}`,()=>assert.throws(()=>parse(change)));
}
test('Production rejects another valid CA; old Foundation stays read-only',()=>{
  assert.throws(()=>parseDatabaseConfig(env,{readCa:()=>rootCertificates[0]}));
  const old=parseDatabaseConfig({...env,DATABASE_PROFILE:'supabase'},{readCa:()=>ca});assert.match(old.pool.options,/read_only=on/);
  for(const mode of ['supabase-auth-staging','supabase-novel-staging','supabase-library-staging','supabase-social-staging'])assert.throws(()=>parse({DATABASE_PROFILE:mode}));
});
for(const [name,change] of Object.entries({development:{NODE_ENV:'development'},wildcard:{CORS_ORIGINS:'*'},extraOrigin:{CORS_ORIGINS:PRODUCTION_WEB_ORIGIN+',http://localhost:3000'},
  noSecret:{AUTH_SECRET:''},missingStorage:{SUPABASE_STORAGE_SECRET_KEY:''},wrongStorage:{SUPABASE_COVER_STORAGE_PROJECT_REF:'bcttdqldlvqtmepxhxwz'},
  oldDelete:{SUPABASE_STORAGE_DELETE_OLD:'exclusive-writers'}})){
  test(`Production HTTP config rejects ${name}`,()=>assert.throws(()=>loadConfig({...env,...change})));
}
test('Production approval contract remains fail closed before connecting/querying without a receipt',async()=>{
  const pending=structuredClone(productionPlan);pending.review={status:'PENDING_OWNER_REVIEW'};
  assert.throws(()=>assertProductionPlan(pending),/review pending/);
  await assert.rejects(()=>verifyProductionConnection({query(){assert.fail('must not query');}},parse(),{plan:pending}),/review pending/);
});
test('Production approval contract binds reviewed artifact inventory without accepting live hashes',()=>{
  const old=JSON.parse(readFileSync('backend/src/database/staging-social-plan.json'));
  assert.deepEqual(productionPlan.columns,old.columns);assert.deepEqual(productionPlan.deleteTables,old.deleteTables);
  assert.equal(Object.values(productionPlan.columns).flatMap(table=>Object.values(table)).flat().length,156);
  assert.equal(productionPlan.reviewedPublicFunctions.length,15);assert.equal(productionPlan.socialFunctions.length,4);
  assert.equal(productionPlan.reviewedPublicFunctions.some(f=>f.name==='rls_auto_enable'),false);
  const policies=JSON.parse(readFileSync('backend/src/database/production-policies.json'));
  assert.equal(policies.length,45);assert.equal(policies.filter(p=>p.roles.includes(target.role)).length,44);
  for(const table of ['bookshelves','reading_progress']){
    const reads=policies.filter(p=>p.tablename===table&&p.cmd==='SELECT');assert.equal(reads.length,1);assert.match(reads[0].qual,/user_id.*novely.actor_id/s);
  }
  assert.equal(productionPlan.columns.genres.SELECT.includes('description'),false);
  assert.equal(productionPlan.columns.users.UPDATE.includes('role'),false);assert.equal(productionPlan.columns.novels.INSERT,undefined);
  // Historical PC02.3A inventory alone is not approval. Current owner receipt
  // explicitly binds the source-derived candidate; historical hashes stay intact.
  const candidate=JSON.parse(readFileSync('database/proposals/pc02-3a-candidate-review.json','utf8'));
  assert.equal(candidate.status,'PENDING_INDEPENDENT_REVIEW');assert.equal(candidate.notForRuntime,true);
  assert.equal(candidate.activationEligible,false);
  assert.deepEqual(Object.keys(candidate.artifacts).sort(),Object.keys(productionPlan.sqlSha256).sort());
  const changed=[];
  for(const [path,expected] of Object.entries(productionPlan.sqlSha256)){
    const actual=createHash('sha256').update(readFileSync(path)).digest('hex');
    assert.equal(candidate.artifacts[path].candidateSha256,expected,path);
    assert.equal(candidate.artifacts[path].candidateSha256,actual,path);
    if(actual!==candidate.artifacts[path].reviewedBaselineSha256)changed.push(path);
  }
  assert.deepEqual(changed.sort(),['database/proposals/pc02-production-access.sql','database/proposals/pc02-production-recovery.sql',
    'backend/scripts/sql/production-preserved-security.sql'].sort());
  const sql=readFileSync('database/proposals/pc02-production-access.sql','utf8');
  assert.match(sql,/CREATE ROLE novely_runtime_prod NOLOGIN NOINHERIT NOSUPERUSER/);
  assert.equal((sql.match(/CREATE FUNCTION public\./g)??[]).length,7);
  assert.equal((sql.match(/CREATE POLICY /g)??[]).length,44);
  for(const code of [sql,readFileSync('database/proposals/pc02-production-recovery.sql','utf8')]){
    const statements=code.split('\n').filter(line=>!line.trim().startsWith('--')).join('\n');
    assert.doesNotMatch(statements,/\bCOMMIT\s*;|DROP OWNED|\bCASCADE\b|ALTER DEFAULT PRIVILEGES|ALTER TABLE/i);
  }
});
test('review gates cannot be bypassed with a status string or missing mandatory baseline',()=>{
  for(const change of [{review:{status:'APPROVED_INDEPENDENT_REVIEW'}},{...productionPlan,review:{...productionPlan.review,status:'APPROVED_INDEPENDENT_REVIEW',reviewer:'test reviewer',receiptSha256:'a'.repeat(64)}}]){
    assert.throws(()=>assertProductionPlan({...productionPlan,...change}),/review pending/);
  }
});

test('Production Storage uses mocked HTTP only; old modes still deny Production',async()=>{
  const settings={mode:PRODUCTION_PROFILE,projectRef:target.projectRef,url:`https://${target.projectRef}.supabase.co`,secretKey:key};
  const calls=[];const fetchImpl=async(url,options)=>{calls.push({url,options});return new Response('',{status:200});};
  const png=new Uint8Array([137,80,78,71,13,10,26,10]);
  for(const [bucket,factory] of [['avatars',createSupabaseAvatarStorage],['covers',createSupabaseCoverStorage]]){
    assert.throws(()=>factory({...settings,mode:undefined},{fetchImpl}));
    assert.throws(()=>factory({...settings,projectRef:'bcttdqldlvqtmepxhxwz'},{fetchImpl}));
    const storage=factory(settings,{fetchImpl}),objectKey='1/00000000-0000-4000-8000-000000000001.png';
    assert.equal(storage.deleteOldAfterCommit,false);
    const url=await storage.upload({bucket,key:objectKey,bytes:png,contentType:'image/png'});
    assert.equal(url,`${settings.url}/storage/v1/object/public/${bucket}/${objectKey}`);
    const before=calls.length;await storage.removeOwned(url,2);await storage.removeOwned(url+'?x=1',1);assert.equal(calls.length,before);
    await storage.removeOwned(url,1);assert.equal(calls.at(-1).options.method,'DELETE');
    assert.equal(calls.at(-1).options.redirect,'error');assert.equal(calls.at(-1).options.headers.apikey,key);
    await assert.rejects(storage.upload({bucket,key:objectKey,bytes:png,contentType:'image/jpeg'}));
    const limit=bucket==='covers'?COVER_MAX_BYTES:2097152;
    const over=new Uint8Array(limit+1);over.set(png);
    await assert.rejects(storage.upload({bucket,key:objectKey,bytes:over,contentType:'image/png'}));
  }
  assert.throws(()=>createSupabaseAvatarStorage({...settings,deleteOldAfterCommit:true},{fetchImpl}));
  assert.equal(COVER_MAX_BYTES,768000);assert.equal(productionPlan.storage.buckets.covers,2097152);
});
test('Next HS256 token compatibility requires SAME AUTH_SECRET, TTL preserved',async()=>{
  const source=readFileSync('src/server/auth/token.js','utf8');
  const next=await import('data:text/javascript;base64,'+Buffer.from(source.replace('from "jose"',`from ${JSON.stringify(import.meta.resolve('jose'))}`)).toString('base64'));
  const previous=process.env.AUTH_SECRET;process.env.AUTH_SECRET=secret;
  try{
    const token=await next.signSessionToken({userId:1,role:'admin'},2592000);
    const checked=await createSessionTokens({secret}).verify(token);assert.equal(checked.userId,1);assert.equal(checked.role,undefined);
    assert.equal(await createSessionTokens({secret:secret+'different'}).verify(token),null);
    assert.equal(next.SESSION_TTL_SECONDS,86400);assert.equal(next.REMEMBER_TTL_SECONDS,2592000);
  }finally{if(previous===undefined)delete process.env.AUTH_SECRET;else process.env.AUTH_SECRET=previous;}
});


test('Production ingress is default closed, invalid values rejected and pilot is explicit',()=>{
  assert.equal(loadConfig(env).businessIngress,'closed');
  assert.equal(loadConfig({...env,PRODUCTION_BUSINESS_INGRESS:'pilot'}).businessIngress,'pilot');
  for(const value of ['open','true','*',''])assert.throws(()=>loadConfig({...env,PRODUCTION_BUSINESS_INGRESS:value}));
  assert.equal(loadConfig({NODE_ENV:'test'}).businessIngress,'open');
});


test('all Staging admission profiles retain their pool5 contract',()=>{
  const ref='bcttdqldlvqtmepxhxwz',host='aws-1-ap-northeast-1.pooler.supabase.com',role='novely_auth_staging';
  for(const mode of ['supabase-auth-staging','supabase-novel-staging','supabase-library-staging','supabase-social-staging']){
    const config=parse({DATABASE_PROFILE:mode,SUPABASE_PROJECT_REF:ref,SUPABASE_DB_HOST:host,SUPABASE_DB_ROLE:role,
      DATABASE_URL:`postgresql://${role}.${ref}:synthetic@${host}:5432/postgres?schema=public`});
    assert.equal(config.pool.max,5);assert.equal(config.pool.min,5);
  }
});
