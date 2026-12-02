import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import {novelLocal} from '../novel-tests/helpers/local.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
import {createAdmittedPool,bindAdmission,ACQUISITION_MAX_WAIT_MS} from '../src/database/admitted-pool.js';
import {createTransactionRunner} from '../src/database/transaction.js';
import {uncertain} from '../novel-tests/helpers/faults.js';

// Disposable Local restricted LOGIN only. Real unchanged Social privilege verifier;
// does not claim Production identity/TLS or independent manifest acceptance.
test('Render pool1 serializes concurrent work and repairs with full Local admission',{timeout:40000},async t=>{
  const e=await novelLocal();let state,prisma,admissions=0;
  try{
    await e.enableWrites();
    for(const file of ['be05-library-access.sql','be06-social-access.sql']){
      await e.admin.query((await readFile('database/proposals/'+file,'utf8'))
        .replaceAll('__NOVELY_BE05_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE05_OWNER__','postgres')
        .replaceAll('__NOVELY_BE06_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE06_OWNER__','postgres'));
    }
    const plan=JSON.parse(await readFile('backend/src/database/staging-social-plan.json','utf8'));
    state=createAdmittedPool(pg.Pool,{...e.runtime.options,max:1,connectionTimeoutMillis:500,idleTimeoutMillis:50},async client=>{
      admissions++;await verifySocialPrivileges(client,plan.socialFunctions,e.role);
    });state.pool.on('error',()=>{});
    prisma=new PrismaClient({adapter:new PrismaPg(state.pool,{schema:'public',disposeExternalPool:false}),
      transactionOptions:{maxWait:ACQUISITION_MAX_WAIT_MS,timeout:5000},log:[]});bindAdmission(prisma,state);
    const run=createTransactionRunner({getClient:async()=>{await state.initialize();return prisma;}});
    await t.test('cold concurrent transactions use exactly one admitted socket',async()=>{
      const results=await Promise.all(Array.from({length:5},()=>run(tx=>tx.$queryRaw`SELECT 1::integer AS n`)));
      assert.ok(results.every(rows=>rows[0].n===1));assert.equal(admissions,1);assert.equal(state.pool.totalCount,1);
    });
    await t.test('idle retention, bounded saturation and replacement admission',async()=>{
      await new Promise(resolve=>setTimeout(resolve,100));assert.equal(admissions,1);
      const held=await state.pool.connect();let entered=false;
      try{await assert.rejects(()=>run(()=>{entered=true;}));assert.equal(entered,false);}
      finally{held.release(new Error('Synthetic replacement'));}
      await run(tx=>tx.$queryRaw`SELECT 1`);assert.equal(admissions,2);assert.equal(state.ready(),true);
    });
    await t.test('concurrent guest views stay exact; uncertain commit is never replayed',async()=>{
      const author=await e.user('render_pool_author','author'),novel=await e.novel(author,'render-pool'),chapter=await e.chapter(novel,1);
      const request=await e.serve({getClient:async()=>{await state.initialize();return prisma;},socialEnabled:true,libraryPrivacy:true});
      const responses=await Promise.all(Array.from({length:4},()=>request(`chapters/${chapter.id}/views`,{method:'POST',body:{}})));
      assert.ok(responses.every(r=>r.status===200),JSON.stringify(responses));
      const fault=await e.serve({client:uncertain(prisma),socialEnabled:true});
      assert.equal((await fault(`chapters/${chapter.id}/views`,{method:'POST',body:{}})).body.error.code,'COMMIT_OUTCOME_UNKNOWN');
      assert.equal((await e.admin.query('SELECT count_view FROM public.chapters WHERE chapter_id=$1',[chapter.id])).rows[0].count_view,5);
    });
    await t.test('admission rejection remains closed at pool1',async()=>{
      await e.admin.query('GRANT EXECUTE ON FUNCTION public.novely_be06_view(integer) TO PUBLIC');
      const client=await state.pool.connect();client.release(new Error('Synthetic replacement'));
      await assert.rejects(()=>state.initialize());assert.equal(state.ready(),false);
      await e.admin.query('REVOKE EXECUTE ON FUNCTION public.novely_be06_view(integer) FROM PUBLIC');
      await state.initialize();assert.equal(state.ready(),true);
    });
  }finally{await prisma?.$disconnect();await state?.pool.end();await e.close();}
});
