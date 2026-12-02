import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import {novelLocal} from '../novel-tests/helpers/local.js';
import {createAdmittedPool,bindAdmission} from '../src/database/admitted-pool.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('BE06.5c exact raw denial / repair / unpublished review sequence', {timeout:65000},async t=>{
 const e=await novelLocal(),trace=[];let state,client,phase='setup',admissions=0;
 const record=(event,extra={})=>trace.push({phase,event,time:Date.now(),...extra});
 try{
  await e.enableWrites();for(const file of ['be05-library-access.sql','be06-social-access.sql'])await e.admin.query((await readFile('database/proposals/'+file,'utf8')).replaceAll('__NOVELY_BE05_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE05_OWNER__','postgres').replaceAll('__NOVELY_BE06_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE06_OWNER__','postgres'));
  const plan=JSON.parse(await readFile('backend/src/database/staging-social-plan.json','utf8'));
  state=createAdmittedPool(pg.Pool,{...e.runtime.options,max:5},async c=>{record('admission-start',{backendPid:c.processID});await sleep(5200);await verifySocialPrivileges(c,plan.socialFunctions,e.role);admissions++;record('admission-pass',{backendPid:c.processID});});
  for(const event of ['connect','acquire','remove','release','error'])state.pool.on(event,(...args)=>record(event,{backendPid:(['release','error'].includes(event)?args[1]:args[0])?.processID,code:['release','error'].includes(event)?args[0]?.code??null:null,total:state.pool.totalCount,idle:state.pool.idleCount}));
  await state.initialize();const fixedInitialize=state.initialize.bind(state);
  const actual=new PrismaClient({adapter:new PrismaPg(state.pool,{schema:'public',disposeExternalPool:false}),log:[],transactionOptions:{maxWait:12000,timeout:5000}});
  client=new Proxy(actual,{get(target,key){if(key==='$transaction')return(work,options)=>target.$transaction(async tx=>{record('transaction-callback');try{return await work(tx);}catch(error){record('transaction-error',{prismaCode:error.code??null,sqlState:error.meta?.driverAdapterError?.cause?.originalCode??null});throw error;}},options);const v=Reflect.get(target,key,target);return typeof v==='function'?v.bind(target):v;}});bindAdmission(client,state);
  const author=await e.user('repair_author','author'),actor=await e.user('repair_reader'),n=await e.novel(author,'repair-sequence'),cookie=await e.cookie(actor),path=`novels/${n.id}/reviews/me`;
  const request=await e.serve({socialEnabled:true,libraryPrivacy:true,getClient:async()=>{if(!state.ready()){record('repair-start');try{await state.initialize();record('repair-pass');}catch(error){record('repair-fail',{code:error.code??null});throw error;}}return client;},logger:{error(_label,diagnostic){record('http-error',{prismaCode:diagnostic?.prismaCode??null,sqlState:diagnostic?.sqlState??null});}}});
  const put=async(body={rating:4})=>{const r=await request(path,{method:'PUT',cookie,body});record('http-result',{method:'PUT',path,status:r.status,code:r.body.error?.code??null});return r;};
  const deny=async()=>{await assert.rejects(()=>state.pool.query("SELECT public.novely_be06_like('novel',$1,'put')",[n.id]),error=>error.code==='P0001');assert.equal(state.ready(),false);};
  await t.test('historical all-five-leases reproduces API500 before business callback',async()=>{
   phase='historical';assert.equal((await put({rating:5,content:'🌿'.repeat(3000)})).status,200);
   assert.equal((await put({rating:5,content:'🌿'.repeat(3001)})).status,400);
   assert.ok((await request(`users/${actor.id}/profile`,{cookie})).body.data.reviews.some(r=>r.rating===5));
   assert.equal((await request(`novels/${n.id}/reviews`)).body.data.summary.average,5);
   assert.ok((await request('catalog/home')).body.data.find(s=>s.key==='top-rated'));
   state.initialize=async()=>{const results=await Promise.allSettled(Array.from({length:5},()=>state.pool.connect()));for(const r of results)if(r.status==='fulfilled')r.value.release();if(results.some(r=>r.status==='rejected')||!state.ready())throw Error('Database pool admission incomplete');};
   await deny();await e.admin.query('UPDATE public.novels SET published=false WHERE novel_id=$1',[n.id]);const callbacks=trace.filter(r=>r.event==='transaction-callback').length;
   assert.equal((await put()).status,500);assert.equal(trace.filter(r=>r.event==='transaction-callback').length,callbacks);
   state.initialize=fixedInitialize;await sleep(400);await fixedInitialize();
  });
  await t.test('same unpublished PUT now404; rollback business errors do not remove sockets',async()=>{
   phase='business';const count=admissions;
   for(let i=0;i<3;i++){const r=await put();assert.equal(r.status,404);assert.equal(r.body.error.code,'NOT_FOUND');assert.equal(state.ready(),true);}
   assert.equal(admissions,count);assert.ok(trace.some(r=>r.phase===phase&&r.event==='transaction-error'&&r.sqlState==='P0001'));
  });
  await t.test('raw SQL denial removes socket, bounded repair preserves404 without replay',async()=>{
   phase='fixed-sequence';const start=admissions;
   for(let i=0;i<2;i++){await deny();assert.equal((await put()).status,404);assert.equal(state.ready(),true);}
   assert.equal(admissions,start+2);assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.reviews WHERE novel_id=$1',[n.id])).rows[0].n,1);
   assert.ok(trace.some(r=>r.phase===phase&&r.event==='release'&&r.code==='P0001'));
  });
  await t.test('repair only missing socket leaves healthy leases free while transaction runs',async()=>{
   phase='busy-repair';const busy=await state.pool.connect();await busy.query('BEGIN');
   try{const victim=await state.pool.connect();victim.release(Error('Synthetic loss'));const repair=state.initialize();await sleep(100);
    const start=Date.now();assert.equal((await state.pool.query('SELECT 1::int n')).rows[0].n,1);assert.ok(Date.now()-start<1500);
    await busy.query('SELECT 1');await repair;assert.equal(state.ready(),true);
   }finally{await busy.query('ROLLBACK');busy.release();}
  });
 }finally{
  await client?.$disconnect();if(state)await state.pool.end();await e.close();
  await mkdir('backend/.local/pool-repair',{recursive:true});await writeFile('backend/.local/pool-repair/local-trace.json',JSON.stringify({trace,admissions,cleaned:true},null,2));
 }
});
