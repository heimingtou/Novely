import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {verifyProductionConnection} from '../src/database/verify-production.js';
import {parseDatabaseConfig} from '../src/config/database.js';
import {PRODUCTION_TARGET as target} from '../src/config/production.js';
import {databaseStartupDiagnostic} from '../src/database/startup-diagnostic.js';
import {createReadinessService} from '../src/modules/health/health.service.js';
const ca=JSON.parse(readFileSync(new URL('./public-ca.fixture.json',import.meta.url))).pem;
const env={DATABASE_PROFILE:'supabase-social-production',SUPABASE_PROJECT_REF:target.projectRef,SUPABASE_DB_HOST:target.host,
 SUPABASE_DB_ROLE:target.role,DATABASE_CA_FILE:'/etc/secrets/prod-ca-2021.crt',
 DATABASE_URL:`postgresql://${target.role}.${target.projectRef}:synthetic@${target.host}:5432/postgres?schema=public`};
function parse(value){return parseDatabaseConfig(env,{readCa:()=>value});}
test('Render CA formatting repair accepts only trusted normalized bytes and preserves TLS guards',()=>{
 assert.equal(parse(ca).pool.ssl.rejectUnauthorized,true);
 for(const [name,value] of [['exact',ca],['crlf',ca.replaceAll('\n','\r\n')],['extra-newline',ca+'\n\n'],['missing-final-newline',ca.trimEnd()],['bom','\uFEFF'+ca],['outer-whitespace',' \n'+ca+' \n']]){
  const ssl=parse(value).pool.ssl;
  assert.equal(ssl.ca,ca,name);assert.equal(ssl.rejectUnauthorized,true);assert.equal(ssl.servername,target.host);
  assert.equal(createHash('sha256').update(ssl.ca).digest('hex'),target.caSha256);
 }
});
test('wrong certificates and edited certificate contents remain fail closed after normalization',()=>{
 for(const value of [rootCertificates[0],rootCertificates[0]+'\n\n',ca.replace('MIID','NIID'),ca.replace('CERTIFICATE','ALTERED'),ca+ca]){
  assert.throws(()=>parse(value),e=>e.code==='DATABASE_CA_INVALID');
 }
 const lines=ca.trimEnd().split('\n'),last=lines.length-2;
 lines[last]=(lines[last][0]==='A'?'B':'A')+lines[last].slice(1);
 assert.throws(()=>parse(lines.join('\n')+'\n'),e=>e.code==='DATABASE_CA_INVALID'&&e.caDiagnostic.reason==='hash_mismatch');
});
test('downstream Production verifier receives normalized trusted CA before any metadata query',async()=>{
 const config=parse(ca.trimEnd());let calls=0;const sentinel=Error('Unit stop before metadata');
 const client={connection:{stream:{encrypted:true,authorized:true}},query(){calls++;throw sentinel;}};
 await assert.rejects(()=>verifyProductionConnection(client,config),e=>e===sentinel);
 assert.equal(calls,1);
});
test('missing file, invalid PEM and private appended data never dump content or sensitive file hashes',()=>{
 const secret='synthetic_private_content_do_not_log';
 for(const readCa of [()=>{throw Object.assign(Error(secret),{code:'ENOENT'});},()=>secret,()=>ca+'-----BEGIN PRIVATE KEY-----\n'+secret]){
  assert.throws(()=>parseDatabaseConfig(env,{readCa}),e=>{
   const d=databaseStartupDiagnostic(e),text=JSON.stringify(d);
   assert.equal(text.includes(secret),false);assert.equal(text.includes('observedSha256'),false);return true;
  });
 }
});
test('lazy provider config errors are logged safely, throttled and stay 503 until corrected',async()=>{
 const logs=[];let fixed=false;
 const service=createReadinessService({logger:{error:s=>logs.push(s)},repository:{async checkConnection(){if(!fixed)return parse(rootCertificates[0]);return true;}}});
 assert.equal(await service.check(),false);assert.equal(await service.check(),false);assert.equal(logs.length,1);
 assert.match(logs[0],/DATABASE_CA_INVALID/);assert.match(logs[0],/hash_mismatch/);
 fixed=true;assert.equal(await service.check(),true);
});
test('cold initialization survives HTTP probe deadline, coalesces, and does not retry mutation',async()=>{
 let complete,calls=0;const logs=[];
 const service=createReadinessService({timeoutMs:10,logger:{error:s=>logs.push(s)},repository:{checkConnection(){calls++;return new Promise(r=>{complete=r;});}}});
 assert.deepEqual(await Promise.all([service.check(),service.check()]),[false,false]);assert.equal(calls,1);
 assert.ok(logs.some(s=>s.includes('provider_pending')));complete(true);
 await new Promise(resolve=>setImmediate(resolve));
});
