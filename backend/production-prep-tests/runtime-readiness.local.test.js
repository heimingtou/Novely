import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import {novelLocal} from '../novel-tests/helpers/local.js';
import {createAdmittedPool,bindAdmission} from '../src/database/admitted-pool.js';
import {verifyProductionWorkflows} from '../src/database/verify-production-workflows.js';
import {productionPlan} from '../src/database/verify-production.js';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/env.js';

test('Local restricted LOGIN: actual seven-workflow snapshot, Prisma pool1 and HTTP readiness',{timeout:30000},async t=>{
  const e=await novelLocal();let state,prisma,http;
  const plan=structuredClone(productionPlan);plan.target.role=e.role;
  try{
    // Only source definitions, in a guarded disposable Local fixture. No cloud
    // metadata/Production data, target guard bypass or Production admission claim.
    const sql=await readFile('database/proposals/pc02-production-access.sql','utf8');
    const functions=[...sql.matchAll(/CREATE FUNCTION public\.[a-z_0-9]+\([\s\S]*?\bAS (\$[a-z_]*\$)[\s\S]*?\1;/g)];
    assert.equal(functions.length,7);
    const signatures=[plan.promotion.signature,...plan.aggregateFunctions.map(f=>`public.${f.name}(integer)`),...plan.socialFunctions.map(f=>f.signature)];
    for(const [text] of functions)await e.admin.query(text.replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION'));
    for(const signature of signatures){
      await e.admin.query(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC`);
      await e.admin.query(`GRANT EXECUTE ON FUNCTION ${signature} TO "${e.role}"`);
    }
    let queries=0;
    state=createAdmittedPool(pg.Pool,{...e.runtime.options,max:1},async c=>{
      const identity=(await c.query('SELECT current_user AS role')).rows[0];assert.equal(identity.role,e.role);
      await verifyProductionWorkflows({query:(...args)=>{queries++;return c.query(...args);}},plan);
    });state.pool.on('error',()=>{});await state.initialize();assert.equal(queries,1);
    prisma=new PrismaClient({adapter:new PrismaPg(state.pool,{schema:'public',disposeExternalPool:false}),
      transactionOptions:{maxWait:12000,timeout:5000},log:[]});bindAdmission(prisma,state);
    http=createApp({config:{...loadConfig({NODE_ENV:'test'}),databaseProfile:'supabase-social-production',businessIngress:'closed'},
      getClient:async()=>{await state.initialize();return prisma;},logger:{error(){}}}).listen(0,'127.0.0.1');
    await once(http,'listening');const base=`http://127.0.0.1:${http.address().port}`;
    await t.test('native pool/Prisma readiness and closed ingress',async()=>{
      assert.equal((await fetch(base+'/api/v1/health')).status,200);
      assert.equal((await fetch(base+'/api/v1/health/ready')).status,200);
      const closed=await fetch(base+'/api/v1/novels');assert.equal(closed.status,503);
      assert.equal((await closed.json()).error.code,'PRODUCTION_INGRESS_CLOSED');
    });
    await t.test('replacement must recheck actual ACL; invalid grants stay fail-closed',async()=>{
      const signature=signatures[0];await e.admin.query(`GRANT EXECUTE ON FUNCTION ${signature} TO PUBLIC`);
      const c=await state.pool.connect();c.release(new Error('Local replacement'));
      await assert.rejects(()=>state.initialize(),/admission incomplete/);assert.equal(state.ready(),false);
      assert.equal((await fetch(base+'/api/v1/health/ready')).status,503);
      await e.admin.query(`REVOKE EXECUTE ON FUNCTION ${signature} FROM PUBLIC`);
      await state.initialize();assert.equal((await fetch(base+'/api/v1/health/ready')).status,200);
    });
  }finally{
    if(http)await new Promise(resolve=>http.close(resolve));
    await prisma?.$disconnect();await state?.pool.end();await e.close();
  }
});
