// Explicit BE06.5 opt-in. Reuses Local assertions; no platform privilege tampering.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import {loadStaging,openStagingAdmin} from '../../tests/helpers/library-staging-env.mjs';
import {parseDatabaseConfig} from '../src/config/database.js';
import {loadConfig} from '../src/config/env.js';
import {verifySocialStaging} from '../src/database/verify-social-staging.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
import {createApp} from '../src/app.js';
import {createSessionTokens} from '../src/modules/auth/token.js';
import {createAdmittedPool,bindAdmission,ACQUISITION_MAX_WAIT_MS} from '../src/database/admitted-pool.js';
import {createHealthRepository} from '../src/modules/health/health.repository.js';
import {createReadinessService} from '../src/modules/health/health.service.js';
import {createSupabaseCoverStorage} from '../src/modules/novels/cover-storage.js';
import {createSupabaseAvatarStorage} from '../src/modules/users/supabase-avatar-storage.js';
assert.equal(process.env.NOVELY_SOCIAL_STAGING_APPROVED,'bcttdqldlvqtmepxhxwz');
// Compile extracted assertion blocks before loading credentials or opening sockets.
const CompileAsync=Object.getPrototypeOf(async function(){}).constructor;
{
 const source=readFileSync('backend/social-tests/social.test.js','utf8'),start=source.indexOf('  const a=await e.user('),end=source.indexOf('  const functions=',start);
 const selected=sections('backend/social-tests/social.test.js').filter(s=>!s.includes("t.test('definer exact")&&!s.includes("t.test('rollback and unknown")&&!s.includes("t.test('exact controlled recovery"));
 assert.equal(selected.length,8);new CompileAsync('e','t','assert','ids',source.slice(start,end)+'\n'+selected.join('\n'));
 const shadow=sections('backend/social-tests/schema-trust.test.js').find(s=>s.includes("t.test('temp tables/functions/operators"));assert.ok(shadow);new CompileAsync('e','t','assert',shadow.slice(0,shadow.lastIndexOf('\n  });')+7));
 const regression=readFileSync('backend/staging-prep-tests/library-live.pg17.mjs','utf8'),rstart=regression.indexOf("await t.test('BE03 avatar/follow"),rend=regression.indexOf('\n  receipt.passed=true;',rstart);assert.ok(rstart>0&&rend>rstart);new CompileAsync('e','t','assert','prefix','settings','config',regression.slice(rstart,rend));
 if(process.argv.includes('--compile-only')){console.log('PASS extracted Social/temp/Auth-Writer assertions compile without cloud');process.exit(0);}
}
const settings=loadStaging(),dbConfig=parseDatabaseConfig({...settings.runtime,DATABASE_PROFILE:'supabase-social-staging'}),config=loadConfig({...settings.runtime,DATABASE_PROFILE:'supabase-social-staging'});
const directory='backend/.local/social-staging-retest',prefix='be065b'+randomBytes(6).toString('hex'),servers=[],objects=[],ids=[];
mkdirSync(directory,{recursive:true});const before=JSON.parse(readFileSync(directory+'/preflight.json','utf8'));
assert.equal(JSON.parse(readFileSync(directory+'/apply.json','utf8')).result,'PASS');
const receipt={projectRef:dbConfig.expectedIdentity.projectRef,prefix,checks:[],passed:false,cleanup:false,ids,objects,admissionTimes:[],acquisitionTimes:[]};
const save=()=>writeFileSync(directory+'/live.json',JSON.stringify(receipt,null,2));save();
const admin=await openStagingAdmin(settings);let prisma,admissions=0,stage='runtime-admission';
const logger={error(_label,diagnostic){
 const prismaCode=/^P\d{4}$/.test(diagnostic?.prismaCode)?diagnostic.prismaCode:null;
 const sqlState=/^[0-9A-Z]{5}$/.test(diagnostic?.sqlState)?diagnostic.sqlState:null;
 if(prismaCode||sqlState){(receipt.diagnostics??=[]).push({stage,prismaCode,sqlState});save();}
}};
const state=createAdmittedPool(pg.Pool,dbConfig.pool,async c=>{const start=Date.now();try{await verifySocialStaging(c,dbConfig);admissions++;}finally{receipt.admissionTimes.push({phase:stage,durationMs:Date.now()-start});save();}});
const initialize=state.initialize.bind(state);
state.initialize=async()=>{const start=Date.now();try{return await initialize();}catch(error){
 (receipt.poolFailures??=[]).push({phase:stage,durationMs:Date.now()-start,
  reason:error.message==='Database pool admission incomplete'?'ADMISSION_INCOMPLETE':'POOL_INITIALIZATION_FAILED',
  prismaCode:/^P\d{4}$/.test(error.code)?error.code:null,sqlState:/^[0-9A-Z]{5}$/.test(error.code)?error.code:null});save();throw error;
}};
const pool=state.pool;pool.on('error',()=>{});
const tokens=createSessionTokens({secret:config.authSecret}),origin='http://localhost:3000';
const e={admin,runtime:pool,role:'novely_auth_staging'};
e.user=async(name,role='reader')=>{const username=prefix+name;const u=(await admin.query("INSERT INTO public.users(username,email,password_hash,role) VALUES($1,$2,'SYNTHETIC_NOT_LOGIN',$3) RETURNING user_id AS id,username,role",[username,username+'@example.invalid',role])).rows[0];ids.push(u.id);save();await admin.query('INSERT INTO public.profiles(user_id) VALUES($1)',[u.id]);return u;};
e.cookie=async user=>'novely_session='+(await tokens.sign({userId:user.id,role:user.role},86400)).token;
e.novel=async(user,slug,extra={})=>(await admin.query("INSERT INTO public.novels(author_id,title,slug,published,status,description) VALUES($1,$2,$3,$4,'ongoing','Synthetic BE06.5') RETURNING novel_id AS id,slug",[user.id,prefix+slug,prefix+'-'+slug,extra.published??true])).rows[0];
e.chapter=async(n,number,{status='published'}={})=>(await admin.query("INSERT INTO public.chapters(novel_id,chapter_number,title,status,content,published_at) VALUES($1,$2,$3,$4,'Synthetic tiếng Việt',$5) RETURNING chapter_id AS id",[n.id,number,prefix+' Chapter '+number,status,status==='published'?new Date():null])).rows[0];
function tracked(adapter,bucket){return {...adapter,async upload(image){objects.push({actor:Number(image.key.split('/')[0]),key:image.key,bucket,url:settings.source.NEXT_PUBLIC_SUPABASE_URL+'/storage/v1/object/public/'+bucket+'/'+image.key});save();return adapter.upload(image);}};}
const covers=tracked(createSupabaseCoverStorage(config.coverStorage),'covers'),avatars=tracked(createSupabaseAvatarStorage(config.avatarStorage),'avatars');
e.serve=async()=>{const server=createApp({config,getClient:async()=>{if(!state.ready())await state.initialize();return prisma;},coverStorage:covers,avatarStorage:avatars,logger}).listen(0,'127.0.0.1');servers.push(server);await once(server,'listening');return async(path,{method='GET',body,cookie,headers={}}={})=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body!==undefined&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),signal:AbortSignal.timeout(90000),redirect:'error'});return {status:r.status,headers:r.headers,body:await r.json()};};};
const t={async test(name,work){stage=name;await work();receipt.checks.push(name);save();console.log('PASS '+name);}};
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
function sections(path){const s=readFileSync(path,'utf8'),starts=[...s.matchAll(/  await t\.test\(/g)].map(m=>m.index);return starts.map((start,i)=>s.slice(start,starts[i+1]??s.indexOf('\n }finally',start)));}
async function fingerprint(){const result={};await admin.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');try{for(const table of Object.keys(before.rows)){assert.match(table,/^[a-z_]+$/);result[table]=(await admin.query(`SELECT count(*)::int AS count,md5(COALESCE(string_agg(md5(row_to_json(t)::text),'' ORDER BY md5(row_to_json(t)::text)),'')) AS hash FROM public.${table} t`)).rows[0];}}finally{await admin.query('ROLLBACK');}return result;}
try{
 await state.initialize();
 const actual=new PrismaClient({adapter:new PrismaPg(pool,{schema:'public',disposeExternalPool:false}),log:[],errorFormat:'minimal',transactionOptions:{maxWait:ACQUISITION_MAX_WAIT_MS,timeout:5000}});
 prisma=new Proxy(actual,{get(target,key){if(key==='$transaction')return(work,options)=>{const start=Date.now();return target.$transaction(typeof work==='function'?async tx=>{receipt.acquisitionTimes.push({phase:stage,durationMs:Date.now()-start});return work(tx);}:work,options);};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});e.prisma=prisma;
 bindAdmission(prisma,state);
 await t.test('independent runtime PG17 Social admission and unchanged baseline data',async()=>{assert.deepEqual(await fingerprint(),before.rows);});
 await t.test('five concurrent transactions, idle retention and replacement full admission/readiness',async()=>{
  assert.equal(pool.totalCount,5);assert.equal((await admin.query("SELECT count(*)::int n FROM pg_stat_activity WHERE usename='novely_auth_staging'")).rows[0].n,5);
  const run=()=>prisma.$transaction(tx=>tx.$queryRaw`SELECT 1 AS n`);
  assert.ok((await Promise.all(Array.from({length:5},run))).every(r=>r[0].n===1));
  await new Promise(resolve=>setTimeout(resolve,10500));assert.equal(pool.totalCount,5);
  const health=createHealthRepository({getClient:async()=>prisma});assert.equal(await health.checkConnection(),true);
  const prior=admissions,c=await pool.connect();c.release(new Error('Synthetic test socket replacement'));
  assert.equal(state.ready(),false);assert.equal(await health.checkConnection(),false);
  const ready=createReadinessService({repository:health});assert.equal(await ready.check(),false);
  await state.initialize();assert.equal(admissions,prior+1);assert.equal(state.ready(),true);assert.equal(await health.checkConnection(),true);
  assert.ok((await Promise.all(Array.from({length:5},run))).every(r=>r[0].n===1));
 });
 const source=readFileSync('backend/social-tests/social.test.js','utf8'),start=source.indexOf('  const a=await e.user('),end=source.indexOf('  const functions=',start);
 const selected=sections('backend/social-tests/social.test.js').filter(s=>!s.includes("t.test('definer exact")&&!s.includes("t.test('rollback and unknown")&&!s.includes("t.test('exact controlled recovery"));
 assert.equal(selected.length,8);
 let body=source.slice(start,end)+'\n'+selected.join('\n');
 const legacy=(9007199254740993n+BigInt('0x'+randomBytes(5).toString('hex'))).toString();
 assert.equal((await admin.query('SELECT count(*)::int n FROM public.comments WHERE comment_id=$1',[legacy])).rows[0].n,0);
 body=body.replace("const legacy='9007199254740993'",`const legacy='${legacy}'`);
 // Compare only synthetic actors' counters; never demand repair of legacy rows.
 body=body.replace('FROM public.novels n WHERE count_like<>','FROM public.novels n WHERE n.author_id=ANY($1::int[]) AND count_like<>').replace("l.novel_id=n.novel_id)')).rows","l.novel_id=n.novel_id)',[ids])).rows");
 body=body.replace('FROM public.chapters c WHERE count_like<>','FROM public.chapters c WHERE c.novel_id IN (SELECT novel_id FROM public.novels WHERE author_id=ANY($1::int[])) AND (count_like<>').replace("m.deleted_at IS NULL)')).rows","m.deleted_at IS NULL))',[ids])).rows");
 await new AsyncFunction('e','t','assert','ids',body)(e,t,assert,ids);
 await t.test('direct runtime counter/identity denial and rollback',async()=>{
  const c=await pool.connect();try{for(const sql of ['UPDATE public.chapters SET count_view=count_view+1','SELECT content FROM public.comments','SELECT user_id FROM public.novel_likes']){await c.query('BEGIN');await assert.rejects(()=>c.query(sql),x=>x.code==='42501');await c.query('ROLLBACK');}}finally{await c.query('ROLLBACK');c.release();}
  const actor=await e.user('rollback'),n=await e.novel(actor,'rollback');const c2=await pool.connect();try{await c2.query('BEGIN');await c2.query("SELECT set_config('novely.actor_id',$1,true)",[String(actor.id)]);await c2.query("SELECT public.novely_be06_like('novel',$1,'put')",[n.id]);await c2.query('ROLLBACK');assert.equal((await admin.query('SELECT count_like FROM public.novels WHERE novel_id=$1',[n.id])).rows[0].count_like,0);}finally{await c2.query('ROLLBACK');c2.release();}
 });
 const shadow=sections('backend/social-tests/schema-trust.test.js').find(s=>s.includes("t.test('temp tables/functions/operators"));assert.ok(shadow);
 // Final finally belongs to Local outer fixture; extract exactly its t.test body.
 const shadowEnd=shadow.lastIndexOf('\n  });')+7;
 await new AsyncFunction('e','t','assert',shadow.slice(0,shadowEnd))(e,t,assert);
 const regression=readFileSync('backend/staging-prep-tests/library-live.pg17.mjs','utf8');
 const rstart=regression.indexOf("await t.test('BE03 avatar/follow"),rend=regression.indexOf('\n  receipt.passed=true;',rstart);
 assert.ok(rstart>0&&rend>rstart);
 await new AsyncFunction('e','t','assert','prefix','settings','config',regression.slice(rstart,rend))(e,t,assert,prefix,settings,config);
 await t.test('real register/login/logout on Social union runtime',async()=>{const request=await e.serve(),username=prefix+'register',password='Synthetic-only-BE065!';const registered=await request('auth/register',{method:'POST',body:{username,email:username+'@example.invalid',password,confirmPassword:password,agreeTerms:true}});assert.equal(registered.status,201);ids.push(registered.body.data.id);save();const login=await request('auth/login',{method:'POST',body:{identifier:username,password}});assert.equal(login.status,200);const cookie=login.headers.getSetCookie()[0].split(';')[0];assert.equal((await request('auth/me',{cookie})).body.data.username,username);assert.equal((await request('auth/logout',{method:'POST',cookie})).status,200);});
 receipt.passed=true;
}catch(error){receipt.failure={stage,name:error.name,code:error.code??null,reason:error instanceof assert.AssertionError?error.message.slice(0,1800):'Live gate failed; details retained only by phase'};process.exitCode=1;console.log('FAIL '+stage);}
finally{
 for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}await prisma?.$disconnect();await pool.end();
 try{
  const users=(await admin.query("SELECT user_id FROM public.users WHERE left(username,length($1))=$1 AND left(email,length($1))=$1 AND email LIKE '%@example.invalid'",[prefix])).rows.map(r=>r.user_id);
  await admin.query('BEGIN');try{const novels=(await admin.query('SELECT novel_id FROM public.novels WHERE author_id=ANY($1::int[])',[users])).rows.map(r=>r.novel_id);const chapters=(await admin.query('SELECT chapter_id FROM public.chapters WHERE novel_id=ANY($1::int[])',[novels])).rows.map(r=>r.chapter_id);
   for(const table of ['comments','chapter_likes'])await admin.query(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`,[chapters]);await admin.query('DELETE FROM public.chapter_contents WHERE chapter_id=ANY($1::int[])',[chapters]);await admin.query('DELETE FROM public.chapters WHERE chapter_id=ANY($1::int[])',[chapters]);for(const table of ['novel_genres','novel_likes','reviews','interact_novel','interact_novel_day'])await admin.query(`DELETE FROM public.${table} WHERE novel_id=ANY($1::int[])`,[novels]);await admin.query('DELETE FROM public.novels WHERE novel_id=ANY($1::int[])',[novels]);await admin.query('DELETE FROM public.users WHERE user_id=ANY($1::int[])',[users]);await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
  for(const object of objects){assert.ok(users.includes(object.actor));assert.match(object.key,new RegExp('^'+object.actor+'/[0-9a-f-]{36}\\.(png|jpg|webp)$','i'));await (object.bucket==='covers'?covers:avatars).removeOwned(object.url,object.actor);const check=await fetch(object.url,{redirect:'error'});assert.equal(check.ok,false);await check.body?.cancel();}
  assert.deepEqual(await fingerprint(),before.rows);receipt.cleanedUsers=users.length;receipt.cleanedObjects=objects.length;receipt.cleanup=true;
 }catch(error){receipt.cleanupFailure={name:error.name,code:error.code??null};receipt.passed=false;process.exitCode=1;}
 await admin.end();receipt.admittedConnections=admissions;save();console.log(JSON.stringify({passed:receipt.passed,cleanup:receipt.cleanup,checks:receipt.checks.length,admissions}));
}
