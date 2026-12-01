import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {novelLocal} from '../novel-tests/helpers/local.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
import {uncertain,failAfter} from '../novel-tests/helpers/faults.js';
test('BE06 restricted LOGIN Local workflows', {timeout:120000},async t=>{
 const e=await novelLocal();
 try{
  await e.enableWrites();const owner=(await e.admin.query('SELECT current_user AS name')).rows[0].name;
  const snapshot=async client=>(await client.query(`SELECT jsonb_build_object(
   'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p WHERE schemaname='public'),
   'columns',(SELECT jsonb_agg(to_jsonb(c) ORDER BY table_name,column_name,privilege_type) FROM information_schema.column_privileges c WHERE table_schema='public' AND grantee=$1),
   'functions',(SELECT jsonb_agg(jsonb_build_object('name',p.proname,'def',pg_get_functiondef(p.oid),'acl',p.proacl) ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f')) AS value`,[e.role])).rows[0].value;
  let baseline;
  await e.admin.query('ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO pg_monitor');
  for(const file of ['be05-library-access.sql','be06-social-access.sql']){
   if(file==='be06-social-access.sql')baseline=await snapshot(e.admin);
   await e.admin.query((await readFile('database/proposals/'+file,'utf8')).replaceAll('__NOVELY_BE05_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE05_OWNER__','"'+owner+'"').replaceAll('__NOVELY_BE06_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE06_OWNER__','"'+owner+'"'));
  }
  const a=await e.user('social_a'),b=await e.user('social_b'),author=await e.user('social_author','author'),admin=await e.user('social_admin','admin');
  const n=await e.novel(author,'social-story'),ch=await e.chapter(n,1),cookie=await e.cookie(a),bc=await e.cookie(b),ac=await e.cookie(author),mc=await e.cookie(admin);
  const request=await e.serve({socialEnabled:true,libraryPrivacy:true});
  const call=(path,method='GET',body,c=cookie,headers={})=>request(path,{method,body,cookie:c,headers});
  const functions=(await e.admin.query(`SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS "securityDefiner",p.prorettype::regtype::text AS "returnType",p.proargnames AS names,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS "definitionSha256",p.oid::regprocedure::text AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'novely_be06_%' ORDER BY p.proname`)).rows;
  const socialFunctions=functions.map(f=>({...f,signature:'public.'+f.signature}));
  const candidate=JSON.parse(await readFile('backend/src/database/staging-social-plan.json','utf8'));assert.deepEqual(socialFunctions,candidate.socialFunctions);
  await t.test('definer exact ACL/hash, PUBLIC/default/owner/path guards and no direct counter writes',async()=>{
   await verifySocialPrivileges(e.runtime,candidate.socialFunctions,e.role);
   for(const change of ['GRANT EXECUTE ON FUNCTION public.novely_be06_view(integer) TO PUBLIC','ALTER FUNCTION public.novely_be06_view(integer) SECURITY INVOKER',"ALTER FUNCTION public.novely_be06_view(integer) SET search_path=public",`ALTER FUNCTION public.novely_be06_view(integer) OWNER TO "${e.role}"`]){
    const c=await e.admin.connect();try{await c.query('BEGIN');await c.query(change);await assert.rejects(()=>verifySocialPrivileges(c,candidate.socialFunctions,e.role));}finally{await c.query('ROLLBACK');c.release();}
   }
   await assert.rejects(()=>e.runtime.query('UPDATE public.chapters SET count_view=42 WHERE chapter_id=$1',[ch.id]),x=>x.code==='42501');
   await assert.rejects(()=>e.runtime.query('SELECT user_id FROM public.novel_likes'),x=>x.code==='42501');
   await assert.rejects(()=>e.runtime.query('SELECT content FROM public.comments'),x=>x.code==='42501');
   assert.deepEqual((await e.runtime.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0],{rolsuper:false,rolbypassrls:false});
  });
  await t.test('8 like APIs, duplicate/concurrency, reader counter trigger and daily event semantics',async()=>{
   for(const [kind,id]of [['novels',n.id],['chapters',ch.id]]){
    const path=`${kind}/${id}/likes`;
    assert.equal((await call(path,'GET',undefined,null)).body.data.count,0);
    const results=await Promise.all(Array.from({length:4},()=>call(path+'/me','PUT',{})));assert.ok(results.every(r=>r.status===200),JSON.stringify(results));
    assert.equal((await call(path+'/me')).body.data.liked,true);assert.equal((await call(path)).body.data.count,1);
    assert.equal((await call(path+'/me','PUT',{},bc)).status,200);
    assert.equal((await call(path+'/me','DELETE')).body.data.count,1);await call(path+'/me','DELETE');
    assert.equal((await call(path)).body.data.count,1);
    await call(path+'/me','PUT');
   }
   assert.equal((await e.admin.query('SELECT count_like FROM public.interact_novel_day WHERE novel_id=$1',[n.id])).rows[0].count_like,3);
  });
  let root,reply;
  await t.test('comments Unicode, BigInt, reply depth, edit, moderation, tombstone and counters',async()=>{
   let r=await call(`chapters/${ch.id}/comments`,'POST',{content:'🌿'.repeat(1500)});assert.equal(r.status,201,JSON.stringify(r));root=r.body.data.id;assert.equal(typeof root,'string');
   assert.equal((await call(`chapters/${ch.id}/comments`,'POST',{content:'🌿'.repeat(1501)})).status,400);
   r=await call(`chapters/${ch.id}/comments`,'POST',{content:'Reply',parentId:root},bc);assert.equal(r.status,201);reply=r.body.data.id;
   assert.equal((await call(`chapters/${ch.id}/comments`,'POST',{content:'Too deep',parentId:reply})).status,409);
   assert.equal((await call('comments/'+root,'PATCH',{content:'Edited'},ac)).status,403);
   assert.equal((await call('comments/'+root,'PATCH',{content:'Edited'})).status,200);
   assert.equal((await call('comments/'+root,'DELETE',{},mc)).status,200);
   await call('comments/'+root,'DELETE',{},mc);
   r=await call(`chapters/${ch.id}/comments`);assert.equal(r.body.data[0].author,null);assert.equal(r.body.data[0].content,null);
   assert.equal((await call(`chapters/${ch.id}/comments?parentId=${root}`)).body.data[0].id,reply);
   assert.equal((await e.admin.query('SELECT count_comment FROM public.chapters WHERE chapter_id=$1',[ch.id])).rows[0].count_comment,1);
  });
  await t.test('reviews upsert unique, self-review, null, bounds and own deletion',async()=>{
   const path=`novels/${n.id}/reviews`;
   assert.equal((await call(path+'/me','PUT',{rating:5},ac)).status,403);
   const results=await Promise.all([call(path+'/me','PUT',{rating:4,content:null}),call(path+'/me','PUT',{rating:5,content:'Review'})]);assert.ok(results.every(r=>r.status===200),JSON.stringify(results));
   assert.equal((await call(path)).body.data.summary.count,1);assert.equal((await call(path+'/me')).body.data.author.id,a.id);
   assert.equal((await call(path+'/me','PUT',{rating:6})).status,400);
   await call(path+'/me','DELETE');assert.equal((await call(path+'/me')).body.data,null);
  });
  await t.test('guest views atomic, Origin and no implicit GET tracking',async()=>{
   const path=`chapters/${ch.id}/views`;
   assert.equal((await call(path,'POST',{},null,{Origin:'https://attacker.invalid'})).status,403);
   assert.equal((await call(path,'POST',{},null)).status,200);
   const r=(await e.admin.query('SELECT c.count_view,s.view,d.count_view AS daily,s.gender_other FROM public.chapters c JOIN public.interact_novel s USING(novel_id) JOIN public.interact_novel_day d USING(novel_id) WHERE c.chapter_id=$1',[ch.id])).rows[0];assert.deepEqual(r,{count_view:1,view:'1',daily:1,gender_other:0});
   await e.admin.query('UPDATE public.chapters SET count_view=2147483647 WHERE chapter_id=$1',[ch.id]);assert.equal((await call(path,'POST',{},null)).status,409);
   assert.equal((await e.admin.query('SELECT view FROM public.interact_novel WHERE novel_id=$1',[n.id])).rows[0].view,'1');
  });
  await t.test('rollback and unknown commit never replay; unpublished own removal; session and mass assignment',async()=>{
   const fresh=await e.novel(author,'social-fault'),p=`novels/${fresh.id}/likes/me`;
   const rollback=await e.serve({socialEnabled:true,client:failAfter(e.prisma,/novely_be06_like/)});
   assert.ok((await rollback(p,{method:'PUT',cookie,body:{}})).status>=400);
   assert.equal((await call(`novels/${fresh.id}/likes`)).body.data.count,0);
   const unknown=await e.serve({socialEnabled:true,client:uncertain(e.prisma)});
   assert.equal((await unknown(p,{method:'PUT',cookie,body:{}})).body.error.code,'COMMIT_OUTCOME_UNKNOWN');
   assert.equal((await call(`novels/${fresh.id}/likes`)).body.data.count,1);
   await e.admin.query('UPDATE public.novels SET published=false WHERE novel_id=$1',[fresh.id]);
   assert.equal((await call(`novels/${fresh.id}/likes`)).status,404);const hidden=await call(p,'DELETE');assert.deepEqual(hidden.body.data,{novelId:fresh.id,liked:false});
   assert.equal((await call(p,'PUT',{},null)).status,401);
   assert.equal((await call(`novels/${n.id}/likes/me`,'PUT',{actorId:b.id})).status,400);
   assert.equal((await e.runtime.query("SELECT NULLIF(current_setting('novely.actor_id',true),'') AS actor")).rows[0].actor,null);
  });
  await t.test('legacy deep threads and bigint, membership, deleted parent, admin cannot edit',async()=>{
   const legacy='9007199254740993';
   await e.admin.query("INSERT INTO public.comments(comment_id,user_id,chapter_id,parent_id,content) OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,'Legacy deeper')",[legacy,a.id,ch.id,reply]);
   assert.equal((await call(`chapters/${ch.id}/comments?parentId=${reply}`)).body.data[0].id,legacy);
   assert.equal((await call('comments/'+legacy,'PATCH',{content:'Legacy edit'})).body.data.id,legacy);
   assert.equal((await call('comments/'+legacy,'PATCH',{content:'Fake edit'},mc)).status,403);
   assert.equal((await call(`chapters/${ch.id}/comments`,'POST',{content:'Deleted parent',parentId:root})).body.error.code,'PARENT_DELETED');
   const wrong=await e.chapter(n,2);
   assert.equal((await call(`chapters/${wrong.id}/comments`,'POST',{content:'Cross chapter',parentId:reply})).status,404);
   for(const id of ['0','-1','1e0','9223372036854775808'])assert.equal((await call('comments/'+id,'DELETE')).status,400);
   assert.equal((await call(`chapters/${ch.id}/comments?limit=101`)).status,400);
  });
  await t.test('review/profile/top-rated, publication, direct SQL input and actor boundaries',async()=>{
   const p=`novels/${n.id}/reviews/me`;
   assert.equal((await call(p,'PUT',{rating:5,content:'🌿'.repeat(3000)})).status,200);
   assert.equal((await call(p,'PUT',{rating:5,content:'🌿'.repeat(3001)})).status,400);
   assert.ok((await call(`users/${a.id}/profile`)).body.data.reviews.some(r=>r.rating===5));
   assert.equal((await call(`novels/${n.id}/reviews`)).body.data.summary.average,5);
   assert.ok((await call('catalog/home')).body.data.find(s=>s.key==='top-rated'));
   await assert.rejects(()=>e.runtime.query("SELECT public.novely_be06_like('novel',$1,'put')",[n.id]),x=>x.message==='UNAUTHORIZED');
   await e.admin.query('UPDATE public.novels SET published=false WHERE novel_id=$1',[n.id]);
   assert.equal((await call(p,'PUT',{rating:4})).status,404);
   assert.deepEqual((await call(p,'DELETE')).body.data,{deleted:true});
   assert.equal((await call(`chapters/${ch.id}/views`,'POST',{},null)).status,404);
   await e.admin.query('UPDATE public.novels SET published=true WHERE novel_id=$1',[n.id]);
  });
  await t.test('union BE05 SQL isolation, CAS, aggregates, FK cleanup and Writer interaction race',async()=>{
   const fresh=await e.novel(author,'social-delete'),chapter=await e.chapter(fresh,1),other=await e.novel(author,'social-preserve'),oc=await e.chapter(other,1);
   const progress=`reading/progress/${fresh.id}`,body={chapterId:chapter.id,progress:0.7,scrollPosition:40,expectedVersion:null};
   const first=await call(progress,'PUT',body);assert.equal(first.status,200);assert.match(first.body.data.version,/\.\d{6}Z$/);
   assert.equal((await call(progress,'PUT',{...body,progress:0.2})).status,409);
   await call(`library/bookshelves/${fresh.id}`,'PUT',{},cookie);await call(`library/bookshelves/${fresh.id}`,'PUT',{},bc);
   await call(`reading/progress/${fresh.id}`,'PUT',body,bc);
   assert.equal((await call(`writer/novels/${fresh.id}/statistics`,'GET',undefined,ac)).body.data.readers,2);
   assert.equal((await e.admin.query('SELECT public.novely_be05_bookshelf_count($1) n',[fresh.id])).rows[0].n,2);
   const c=await e.runtime.connect();try{await c.query('BEGIN');await c.query("SELECT set_config('novely.actor_id',$1,true)",[String(a.id)]);
    assert.equal((await c.query('SELECT user_id FROM public.reading_progress WHERE user_id=$1',[b.id])).rowCount,0);
    assert.equal((await c.query('DELETE FROM public.bookshelves WHERE user_id=$1',[b.id])).rowCount,0);
   }finally{await c.query('ROLLBACK');c.release();}
   await call(`chapters/${chapter.id}/comments`,'POST',{content:'A'});await call(`chapters/${chapter.id}/likes/me`,'PUT',{},bc);
   await e.chapter(fresh,2);
   assert.equal((await call(`writer/novels/${fresh.id}/chapters/${chapter.id}`,'DELETE',undefined,ac)).status,200);
   assert.equal((await call(progress)).body.data.chapterId,null);assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.chapter_likes WHERE chapter_id=$1',[chapter.id])).rows[0].n,0);
   const race=await e.chapter(fresh,3);const results=await Promise.all([call(`chapters/${race.id}/comments`,'POST',{content:'Race'}),call(`writer/novels/${fresh.id}`,'DELETE',undefined,ac)]);
   assert.ok([201,404].includes(results[0].status),JSON.stringify(results));assert.equal(results[1].status,200);
   assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.chapters WHERE chapter_id=$1',[oc.id])).rows[0].n,1);
   assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.reading_progress WHERE novel_id=$1',[fresh.id])).rows[0].n,0);
  });
  await t.test('daily overflow rolls back trigger and all view counters; concurrent guest accepted events',async()=>{
   const fresh=await e.novel(author,'social-overflow'),chapter=await e.chapter(fresh,1);
   const views=`chapters/${chapter.id}/views`;
   const results=await Promise.all(Array.from({length:4},()=>call(views,'POST',{},null)));assert.ok(results.every(r=>r.status===200));
   await e.admin.query('UPDATE public.interact_novel_day SET count_view=2147483647,count_like=2147483647 WHERE novel_id=$1',[fresh.id]);
   assert.equal((await call(views,'POST',{},null)).status,409);
   assert.equal((await e.admin.query('SELECT count_view FROM public.chapters WHERE chapter_id=$1',[chapter.id])).rows[0].count_view,4);
   assert.equal((await e.admin.query('SELECT view FROM public.interact_novel WHERE novel_id=$1',[fresh.id])).rows[0].view,'4');
   assert.equal((await call(`novels/${fresh.id}/likes/me`,'PUT',{})).status,409);
   assert.equal((await call(`novels/${fresh.id}/likes`)).body.data.count,0);
   assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.novel_likes WHERE novel_id=$1',[fresh.id])).rows[0].n,0);
   assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.novels n WHERE count_like<>(SELECT count(*) FROM public.novel_likes l WHERE l.novel_id=n.novel_id)')).rows[0].n,0);
   assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.chapters c WHERE count_like<>(SELECT count(*) FROM public.chapter_likes l WHERE l.chapter_id=c.chapter_id) OR count_comment<>(SELECT count(*) FROM public.comments m WHERE m.chapter_id=c.chapter_id AND m.deleted_at IS NULL)')).rows[0].n,0);
  });
  await t.test('exact controlled recovery restores pre-Social rights without changing BE05 policies',async()=>{
   const c=await e.admin.connect();try{await c.query('BEGIN');await c.query(await readFile('database/proposals/be06-social-recovery.sql','utf8'));assert.deepEqual(await snapshot(c),baseline);assert.equal((await c.query("SELECT count(*)::int n FROM pg_proc WHERE proname LIKE 'novely_be06_%'")).rows[0].n,0);assert.equal((await c.query("SELECT count(*)::int n FROM pg_policies WHERE policyname LIKE 'be05_%'")).rows[0].n,8);}finally{await c.query('ROLLBACK');c.release();}
   await verifySocialPrivileges(e.runtime,candidate.socialFunctions,e.role);
  });
 }finally{await e.close();}
});
