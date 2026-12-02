import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/env.js';
import {PRODUCTION_PROFILE} from '../src/config/production.js';

test('Production health-only ingress rejects business methods before parsing/session/database',async()=>{
  let calls=0;
  const server=createApp({config:{...loadConfig({NODE_ENV:'test'}),databaseProfile:PRODUCTION_PROFILE},
    logger:{error(){}},getClient:async()=>{calls++;throw Error('Synthetic admission pending');}}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base=`http://127.0.0.1:${server.address().port}`;
  try{
    for(const method of ['GET','HEAD','POST','PUT','PATCH','DELETE']){
      const response=await fetch(base+'/api/v1/novels',{method});
      assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');
      if(method!=='HEAD')assert.equal((await response.json()).error.code,'PRODUCTION_INGRESS_CLOSED');
    }
    for(const path of ['/api/v1/health/ready/extra','/api/v1/health?x=1']){
      const response=await fetch(base+path,{method:'POST'});assert.equal(response.status,503);
    }
    assert.equal(calls,0);
    assert.equal((await fetch(base+'/api/v1/health')).status,200);
    assert.equal((await fetch(base+'/api/v1/health/ready')).status,503);
    assert.equal(calls,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Render candidate retains repository SQL, Free plan and manual deployment',()=>{
  const yaml=readFileSync('render.yaml','utf8');
  assert.match(yaml,/plan: free/);assert.match(yaml,/autoDeployTrigger: "off"/);
  assert.doesNotMatch(yaml,/rootDir:|preDeployCommand:|generateValue:|plan: (starter|standard)/);
  assert.match(yaml,/healthCheckPath: \/api\/v1\/health\/ready/);
  assert.match(yaml,/PRODUCTION_BUSINESS_INGRESS\n\s+value: closed/);
  assert.match(yaml,/npm start --prefix backend/);
  const sql=readFileSync('database/proposals/pc02-production-access.sql','utf8');
  assert.match(sql,/NOBYPASSRLS CONNECTION LIMIT 2;/);
});
