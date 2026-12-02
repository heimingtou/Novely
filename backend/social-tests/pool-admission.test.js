import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import {novelLocal} from '../novel-tests/helpers/local.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
import {createAdmittedPool,bindAdmission,acquisitionMaxWait,admissionReady,ACQUISITION_MAX_WAIT_MS} from '../src/database/admitted-pool.js';
import {createTransactionRunner} from '../src/database/transaction.js';
import {createHealthRepository} from '../src/modules/health/health.repository.js';
import {createReadinessService} from '../src/modules/health/health.service.js';
import {uncertain} from '../novel-tests/helpers/faults.js';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function fixture(){
 const e=await novelLocal();await e.enableWrites();
 for(const file of ['be05-library-access.sql','be06-social-access.sql'])await e.admin.query((await readFile('database/proposals/'+file,'utf8')).replaceAll('__NOVELY_BE05_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE05_OWNER__','postgres').replaceAll('__NOVELY_BE06_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE06_OWNER__','postgres'));
 const plan=JSON.parse(await readFile('backend/src/database/staging-social-plan.json','utf8'));
 return {...e,verify:c=>verifySocialPrivileges(c,plan.socialFunctions,e.role)};
}
test('old one-warm acquisition reproduces P2028 with real Local verifier + 2.7s admission delay', {timeout:20000},async()=>{
 const e=await fixture();let pool,prisma;
 try{
  pool=new pg.Pool({...e.runtime.options,max:5,min:1,onConnect:async c=>{await sleep(2700);await e.verify(c);}});
  const c=await pool.connect();c.release();
  prisma=new PrismaClient({adapter:new PrismaPg(pool,{schema:'public',disposeExternalPool:false}),log:[]});let callbacks=0;
  const results=await Promise.allSettled(Array.from({length:5},()=>prisma.$transaction(async tx=>{callbacks++;await tx.$queryRaw`SELECT 1`;},{maxWait:2000,timeout:5000})));
  assert.ok(results.some(r=>r.status==='rejected'&&r.reason.code==='P2028'));assert.ok(callbacks<5);
 }finally{await prisma?.$disconnect();await pool?.end();await e.close();}
});
test('admitted singleton pool capacity, replacement, readiness and no mutation replay', {timeout:80000},async t=>{
 const e=await fixture();let state,prisma,delay=2700,stall=false,admissions=0;
 try{
  state=createAdmittedPool(pg.Pool,{...e.runtime.options,max:5,idleTimeoutMillis:10000},async c=>{admissions++;await sleep(stall?7000:delay);await e.verify(c);});
  state.pool.on('error',()=>{});
  prisma=new PrismaClient({adapter:new PrismaPg(state.pool,{schema:'public',disposeExternalPool:false}),log:[],transactionOptions:{maxWait:ACQUISITION_MAX_WAIT_MS,timeout:5000}});bindAdmission(prisma,state);
  let initialization=state.initialize();
  const getClient=async()=>{await initialization;if(!state.ready())await state.initialize();return prisma;};
  const run=createTransactionRunner({getClient});
  const health=createHealthRepository({getClient:async()=>prisma});
  await t.test('cold initialization/readiness and five transactions share admitted capacity',async()=>{
   assert.equal(admissionReady(prisma),false);assert.equal(await health.checkConnection(),false);
   const ready=createReadinessService({repository:health,timeoutMs:50});assert.equal(await ready.check(),false);
   const results=await Promise.all(Array.from({length:5},()=>run(tx=>tx.$queryRaw`SELECT 1 AS n`)));
   assert.ok(results.every(r=>r[0].n===1));assert.equal(admissions,5);assert.equal(state.pool.totalCount,5);
   assert.equal(acquisitionMaxWait(prisma),12000);assert.equal(await health.checkConnection(),true);
  });
  await t.test('idle retention does not evict admitted minimum; no extra LOGIN connections',async()=>{
   await sleep(10500);assert.equal(state.pool.totalCount,5);assert.equal(admissions,5);
   assert.equal((await e.admin.query('SELECT count(*)::int n FROM pg_stat_activity WHERE usename=$1',[e.role])).rows[0].n,5);
  });
  await t.test('saturation is bounded by pg acquisition timeout, callback never starts',async()=>{
   const held=await Promise.all(Array.from({length:5},()=>state.pool.connect()));let called=false;const start=Date.now();
   try{await assert.rejects(()=>run(()=>{called=true;}));assert.equal(called,false);assert.ok(Date.now()-start>=4000&&Date.now()-start<9000);}
   finally{held.forEach(c=>c.release());}
  });
  await t.test('direct Writer-style transaction uses acquisition budget, execution budget stays five seconds',async()=>{
   const held=await Promise.all(Array.from({length:5},()=>state.pool.connect()));let released=false;
   const last=held.pop(),start=Date.now(),timer=setTimeout(()=>{released=true;last.release();},2500);
   try{assert.equal((await prisma.$transaction(tx=>tx.$queryRaw`SELECT 1 AS n`))[0].n,1);assert.ok(Date.now()-start>=2400);}
   finally{clearTimeout(timer);if(!released)last.release();held.forEach(c=>c.release());}
  });
  await t.test('lost socket triggers full admission and coalesced repair before five transactions',async()=>{
   const c=await state.pool.connect();c.release(new Error('Synthetic socket loss'));
   assert.equal(state.ready(),false);assert.equal(await health.checkConnection(),false);
   await Promise.all(Array.from({length:5},()=>run(tx=>tx.$queryRaw`SELECT 1`)));
   assert.equal(admissions,6);assert.equal(state.ready(),true);
  });
  await t.test('actual verifier rejection is fail-closed; repair never executes work early',async()=>{
   delay=100;await e.admin.query('GRANT EXECUTE ON FUNCTION public.novely_be06_view(integer) TO PUBLIC');
   const c=await state.pool.connect();c.release(new Error('Synthetic replacement'));let called=false;
   try{await assert.rejects(()=>run(()=>{called=true;}));assert.equal(called,false);assert.equal(state.ready(),false);assert.equal(await health.checkConnection(),false);}
   finally{await e.admin.query('REVOKE EXECUTE ON FUNCTION public.novely_be06_view(integer) FROM PUBLIC');}
   await state.initialize();assert.equal(state.ready(),true);
  });
  await t.test('stalled admission has six-second deadline; late connection is not leased',async()=>{
   // No idle clients: isolate the direct newClient/onConnect deadline rather
   // than pg's separate 5s queued-checkout timeout (covered by saturation).
   const held=await Promise.all(Array.from({length:5},()=>state.pool.connect()));
   stall=true;held.pop().release(new Error('Synthetic replacement'));const start=Date.now();
   try{await assert.rejects(()=>state.initialize());assert.ok(Date.now()-start>=5900&&Date.now()-start<9000);assert.equal(state.ready(),false);}
   finally{held.forEach(c=>c.release());stall=false;await state.initialize();}
   assert.equal(state.ready(),true);
  });
  await t.test('five concurrent guest views count exactly five; unknown commit has no replay',async()=>{
   const author=await e.user('pool_author','author'),n=await e.novel(author,'pool-events'),ch=await e.chapter(n,1);
   const request=await e.serve({client:prisma,socialEnabled:true,libraryPrivacy:true});
   const results=await Promise.all(Array.from({length:5},()=>request(`chapters/${ch.id}/views`,{method:'POST',body:{}})));assert.ok(results.every(r=>r.status===200),JSON.stringify(results));
   assert.equal((await e.admin.query('SELECT count_view FROM public.chapters WHERE chapter_id=$1',[ch.id])).rows[0].count_view,5);
   const ambiguous=uncertain(prisma);bindAdmission(ambiguous,state);
   const fault=await e.serve({client:ambiguous,socialEnabled:true});
   assert.equal((await fault(`chapters/${ch.id}/views`,{method:'POST',body:{}})).body.error.code,'COMMIT_OUTCOME_UNKNOWN');
   assert.equal((await e.admin.query('SELECT count_view FROM public.chapters WHERE chapter_id=$1',[ch.id])).rows[0].count_view,6);
   assert.equal((await e.admin.query('SELECT view FROM public.interact_novel WHERE novel_id=$1',[n.id])).rows[0].view,'6');
  });
  await t.test('shutdown closes all admitted connections; reinitialize same role within limit',async()=>{
   await prisma.$disconnect();await state.pool.end();assert.equal(state.pool.totalCount,0);assert.equal(state.ready(),false);
   const deadline=Date.now()+2000;let remaining;
   do{remaining=(await e.admin.query('SELECT count(*)::int n FROM pg_stat_activity WHERE usename=$1',[e.role])).rows[0].n;if(remaining)await sleep(25);}while(remaining&&Date.now()<deadline);
   assert.equal(remaining,0);
   state=createAdmittedPool(pg.Pool,{...e.runtime.options,max:5},e.verify);state.pool.on('error',()=>{});await state.initialize();
   prisma=new PrismaClient({adapter:new PrismaPg(state.pool,{schema:'public',disposeExternalPool:false}),log:[]});bindAdmission(prisma,state);
   assert.equal((await prisma.$queryRaw`SELECT 1 AS n`)[0].n,1);assert.equal(state.pool.totalCount,5);
  });
 }finally{await prisma?.$disconnect();if(state&&!state.pool.ending)await state.pool.end();await e.close();}
});
