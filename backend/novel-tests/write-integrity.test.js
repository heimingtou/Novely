import assert from "node:assert/strict";
import test from "node:test";
import { novelLocal } from "./helpers/local.js";
import { failAfter,uncertain } from "./helpers/faults.js";

test("BE04.5 integrity gates — rollback, locks, denied rights, uncertain outcome",{timeout:60000},async t=>{
  const e=await novelLocal();
  try{
    await e.enableWrites();
    const actor=await e.user("integrity_owner","author"),other=await e.user("integrity_reader"),admin=await e.user("integrity_admin","admin");
    const parent=await e.novel(actor,"integrity-own"),foreign=await e.novel(other,"integrity-other");
    const c=await e.chapter(parent,1),foreignChapter=await e.chapter(foreign,1);
    const cookie=await e.cookie(actor),request=await e.serve(),path=`writer/novels/${parent.id}/chapters`,input={title:"Atomic",content:"Unicode đĐ\r\n\r\n🌸 giữ nguyên",intent:"publish"};
    const snapshot=async()=>{
      const tables=["novels","chapters","chapter_contents","chapter_likes","comments","reading_progress","novel_likes","reviews","bookshelves","interact_novel","interact_novel_day"];
      const result={};for(const table of tables){result[table]=(await e.admin.query(`SELECT md5(COALESCE(string_agg(row_to_json(x)::text,'' ORDER BY row_to_json(x)::text),'')) AS hash FROM public.${table} x`)).rows[0].hash;}
      return result;
    };
    await e.admin.query("INSERT INTO public.comments(user_id,chapter_id,content) VALUES($1,$2,'Synthetic')",[other.id,c.id]);
    await e.admin.query("INSERT INTO public.chapter_likes(user_id,chapter_id) VALUES($1,$2)",[other.id,c.id]);
    await e.admin.query("INSERT INTO public.reading_progress(user_id,novel_id,chapter_id) VALUES($1,$2,$3)",[other.id,parent.id,c.id]);
    await t.test("error after refresh rolls back chapter content/metadata and parent aggregate",async()=>{
      const call=await e.serve({client:failAfter(e.prisma,/count_chapter=\(SELECT/)}),before=await snapshot();
      assert.equal((await call(path+"/"+c.id,{method:"PUT",cookie,body:input})).status,409);assert.deepEqual(await snapshot(),before);
      assert.equal((await call(path,{method:"POST",cookie,body:input})).status,409);assert.deepEqual(await snapshot(),before);
    });
    await t.test("failure mid-delete restores all FK children, content, progress and counters",async()=>{
      const before=await snapshot(),call=await e.serve({client:failAfter(e.prisma,/DELETE FROM public.chapter_contents/)});
      assert.equal((await call(path+"/"+c.id,{method:"DELETE",cookie})).status,409);assert.deepEqual(await snapshot(),before);
      const later=await e.serve({client:failAfter(e.prisma,/DELETE FROM public.interact_novel_day/)});
      assert.equal((await later(`writer/novels/${parent.id}`,{method:"DELETE",cookie})).status,409);assert.deepEqual(await snapshot(),before);
    });
    await t.test("real restricted SQL denies foreign writes, role escalation, direct counters and DDL",async()=>{
      const client=await e.runtime.connect();
      async function denied(sql,args=[]){await client.query("SAVEPOINT forbidden");try{await assert.rejects(client.query(sql,args),err=>err.code==="42501");}finally{await client.query("ROLLBACK TO SAVEPOINT forbidden");}}
      try{
        await client.query("BEGIN");await client.query("SELECT set_config('novely.actor_id',$1,true)",[String(actor.id)]);
        assert.equal((await client.query("UPDATE public.novels SET title='forbidden' WHERE novel_id=$1",[foreign.id])).rowCount,0);
        assert.equal((await client.query("DELETE FROM public.chapters WHERE chapter_id=$1",[foreignChapter.id])).rowCount,0);
        await denied("UPDATE public.users SET role='admin' WHERE user_id=$1",[actor.id]);
        await denied("UPDATE public.novels SET count_like=900 WHERE novel_id=$1",[parent.id]);
        await denied("UPDATE public.chapters SET count_comment=900 WHERE chapter_id=$1",[c.id]);
        await denied("UPDATE public.chapters SET count_like=900 WHERE chapter_id=$1",[c.id]);
        await denied("UPDATE public.chapters SET novel_id=$1 WHERE chapter_id=$2",[foreign.id,c.id]);
        await denied("UPDATE public.reading_progress SET chapter_id=$1 WHERE novel_id=$2",[c.id,parent.id]);
        assert.equal((await client.query("UPDATE public.chapter_contents SET content='dual-write' WHERE chapter_id=$1",[c.id])).rowCount,0);
        await denied("INSERT INTO public.chapter_contents(chapter_id,content) VALUES($1,'fake')",[foreignChapter.id]);
        await denied("CREATE TABLE public.should_not_exist(id integer)");
        await denied("UPDATE public.reviews SET rating=1");
        assert.equal((await client.query("SELECT count(*)::int AS n FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=current_user)")).rows[0].n,0);
        assert.deepEqual((await client.query("SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user")).rows[0],{rolsuper:false,rolbypassrls:false});
      }finally{await client.query("ROLLBACK");client.release();}
    });
    await t.test("row locks serialize novel writers; explicit PG deadlock aborts, not partially commits",async()=>{
      const left=await e.runtime.connect(),right=await e.runtime.connect();
      try{
        for(const client of [left,right]){await client.query("BEGIN");await client.query("SELECT set_config('novely.actor_id',$1,true)",[String(admin.id)]);}
        await left.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE",[parent.id]);
        await right.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE",[foreign.id]);
        const a=left.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE",[foreign.id]).then(()=>({ok:true}),error=>({error}));
        const b=right.query("SELECT novel_id FROM public.novels WHERE novel_id=$1 FOR UPDATE",[parent.id]).then(()=>({ok:true}),error=>({error}));
        const results=await Promise.all([a,b]);assert.equal(results.filter(x=>x.error?.code==="40P01").length,1);
        const aborted=results[0].error?left:right;
        await assert.rejects(aborted.query("SELECT 1"),error=>error.code==="25P02");
      }finally{await left.query("ROLLBACK");await right.query("ROLLBACK");left.release();right.release();}
    });
    await t.test("Prisma SQLSTATE deadlock is surfaced once, no SQL after transaction abort",async()=>{
      let executed=0;
      const client=new Proxy(e.prisma,{get(target,key){
        if(key==="$transaction")return(work,options)=>e.prisma.$transaction(tx=>work(new Proxy(tx,{get(inner,method){
          const value=Reflect.get(inner,method,inner);
          if(method==="$queryRaw")return async(strings,...args)=>{
            executed++;
            if(strings.join("?").includes("FOR UPDATE"))return inner.$executeRawUnsafe("DO $$ BEGIN RAISE EXCEPTION 'synthetic deadlock abort' USING ERRCODE='40P01'; END $$");
            return value.call(inner,strings,...args);
          };
          return typeof value==="function"?value.bind(inner):value;
        }})),options);
        const value=Reflect.get(target,key,target);return typeof value==="function"?value.bind(target):value;
      }});
      const call=await e.serve({client}),before=await snapshot();
      const got=await call(path,{method:"POST",cookie,body:input});assert.equal(got.status,409);assert.equal(got.body.error.code,"WRITE_CONFLICT");assert.equal(executed,2);assert.deepEqual(await snapshot(),before);
    });
    await t.test("chapter/delete acknowledgement unknown: both true DB outcomes, never automatic retry",async()=>{
      for(const rollback of [false,true]){
        const n=await e.novel(actor,"unknown-delete-"+rollback,{published:false}),chapter=await e.chapter(n,1);
        const call=await e.serve({client:uncertain(e.prisma,rollback)});
        const got=await call(`writer/novels/${n.id}/chapters`,{method:"POST",cookie,body:input});assert.equal(got.status,503);assert.equal(got.body.error.code,"COMMIT_OUTCOME_UNKNOWN");
        assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.chapters WHERE novel_id=$1",[n.id])).rows[0].n,rollback?1:2);
        const removed=await call(`writer/novels/${n.id}/chapters/${chapter.id}`,{method:"DELETE",cookie});assert.equal(removed.status,503);
        assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.chapters WHERE chapter_id=$1",[chapter.id])).rows[0].n,rollback?1:0);
        const whole=await call(`writer/novels/${n.id}`,{method:"DELETE",cookie});assert.equal(whole.status,503);
        assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.novels WHERE novel_id=$1",[n.id])).rows[0].n,rollback?1:0);
      }
    });
    await t.test("all last published chapter deletion hides novel and nulls last_chapter_at",async()=>{
      assert.equal((await request(path+"/"+c.id,{method:"DELETE",cookie})).status,200);
      assert.deepEqual((await e.admin.query("SELECT published,count_chapter,last_chapter_at FROM public.novels WHERE novel_id=$1",[parent.id])).rows[0],{published:false,count_chapter:0,last_chapter_at:null});
      assert.equal((await request("novels/"+parent.id)).status,404);
    });
  }finally{await e.close();}
});
