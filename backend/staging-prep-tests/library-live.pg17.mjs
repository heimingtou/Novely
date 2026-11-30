// Opt-in only; reuses the approved Local assertion body against real Staging LOGIN.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma-transition/index.js";
import { loadStaging, openStagingAdmin, stagingRef, stagingRole } from "./helpers/novel-target.js";
import { parseDatabaseConfig } from "../src/config/database.js";
import { loadConfig } from "../src/config/env.js";
import { verifyLibraryStaging } from "../src/database/verify-library-staging.js";
import { verifyNovelStaging } from "../src/database/verify-novel-staging.js";
import { createApp } from "../src/app.js";
import { createSupabaseCoverStorage } from "../src/modules/novels/cover-storage.js";
import { createSupabaseAvatarStorage } from "../src/modules/users/supabase-avatar-storage.js";
import * as novelsModule from "../src/modules/novels/novels.repository.js";
import { verifyAggregatePrivileges } from "../src/database/verify-library-staging.js";
import { createSessionTokens } from "../src/modules/auth/token.js";
import { uncertain, failAfter } from "../novel-tests/helpers/faults.js";

assert.equal(process.env.NOVELY_LIBRARY_STAGING_APPROVED,stagingRef);
const settings=loadStaging();assert.equal(settings.environment.DATABASE_PROFILE,'supabase-novel-staging');
const config=loadConfig({...settings.runtime,DATABASE_PROFILE:'supabase-library-staging'});
for(const storage of [config.coverStorage,config.avatarStorage])assert.ok(storage.projectRef===stagingRef&&storage.url===settings.source.NEXT_PUBLIC_SUPABASE_URL&&storage.secretKey);
const dbConfig=parseDatabaseConfig({...settings.runtime,DATABASE_PROFILE:'supabase-library-staging'});
const directory='backend/.local/library-staging',prefix='be055'+randomBytes(6).toString('hex'),mode=process.argv[2]??'core';
assert.ok(['core','regression'].includes(mode));
if(mode==='regression')assert.equal(JSON.parse(readFileSync(directory+'/live.json','utf8')).passed,true,'Core acceptance required first');
const receipt={projectRef:stagingRef,prefix,checks:[],passed:false,cleanup:false,enabled:false,objectsCreated:0};
const save=()=>writeFile(directory+(mode==='core'?'/live.json':'/regression.json'),JSON.stringify(receipt,null,2)+'\n');
const baseline=JSON.parse(readFileSync(directory+'/before.json','utf8'));
const admin=await openStagingAdmin(settings),servers=[];let prisma,stage='runtime-admission',admissions=0;
const pool=new pg.Pool({...dbConfig.pool,max:4,onConnect:async client=>{await verifyLibraryStaging(client,dbConfig);admissions++;}});
pool.on('error',()=>{});
// The shared Local assertion uses a Pool lease for isolated metadata checks.
// Staging's audited admin Client is already connected; expose a serialized lease
// over that same connection (each assertion owns BEGIN/ROLLBACK), never reconnect it.
const adminLease={query:(...args)=>admin.query(...args),release(){}};
const e={admin:{query:adminLease.query,connect:async()=>adminLease},runtime:pool,role:stagingRole},objects=[];
function tracked(adapter){return {...adapter,async upload(image){objects.push({actor:Number(image.key.split('/')[0]),bucket:image.bucket,key:image.key,url:settings.source.NEXT_PUBLIC_SUPABASE_URL+'/storage/v1/object/public/'+image.bucket+'/'+image.key});receipt.objects=objects;await save();return adapter.upload(image);}};}
const covers=tracked(createSupabaseCoverStorage(config.coverStorage)),avatars=tracked(createSupabaseAvatarStorage(config.avatarStorage));
const tokens=createSessionTokens({secret:config.authSecret}),origin='http://localhost:3000';
e.user=async(name,role='reader')=>{
  const username=prefix+name;
  const {rows:[u]}=await admin.query("INSERT INTO public.users(username,email,password_hash,role) VALUES($1,$2,'SYNTHETIC_NOT_LOGIN',$3) RETURNING user_id AS id,username,role",[username,username+'@example.invalid',role]);
  await admin.query('INSERT INTO public.profiles(user_id) VALUES($1)',[u.id]);return u;
};
e.cookie=async(user)=>'novely_session='+(await tokens.sign({userId:user.id,role:user.role},86400)).token;
e.novel=async(user,slug,extra={})=>{
  const {rows:[n]}=await admin.query("INSERT INTO public.novels(author_id,title,slug,published,status,description) VALUES($1,$2,$3,$4,'ongoing','Synthetic BE05.5') RETURNING novel_id AS id,slug",[user.id,prefix+slug,prefix+'-'+slug,extra.published??true]);return n;
};
e.chapter=async(n,number,{status='published'}={})=>{
  const {rows:[c]}=await admin.query("INSERT INTO public.chapters(novel_id,chapter_number,title,status,content,published_at) VALUES($1,$2,$3,$4,'Synthetic PG17 UTF-8 nội dung',$5) RETURNING chapter_id AS id",[n.id,number,prefix+' Chapter '+number,status,status==='published'?new Date():null]);return c;
};
e.followCount=async()=> (await admin.query("SELECT count(*)::int n FROM public.follows f JOIN public.users u ON u.user_id=f.follower_id WHERE left(u.username,length($1))=$1",[prefix])).rows[0].n;
e.serve=async({client=prisma}={})=>{
  const server=createApp({config,getClient:async()=>client,coverStorage:covers,avatarStorage:avatars,logger:{error(){}}}).listen(0,'127.0.0.1');servers.push(server);await once(server,'listening');
  return async(path,{method='GET',body,cookie,headers={}}={})=>{
    const r=await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body!==undefined&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),signal:AbortSignal.timeout(90000),redirect:'error'});
    return {status:r.status,headers:r.headers,body:await r.json()};
  };
};
async function dataFingerprint(){
  const data={};await admin.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{for(const table of Object.keys(baseline.data))data[table]=(await admin.query(`SELECT count(*)::int AS count,md5(COALESCE(string_agg(h,'' ORDER BY h),'')) AS hash FROM (SELECT md5(row_to_json(t)::text) h FROM public."${table}" t) rows`)).rows[0];}
  finally{await admin.query('ROLLBACK');}return data;
}
async function cleanup(){
  const ids=(await admin.query("SELECT user_id FROM public.users WHERE left(username,length($1))=$1 AND left(email,length($1))=$1 AND email LIKE '%@example.invalid'",[prefix])).rows.map(u=>u.user_id);
  await admin.query('BEGIN');try{
    const novels=(await admin.query('SELECT novel_id FROM public.novels WHERE author_id=ANY($1::int[])',[ids])).rows.map(n=>n.novel_id);
    const chapters=(await admin.query('SELECT chapter_id FROM public.chapters WHERE novel_id=ANY($1::int[])',[novels])).rows.map(c=>c.chapter_id);
    for(const table of ['comments','chapter_likes'])await admin.query(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`,[chapters]);
    await admin.query('DELETE FROM public.chapter_contents WHERE chapter_id=ANY($1::int[])',[chapters]);
    await admin.query('DELETE FROM public.chapters WHERE chapter_id=ANY($1::int[])',[chapters]);
    for(const table of ['novel_genres','novel_likes','reviews','interact_novel','interact_novel_day'])await admin.query(`DELETE FROM public.${table} WHERE novel_id=ANY($1::int[])`,[novels]);
    await admin.query('DELETE FROM public.novels WHERE novel_id=ANY($1::int[])',[novels]);
    await admin.query('DELETE FROM public.users WHERE user_id=ANY($1::int[])',[ids]);await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
  for(const object of objects){
    assert.ok(ids.includes(object.actor));assert.match(object.key,new RegExp('^'+object.actor+'/[0-9a-f-]{36}\\.(png|jpg|webp)$','i'));
    const used=(await admin.query('SELECT EXISTS(SELECT FROM public.profiles WHERE avatar=$1) OR EXISTS(SELECT FROM public.novels WHERE cover_url=$1) AS used',[object.url])).rows[0].used;assert.equal(used,false);
    await (object.bucket==='covers'?covers:avatars).removeOwned(object.url,object.actor);
    const check=await fetch(object.url,{redirect:'error'});assert.equal(check.ok,false);await check.body?.cancel();
  }
  assert.deepEqual(await dataFingerprint(),baseline.data);receipt.cleanedUsers=ids.length;receipt.objectsCreated=objects.length;receipt.cleanup=true;
}
const t={async test(name,work){stage=name;await work();receipt.checks.push(name);await save();console.log('PASS '+name);}};
await save(); // Persist the unique cleanup namespace BEFORE creating any fixture.
try{
  assert.equal(JSON.parse(readFileSync(directory+'/apply.json','utf8')).passed,true);
  const connections=await Promise.all(Array.from({length:4},()=>pool.connect()));for(const c of connections)c.release();
  prisma=new PrismaClient({adapter:new PrismaPg(pool,{schema:'public',disposeExternalPool:false}),log:[],errorFormat:'minimal'});e.prisma=prisma;
  assert.equal(admissions,4);
  const oldClient=await pool.connect();try{await assert.rejects(verifyNovelStaging(oldClient,settings.config));}finally{oldClient.release();}
  const owner='postgres';
  const columnRights=async()=>(await admin.query("SELECT table_name,column_name,privilege_type,is_grantable FROM information_schema.column_privileges WHERE grantee=$1 AND table_schema='public' ORDER BY table_name,column_name,privilege_type",[stagingRole])).rows;
  // Same assertions, not a reduced remote rewrite. Exclude ONLY Local setup and
  // recovery test (remote recovery is controlled on failure, not during PASS).
  const source=await readFile('backend/library-tests/library.test.js','utf8');
  let body=source.slice(source.indexOf('    const a = await e.user('),source.indexOf("    await t.test('controlled inverse"));
  assert.ok(body.includes('Writer FK SET NULL')&&body.includes('microseconds')&&body.includes('rollback and both unknown'));
  body=body.replaceAll('union_reader',prefix+'union').replaceAll('backend/.local/library/local-security.json',directory+'/live-security.json')
    .replace('await import("../src/modules/novels/novels.repository.js")','novelsModule')
    .replace("await import('../src/database/verify-library-staging.js')",'libraryModule')
    .replace("(await e.admin.query('SELECT count(*)::int n FROM public.follows')).rows[0].n",'await e.followCount()');
  if(mode==='core')await new (Object.getPrototypeOf(async function(){}).constructor)('e','t','assert','readFile','mkdir','writeFile','uncertain','failAfter','owner','columnRights','novelsModule','libraryModule',body)(e,t,assert,readFile,mkdir,writeFile,uncertain,failAfter,owner,columnRights,novelsModule,{verifyAggregatePrivileges});
  else await t.test('BE03 avatar/follow and BE04 Writer novel/chapter CRUD on the new privacy role',async()=>{
    const user=await e.user('regression_reader'),other=await e.user('regression_target'),cookie=await e.cookie(user),request=await e.serve();
    for(const path of ['health','health/ready'])assert.equal((await request(path)).status,200);
    const genre=(await request('genres')).body.data.find(g=>g.genre_id>0&&g.slug==='staging-novely-fantasy');assert.ok(genre);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ioAAAAASUVORK5CYII=','base64');
    const form=new FormData();for(const[k,v]of Object.entries({title:prefix+' Novel',description:'Synthetic BE05.5 regression',genre:String(genre.genre_id)}))form.append(k,v);form.set('cover',new File([png],'synthetic.png',{type:'image/png'}));
    const created=await request('writer/novels',{method:'POST',body:form,cookie});assert.equal(created.status,201);const id=created.body.data.novelId;
    assert.equal((await request('auth/me',{cookie})).body.data.role,'author');
    const createdChapter=await request(`writer/novels/${id}/chapters`,{method:'POST',cookie,body:{title:'Synthetic chapter',content:'Synthetic draft content',intent:'draft'}});assert.equal(createdChapter.status,201);const chapter=createdChapter.body.data.chapterId;
    const content='Live PG17 đọc tiếng Việt\n\nBE05 privacy regression';
    assert.equal((await request(`writer/novels/${id}/chapters/${chapter}`,{method:'PUT',cookie,body:{title:'Published',content,intent:'publish'}})).status,200);
    const published=await request(`novels/${id}/chapters/1`);assert.equal(published.status,200);assert.equal(published.body.data.content,content);
    form.delete('cover');form.set('title',prefix+' Updated');assert.equal((await request('writer/novels/'+id,{method:'PUT',cookie,body:form})).status,200);
    const profile=new FormData();profile.set('username',user.username);profile.set('email',user.username+'@example.invalid');profile.set('bio','Synthetic live avatar');profile.set('avatar',new File([png],'avatar.png',{type:'image/png'}));
    assert.equal((await request('users/me/profile',{method:'PUT',body:profile,cookie})).status,200);
    const avatar=(await request('auth/me',{cookie})).body.data.avatar;assert.ok(avatar.startsWith(settings.source.NEXT_PUBLIC_SUPABASE_URL+'/storage/v1/object/public/avatars/'+user.id+'/'));
    for(let i=0;i<2;i++)assert.equal((await request('users/'+other.id+'/follow-toggle',{method:'POST',cookie})).status,200);
    assert.equal((await request(`writer/novels/${id}/chapters/${chapter}`,{method:'DELETE',cookie})).status,200);
    assert.equal((await request('writer/novels/'+id,{method:'DELETE',cookie})).status,200);
  });
  receipt.passed=true;
}catch(error){receipt.failure={phase:stage,name:error.name,code:error.code??null,reason:error.message?.slice(0,1600)};console.error('FAIL live PG17 gate: '+stage);process.exitCode=1;}
finally{
  for(const server of servers){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await prisma?.$disconnect();await pool.end();
  try{await cleanup();}catch(error){receipt.cleanupFailure={name:error.name,code:error.code??null};receipt.cleanup=false;receipt.passed=false;process.exitCode=1;}
  await admin.end();receipt.admittedConnections=admissions;await save();
  if(!receipt.passed||!receipt.cleanup){
    const recovery=spawnSync(process.execPath,['backend/staging-prep-tests/library-activation.mjs','recover'],{env:process.env,stdio:'inherit'});receipt.recoveryExit=recovery.status;
    if(!receipt.cleanup||recovery.status!==0)receipt.keepServersStopped=true;
    await save();
  }
  console.log(JSON.stringify({passed:receipt.passed,checks:receipt.checks.length,cleanup:receipt.cleanup,admissions,enabled:false}));
}
