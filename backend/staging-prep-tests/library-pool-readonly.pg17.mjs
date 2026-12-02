// BE06.5c opt-in: SELECT/READ ONLY transactions only, no Social apply or env writes.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import pg from 'pg';
import {loadStaging,openStagingAdmin} from '../../tests/helpers/library-staging-env.mjs';
import {verifyLibraryStaging} from '../src/database/verify-library-staging.js';
import {createAdmittedPool,bindAdmission,ACQUISITION_MAX_WAIT_MS} from '../src/database/admitted-pool.js';
import {createHealthRepository} from '../src/modules/health/health.repository.js';
assert.equal(process.env.NOVELY_LIBRARY_POOL_PROBE_APPROVED,'bcttdqldlvqtmepxhxwz');
const s=loadStaging(),dir='backend/.local/pool-repair';mkdirSync(dir,{recursive:true});
const receipt={projectRef:s.config.expectedIdentity.projectRef,readOnly:true,profile:s.environment.DATABASE_PROFILE,checks:[],trace:[],passed:false};
let phase='connect',prisma,admin;const record=(event,extra={})=>receipt.trace.push({phase,event,time:Date.now(),...extra});
const save=()=>writeFileSync(dir+'/pg17-readonly.json',JSON.stringify(receipt,null,2));save();
const state=createAdmittedPool(pg.Pool,s.config.pool,async c=>{const start=Date.now();try{await verifyLibraryStaging(c,s.config);record('admission-pass',{durationMs:Date.now()-start,backendPid:c.processID});}catch(error){record('admission-fail',{code:error.code??null});throw error;}});
for(const event of ['connect','acquire','remove','release','error'])state.pool.on(event,(...args)=>record(event,{backendPid:(['release','error'].includes(event)?args[1]:args[0])?.processID,code:['release','error'].includes(event)?args[0]?.code??null:null,total:state.pool.totalCount,idle:state.pool.idleCount}));
async function fingerprint(){const data={};await admin.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');try{for(const table of (await admin.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename)){assert.match(table,/^[a-z_]+$/);data[table]=(await admin.query(`SELECT count(*)::int count,md5(COALESCE(string_agg(md5(row_to_json(t)::text),'' ORDER BY md5(row_to_json(t)::text)),'')) hash FROM public.${table} t`)).rows[0];}assert.equal(Object.keys(data).length,21);}finally{await admin.query('ROLLBACK');}return data;}
async function metadata(){return (await admin.query(readFileSync('backend/scripts/sql/catalog-snapshot.sql','utf8'))).rows[0].catalog;}
const check=async(name,work)=>{phase=name;await work();receipt.checks.push(name);save();console.log('PASS '+name);};
try{
 admin=await openStagingAdmin(s);receipt.before=await fingerprint();const beforeMeta=await metadata();
 await check('cold full Library admission, one pool five LOGIN sockets',async()=>{await state.initialize();assert.equal(state.pool.totalCount,5);assert.equal(state.ready(),true);assert.equal((await admin.query("SELECT count(*)::int n FROM pg_stat_activity WHERE usename='novely_auth_staging'")).rows[0].n,5);});
 prisma=new PrismaClient({adapter:new PrismaPg(state.pool,{schema:'public',disposeExternalPool:false}),log:[],transactionOptions:{maxWait:ACQUISITION_MAX_WAIT_MS,timeout:5000}});bindAdmission(prisma,state);
 const get=async()=>{if(!state.ready())await state.initialize();return prisma;};
 const read=async()=>{const client=await get();return client.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;return tx.$queryRaw`SELECT 1::int AS n`;});};
 await check('five concurrent read-only transactions and idle retention',async()=>{assert.ok((await Promise.all(Array.from({length:5},read))).every(r=>r[0].n===1));await new Promise(r=>setTimeout(r,10500));assert.equal(state.pool.totalCount,5);assert.ok((await Promise.all(Array.from({length:5},read))).every(r=>r[0].n===1));});
 await check('rollback SQL exceptions retain sockets, raw pool errors remove then repair',async()=>{
  for(let i=0;i<3;i++){
   const prior=state.pool.totalCount;
   try{await prisma.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;await tx.$queryRaw`SELECT 1/0`;});assert.fail('Expected SQL exception');}
   catch(error){assert.notEqual(error.name,'AssertionError');assert.equal(error.meta?.driverAdapterError?.cause?.originalCode??error.meta?.code,'22012');record('transaction-rollback',{prismaCode:error.code,sqlState:'22012'});}
   assert.equal(state.pool.totalCount,prior);assert.equal(state.ready(),true);
   await assert.rejects(()=>state.pool.query('SELECT 1/0'),e=>e.code==='22012');assert.equal(state.ready(),false);
   const health=createHealthRepository({getClient:async()=>prisma});assert.equal(await health.checkConnection(),false);
   const start=Date.now();await state.initialize();record('repair-pass',{durationMs:Date.now()-start});assert.equal(state.ready(),true);assert.equal(await health.checkConnection(),true);
   assert.ok((await Promise.all(Array.from({length:5},read))).every(r=>r[0].n===1));
  }
 });
 await check('repair does not hold healthy transaction leases',async()=>{const busy=await state.pool.connect();try{await busy.query('BEGIN READ ONLY');const c=await state.pool.connect();c.release(Error('Probe controlled socket replacement'));const repair=state.initialize();await new Promise(r=>setTimeout(r,100));assert.equal((await busy.query('SELECT 1::int n')).rows[0].n,1);assert.equal((await state.pool.query('SELECT 1::int n')).rows[0].n,1);await repair;assert.equal(state.ready(),true);}finally{await busy.query('ROLLBACK');busy.release();}});
 await check('data and security metadata unchanged',async()=>{assert.deepEqual(await fingerprint(),receipt.before);assert.deepEqual(await metadata(),beforeMeta);receipt.fingerprintMatch='21/21';});
 receipt.passed=true;
}catch(error){receipt.failure={phase,name:error.name,code:error.code??null,prismaCode:/^P\d{4}$/.test(error.code)?error.code:null,sqlState:error.meta?.driverAdapterError?.cause?.originalCode??null,reason:error.name==='AssertionError'?error.message.slice(0,1000):'Read-only probe failed'};process.exitCode=1;}
finally{await prisma?.$disconnect();await state.pool.end();await admin?.end();receipt.connectionsClosed=true;save();console.log(JSON.stringify({passed:receipt.passed,checks:receipt.checks.length,connectionsClosed:true}));}
