import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { novelLocal } from "../novel-tests/helpers/local.js";
import { uncertain, failAfter } from "../novel-tests/helpers/faults.js";

test("BE05.2–4 Local APIs, microsecond CAS and LOGIN privacy", { timeout: 120000 }, async t => {
  const e = await novelLocal();
  try {
    await e.enableWrites();
    const baselinePolicies=(await e.admin.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename IN ('bookshelves','reading_progress') ORDER BY tablename,policyname")).rows;
    const columnRights=async()=>(await e.admin.query("SELECT table_name,column_name,privilege_type,is_grantable FROM information_schema.column_privileges WHERE grantee=$1 AND table_schema='public' ORDER BY table_name,column_name,privilege_type",[e.role])).rows;
    const baselineColumns=await columnRights();
    // Simulate Supabase named default ACLs on NEW objects in this disposable DB.
    await e.admin.query('ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO pg_monitor');
    const owner = (await e.admin.query("SELECT current_user AS name")).rows[0].name;
    const sql = (await readFile("database/proposals/be05-library-access.sql", "utf8"))
      .replaceAll("__NOVELY_BE05_ROLE__", '"' + e.role + '"').replaceAll("__NOVELY_BE05_OWNER__", '"' + owner + '"');
    await e.admin.query("BEGIN");
    try { await e.admin.query(sql); await e.admin.query("COMMIT"); } catch (error) { await e.admin.query("ROLLBACK"); throw error; }
    const a = await e.user("library_a"), b = await e.user("library_b"), author = await e.user("library_author", "author"), admin = await e.user("library_admin", "admin");
    const n = await e.novel(author, "library-public"), other = await e.novel(author, "library-other"), draft = await e.novel(author, "library-draft", { published: false });
    const ch = await e.chapter(n, 1), ch2 = await e.chapter(n, 2), wrong = await e.chapter(other, 1), hidden = await e.chapter(n, 3, { status: "draft" });
    const ac = await e.cookie(a), bc = await e.cookie(b), wc = await e.cookie(author), adminCookie = await e.cookie(admin);
    const request = await e.serve({ libraryPrivacy: true });
    const shelf = "library/bookshelves/" + n.id, progress = "reading/progress/" + n.id;
    const input = { chapterId: ch.id, progress: 0.25, scrollPosition: 120, expectedVersion: null };
    const call = (path, method, body, cookie = ac) => request(path, { method, body, cookie });
    let token;
    await t.test("LOGIN identity, no bypass/ownership; guest and all mutation Origin checks", async () => {
      assert.equal((await e.runtime.query("SELECT current_user AS role")).rows[0].role, e.role);
      const role = (await e.admin.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=$1", [e.role])).rows[0];
      assert.deepEqual(role, { rolsuper: false, rolbypassrls: false });
      for (const path of ["library/bookshelves", shelf, "reading/history", progress]) assert.equal((await request(path)).status, 401);
      for (const [path, method, body] of [[shelf,"PUT",{}],[shelf,"PATCH",{readingStatus:null}],[shelf,"DELETE"], [progress,"PUT",input], [progress,"DELETE",{expectedVersion:"2026-01-01T00:00:00.000001Z"}], ["reading/history","DELETE"]]) {
        assert.equal((await request(path,{method,body,cookie:ac,headers:{Origin:"https://attacker.invalid"}})).status,403);
        assert.equal((await request(path,{method,body})).status,401);
      }
    });
    await t.test("bookshelf default, NULL legacy, status, idempotency and concurrent saves", async () => {
      assert.equal((await call(shelf,"GET")).body.data.saved,false);
      const created = await call(shelf,"PUT",{}); assert.equal(created.status,200); assert.equal(created.body.data.readingStatus,"plan_to_read");
      const again = await call(shelf,"PUT",{}); assert.deepEqual(again.body.data,created.body.data);
      for(const r of await Promise.all(Array.from({length:4},()=>call(shelf,"PUT",{})))) assert.equal(r.status,200);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM public.bookshelves WHERE user_id=$1 AND novel_id=$2",[a.id,n.id])).rows[0].n,1);
      assert.equal((await call(shelf,"PATCH",{readingStatus:null})).body.data.readingStatus,null);
      assert.equal((await call(shelf,"PUT",{})).body.data.readingStatus,null);
      const list = await call("library/bookshelves?readingStatus=unknown&page=1&limit=1&q=library","GET");
      assert.equal(list.body.meta.total,1); assert.equal(list.body.data[0].readingStatus,null);
      assert.equal((await call('library/bookshelves?q=library_author','GET')).body.meta.total,1);
      assert.equal((await call('library/bookshelves?q=%25','GET')).body.meta.total,0);
      assert.equal((await call('library/bookshelves?q='+encodeURIComponent("' OR 1=1 --"),'GET')).body.meta.total,0);
      assert.equal((await call(shelf,"PATCH",{readingStatus:"completed"})).body.data.readingStatus,"completed");
      assert.equal((await call("library/bookshelves/"+other.id,"PATCH",{readingStatus:"reading"})).status,404);
      const legacy=await e.novel(author,'legacy-null-status');
      await e.admin.query('INSERT INTO public.bookshelves(user_id,novel_id,reading_status) VALUES($1,$2,NULL)',[a.id,legacy.id]);
      assert.equal((await call('library/bookshelves/'+legacy.id,'GET')).body.data.item.readingStatus,null);
      assert.equal((await call('library/bookshelves/'+legacy.id,'PUT',{})).body.data.readingStatus,null);
      await call('library/bookshelves/'+legacy.id,'DELETE');
    });
    await t.test('BE03 register/login/me/profile/follow work on the union privacy role',async()=>{
      const registration=await request('auth/register',{method:'POST',body:{username:'union_reader',email:'union_reader@example.invalid',password:'Synthetic-only!',confirmPassword:'Synthetic-only!',agreeTerms:true}});
      assert.equal(registration.status,201);
      const login=await request('auth/login',{method:'POST',body:{identifier:'union_reader',password:'Synthetic-only!'}});assert.equal(login.status,200);
      const cookie=login.headers.getSetCookie()[0].split(';')[0];
      assert.equal((await call('auth/me','GET',undefined,cookie)).body.data.username,'union_reader');
      const profile=await call('users/me/profile','PUT',{username:'union_reader',email:'union_reader@example.invalid',bio:'Synthetic union profile'},cookie);assert.equal(profile.status,200);
      for(let i=0;i<2;i++)assert.equal((await call('users/'+b.id+'/follow-toggle','POST',undefined,cookie)).status,200);
      assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.follows')).rows[0].n,0);
    });
    await t.test("validation, mass assignment, unpublished and strict IDs", async () => {
      for(const body of [{userId:b.id},{readingStatus:"invalid"},{readingStatus:"reading",role:"admin"}]) assert.equal((await call(shelf,"PUT",body)).status,400);
      for(const path of [shelf,'reading/history'])assert.equal((await call(path,'DELETE',{userId:b.id})).status,400);
      for(const q of ["page=0","limit=101","page[]=1","unknown=x","q="+"a".repeat(101)]) assert.equal((await call("library/bookshelves?"+q,"GET")).status,400);
      for(const id of [0,-1,"1e0",2147483648]) assert.equal((await call("library/bookshelves/"+id,"PUT",{})).status,400);
      assert.equal((await call("library/bookshelves/"+draft.id,"PUT",{})).status,404);
      for(const body of [{...input,progress:-0.1},{...input,progress:1.01},{...input,progress:"0.5"},{...input,scrollPosition:-1},{...input,scrollPosition:1.2},{...input,scrollPosition:2147483648},{...input,chapterId:null},{...input,actorId:a.id}]) assert.equal((await call(progress,"PUT",body)).status,400);
      for(const chapterId of [wrong.id,hidden.id,2147483647]) assert.equal((await call(progress,"PUT",{...input,chapterId})).status,404);
    });
    await t.test("concurrent first insert, CAS, reading backwards and boundary values", async () => {
      assert.equal((await call(progress,"GET")).body.data,null);
      const first = await Promise.all([call(progress,"PUT",input),call(progress,"PUT",input)]);
      assert.deepEqual(first.map(r=>r.status).sort(),[200,409]);
      token = first.find(r=>r.status===200).body.data.version;
      assert.match(token,/\.\d{6}Z$/);
      let result = await call(progress,"PUT",{...input,chapterId:ch2.id,progress:1,scrollPosition:2147483647,expectedVersion:token});
      assert.equal(result.status,200); const next=result.body.data.version;assert.notEqual(next,token);
      assert.equal((await call(progress,"PUT",{...input,expectedVersion:token})).status,409);
      result=await call(progress,"PUT",{...input,progress:0,scrollPosition:0,expectedVersion:next});
      assert.equal(result.status,200);assert.equal(result.body.data.chapterId,ch.id);assert.equal(result.body.data.progress,0);token=result.body.data.version;
      const history=await call("reading/history?page=1&limit=1&q=library","GET");assert.equal(history.body.meta.total,1);assert.equal(history.body.data[0].position.version,token);
    });
    await t.test("PostgreSQL microseconds never round through JS milliseconds", async () => {
      await e.admin.query("UPDATE public.reading_progress SET last_read_at='2026-01-01 00:00:00.123456+00' WHERE user_id=$1 AND novel_id=$2",[a.id,n.id]);
      const row=(await call(progress,"GET")).body.data;assert.equal(row.version,"2026-01-01T00:00:00.123456Z");
      assert.equal((await call(progress,"PUT",{...input,expectedVersion:"2026-01-01T00:00:00.123000Z"})).status,409);
      const result=await call(progress,"PUT",{...input,expectedVersion:row.version});assert.equal(result.status,200);token=result.body.data.version;
      const races=await Promise.all([call(progress,'PUT',{...input,progress:0.5,expectedVersion:token}),call(progress,'PUT',{...input,progress:0.75,expectedVersion:token})]);
      assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);token=races.find(r=>r.status===200).body.data.version;
    });
    await t.test("own-only direct SQL, no actor, aggregate counts across readers and pool isolation", async () => {
      assert.equal((await call(shelf,"PUT",{},bc)).status,200);
      assert.equal((await call(progress,"PUT",input,bc)).status,200);
      const c=await e.runtime.connect();try{
        assert.equal((await c.query("SELECT count(*)::int n FROM public.reading_progress")).rows[0].n,0);
        assert.equal((await c.query('UPDATE public.reading_progress SET progress_percent=1')).rowCount,0);
        assert.equal((await c.query('DELETE FROM public.bookshelves')).rowCount,0);
        await c.query("BEGIN");await c.query("SELECT set_config('novely.actor_id',$1,true)",[String(a.id)]);
        for(const table of ["bookshelves","reading_progress"]){
          assert.equal((await c.query(`SELECT user_id FROM public.${table} WHERE user_id=$1`,[b.id])).rowCount,0);
          assert.equal((await c.query(`DELETE FROM public.${table} WHERE user_id=$1`,[b.id])).rowCount,0);
        }
        assert.equal((await c.query("UPDATE public.reading_progress SET progress_percent=1 WHERE user_id=$1",[b.id])).rowCount,0);
        assert.equal((await c.query("UPDATE public.bookshelves SET reading_status='dropped' WHERE user_id=$1",[b.id])).rowCount,0);
        assert.equal((await c.query("SELECT public.novely_be05_bookshelf_count($1) n",[n.id])).rows[0].n,2);
        await assert.rejects(c.query("SELECT public.novely_be05_reader_count($1)",[n.id]),e=>e.code==="42501");
        await c.query("ROLLBACK");assert.equal((await c.query("SELECT count(*)::int n FROM public.bookshelves")).rows[0].n,0);
        await c.query("BEGIN");await c.query("SELECT set_config('novely.actor_id',$1,true)",[String(a.id)]);
        await assert.rejects(c.query("INSERT INTO public.bookshelves(user_id,novel_id,reading_status) VALUES($1,$2,'reading')",[b.id,other.id]),e=>e.code==="42501");await c.query("ROLLBACK");
        await c.query('BEGIN');await c.query("SELECT set_config('novely.actor_id',$1,true)",[String(a.id)]);
        await assert.rejects(c.query('INSERT INTO public.reading_progress(user_id,novel_id,chapter_id) VALUES($1,$2,$3)',[b.id,other.id,wrong.id]),e=>e.code==='42501');await c.query('ROLLBACK');
      }finally{c.release();}
      for(const cookie of [wc,adminCookie]){
        const stats=await call("writer/novels/"+n.id+"/statistics","GET",undefined,cookie);assert.equal(stats.status,200);assert.equal(stats.body.data.readers,2);
      }
      const home=await call("catalog/home","GET");assert.equal(home.status,200);
      const {createNovelsRepository}=await import("../src/modules/novels/novels.repository.js");
      assert.equal((await createNovelsRepository({getClient:async()=>e.prisma,libraryPrivacy:true}).home()).find(x=>x.novel_id===n.id).bookshelf_count,2);
      assert.equal((await call("writer/novels/"+n.id+"/statistics","GET",undefined,ac)).status,403);
      assert.equal((await e.runtime.query("SELECT public.novely_be05_bookshelf_count($1) n",[draft.id])).rows[0].n,0);
      const contexts=await Promise.all(Array.from({length:3},()=>e.runtime.query("SELECT NULLIF(current_setting('novely.actor_id',true),'') AS actor")));
      assert.ok(contexts.every(c=>c.rows[0].actor===null));
    });
    await t.test("rollback and both unknown commit outcomes do not replay mutations", async () => {
      const broken=await e.serve({client:failAfter(e.prisma,/INSERT INTO public.bookshelves/),libraryPrivacy:true});
      assert.equal((await broken("library/bookshelves/"+other.id,{method:"PUT",body:{},cookie:ac})).status,409);
      assert.equal((await call("library/bookshelves/"+other.id,"GET")).body.data.saved,false);
      for(const rollback of [true,false]){
        const unknown=await e.serve({client:uncertain(e.prisma,rollback),libraryPrivacy:true});
        const got=await unknown("library/bookshelves/"+other.id,{method:"PUT",body:{},cookie:ac});assert.equal(got.status,503);assert.equal(got.body.error.code,"COMMIT_OUTCOME_UNKNOWN");
        assert.equal((await call("library/bookshelves/"+other.id,"GET")).body.data.saved,!rollback);
        const path='reading/progress/'+other.id;
        const unknownProgress=await unknown(path,{method:'PUT',body:{...input,chapterId:wrong.id},cookie:ac});
        assert.equal(unknownProgress.status,503);assert.equal(unknownProgress.body.error.code,'COMMIT_OUTCOME_UNKNOWN');
        const state=(await call(path,'GET')).body.data;assert.equal(Boolean(state),!rollback);
        if(state)assert.equal((await call(path,'DELETE',{expectedVersion:state.version})).status,200);
      }
    });
    await t.test("nullable chapter reset, stale deletion, idempotent remove and clear history independence", async () => {
      await e.admin.query('UPDATE public.novels SET published=false WHERE novel_id=$1',[n.id]);
      assert.equal((await call(progress,'GET')).body.data,null);
      assert.equal((await call('reading/history','GET')).body.meta.total,0);
      assert.equal((await call(shelf,'GET')).body.data.saved,false);
      assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.reading_progress WHERE novel_id=$1',[n.id])).rows[0].n,2);
      await e.admin.query('UPDATE public.novels SET published=true WHERE novel_id=$1',[n.id]);
      assert.equal((await call(progress,"DELETE",{expectedVersion:"2026-01-01T00:00:00.000000Z"})).status,409);
      const reset=await call(progress,"PUT",{chapterId:null,progress:0,scrollPosition:0,expectedVersion:token});assert.equal(reset.status,200);assert.equal(reset.body.data.canResume,false);token=reset.body.data.version;
      assert.equal((await call(progress,"DELETE",{expectedVersion:token})).status,200);
      assert.equal((await call(progress,"DELETE",{expectedVersion:token})).status,200);
      assert.equal((await call(progress,"PUT",{...input,expectedVersion:token})).status,409);
      assert.equal((await call(progress,"PUT",input)).status,200);
      assert.equal((await call("reading/history","DELETE")).body.data.deletedCount,1);
      assert.equal((await call(shelf,"GET")).body.data.saved,true);
      assert.equal((await call(progress,"GET")).body.data,null);
      assert.equal((await call(progress,"GET",undefined,bc)).body.data.chapterId,ch.id);
      assert.equal((await call(shelf,"DELETE")).status,200);assert.equal((await call(shelf,"DELETE")).status,200);
    });
    await t.test("Writer FK SET NULL and cascades under actual LOGIN preserve another novel", async () => {
      await call("library/bookshelves/"+other.id,"PUT",{},bc);
      await call("reading/progress/"+other.id,"PUT",{...input,chapterId:wrong.id},bc);
      const before=(await e.admin.query("SELECT progress_percent,scroll_position FROM public.reading_progress WHERE user_id=$1 AND novel_id=$2",[b.id,n.id])).rows[0];
      const deleted=await call(`writer/novels/${n.id}/chapters/${ch.id}`,"DELETE",undefined,wc);assert.equal(deleted.status,200,JSON.stringify(deleted.body));
      const row=(await e.admin.query("SELECT chapter_id,progress_percent,scroll_position FROM public.reading_progress WHERE user_id=$1 AND novel_id=$2",[b.id,n.id])).rows[0];
      assert.deepEqual(row,{chapter_id:null,...before});
      const dto=(await call(progress,"GET",undefined,bc)).body.data;assert.equal(dto.canResume,false);assert.equal(dto.resumeHref,null);
      assert.equal((await call("writer/novels/"+n.id,"DELETE",undefined,wc)).status,200);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM public.bookshelves WHERE novel_id=$1",[n.id])).rows[0].n,0);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM public.reading_progress WHERE novel_id=$1",[n.id])).rows[0].n,0);
      assert.equal((await call("reading/progress/"+other.id,"GET",undefined,bc)).body.data.chapterId,wrong.id);
    });
    await t.test('Library progress and Writer deletion coordinate without opening foreign UPDATE policies',async()=>{
      const race=await e.novel(author,'library-delete-race'),chapter=await e.chapter(race,1);
      const [save,remove]=await Promise.all([call('reading/progress/'+race.id,'PUT',{...input,chapterId:chapter.id}),call('writer/novels/'+race.id,'DELETE',undefined,wc)]);
      assert.ok([200,404].includes(save.status),JSON.stringify(save.body));assert.equal(remove.status,200);
      assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.reading_progress WHERE novel_id=$1',[race.id])).rows[0].n,0);
    });
    await t.test("exact new security metadata and receipts; no broad private policies survive",async()=>{
      const plan=JSON.parse(await readFile('backend/src/database/staging-library-plan.json','utf8'));
      const effective=(await columnRights()).map(r=>`${r.table_name}.${r.column_name}.${r.privilege_type}`).sort();
      const expected=Object.entries(plan.columns).flatMap(([table,ops])=>Object.entries(ops).flatMap(([op,columns])=>columns.map(column=>`${table}.${column}.${op}`))).sort();
      assert.deepEqual(effective,expected);assert.equal(effective.length,156);
      const rights=(await e.admin.query("SELECT c.relname,has_table_privilege($1,c.oid,'DELETE') del,has_table_privilege($1,c.oid,'SELECT,INSERT,UPDATE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') broad FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' ORDER BY c.relname",[e.role])).rows;
      assert.ok(rights.every(r=>!r.broad));assert.deepEqual(rights.filter(r=>r.del).map(r=>r.relname).sort(),[...plan.deleteTables].sort());
      assert.ok((await e.admin.query("SELECT has_sequence_privilege($1,c.oid,'USAGE,SELECT,UPDATE') extra FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='S'",[e.role])).rows.every(r=>!r.extra));
      const policies=(await e.admin.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename IN ('bookshelves','reading_progress') ORDER BY tablename,policyname")).rows;
      assert.equal(policies.length,8);assert.ok(policies.every(p=>p.policyname.startsWith("be05_")&&p.roles.length===1&&p.roles[0]===e.role));
      const functions=(await e.admin.query(`SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,pg_get_userbyid(p.proowner) AS owner,
        p.prosecdef AS "securityDefiner",p.prorettype::regtype::text AS "returnType",p.proconfig AS settings,
        encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS "definitionSha256"
        FROM pg_proc p WHERE p.proname LIKE 'novely_be05_%' ORDER BY p.proname`)).rows;
      assert.equal(functions.length,2);assert.ok(functions.every(f=>f.owner===owner&&f.securityDefiner&&JSON.stringify(f.settings)==='["search_path=pg_catalog"]'));
      const acl=(await e.admin.query(`SELECT p.proname,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,a.privilege_type,a.is_grantable
        FROM pg_proc p,LATERAL aclexplode(p.proacl) a WHERE p.proname LIKE 'novely_be05_%'`)).rows;
      assert.equal(acl.length,4);assert.ok(acl.every(x=>[owner,e.role].includes(x.grantee)&&x.privilege_type==='EXECUTE'&&(x.grantee===owner||!x.is_grantable)));
      const {verifyAggregatePrivileges}=await import('../src/database/verify-library-staging.js');
      await verifyAggregatePrivileges(e.runtime,undefined,e.role);
      for(const signature of ['public.novely_be05_bookshelf_count(integer)','public.novely_be05_reader_count(integer)']){
        const publicGrant=(await e.admin.query("SELECT EXISTS(SELECT FROM pg_proc p,LATERAL aclexplode(p.proacl) a WHERE p.oid=$1::regprocedure AND a.grantee=0) AS present",[signature])).rows[0];assert.equal(publicGrant.present,false);
      }
      for(const sql of ["GRANT EXECUTE ON FUNCTION public.novely_be05_reader_count(integer) TO PUBLIC", "ALTER FUNCTION public.novely_be05_reader_count(integer) SECURITY INVOKER", "ALTER FUNCTION public.novely_be05_reader_count(integer) SET search_path=public"]){
        const c=await e.admin.connect();try{await c.query('BEGIN');await c.query(sql);
          await assert.rejects(verifyAggregatePrivileges(c,undefined,e.role));
        }finally{await c.query('ROLLBACK');c.release();}
      }
      await mkdir("backend/.local/library",{recursive:true});
      await writeFile("backend/.local/library/local-security.json",JSON.stringify({version:(await e.admin.query("SHOW server_version")).rows[0].server_version,
        policies:policies.map(p=>({...p,roles:["novely_auth_staging"]})),functions:functions.map(f=>({...f,owner:"postgres"})),acl:acl.map(x=>({...x,grantee:x.grantee===e.role?"novely_auth_staging":"postgres"}))},null,2));
    });
    await t.test('controlled inverse restores exact BE04 column ACL/policies without losing personal rows',async()=>{
      const before=(await e.admin.query('SELECT user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at::text FROM public.reading_progress ORDER BY user_id,novel_id')).rows;
      const inverse=(await readFile('database/proposals/be05-library-recovery.sql','utf8')).replaceAll('__NOVELY_BE05_ROLE__','"'+e.role+'"');
      await e.admin.query('BEGIN');try{await e.admin.query(inverse);await e.admin.query('COMMIT');}catch(error){await e.admin.query('ROLLBACK');throw error;}
      assert.deepEqual(await columnRights(),baselineColumns);
      assert.deepEqual((await e.admin.query("SELECT tablename,policyname,permissive,roles::text[] AS roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename IN ('bookshelves','reading_progress') ORDER BY tablename,policyname")).rows,baselinePolicies);
      assert.deepEqual((await e.admin.query('SELECT user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at::text FROM public.reading_progress ORDER BY user_id,novel_id')).rows,before);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM pg_proc WHERE proname LIKE 'novely_be05_%'")).rows[0].n,0);
    });
  } finally { await e.close(); }
});
