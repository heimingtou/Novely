import assert from "node:assert/strict";
import test from "node:test";
import { novelLocal } from "./helpers/local.js";

test("BE04.5 Chapter write/delete — transition FK and invoker sync/counters",{timeout:60000},async t=>{
  const e=await novelLocal();
  try{
    await e.enableWrites();
    const actor=await e.user("chapter_author","author"),reader=await e.user("chapter_reader"),admin=await e.user("chapter_admin","admin");
    const novel=await e.novel(actor,"chapter-write",{published:false}),foreign=await e.novel(reader,"foreign-keep");
    const foreignChapter=await e.chapter(foreign,1);
    const request=await e.serve(),cookie=await e.cookie(actor),readerCookie=await e.cookie(reader),adminCookie=await e.cookie(admin);
    const path=`writer/novels/${novel.id}/chapters`,body={title:"Chương mới",content:"Đoạn một\r\n\r\nTiếng Việt đọc truyện 🌿",intent:"draft"};
    let chapterId;
    const state=async()=> (await e.admin.query("SELECT count_chapter,published,last_chapter_at FROM public.novels WHERE novel_id=$1",[novel.id])).rows[0];
    const chapter=async()=> (await e.admin.query("SELECT chapter_number,published_at,word_count,status,content FROM public.chapters WHERE chapter_id=$1",[chapterId])).rows[0];
    await t.test("draft create writes canonical once, byte exact sync, whitespace word count",async()=>{
      const got=await request(path,{method:"POST",cookie,body});assert.equal(got.status,201,JSON.stringify(got.body));chapterId=got.body.data.chapterId;
      assert.equal(got.body.data.updated,false);assert.equal((await chapter()).word_count,7);assert.equal((await chapter()).status,"draft");
      assert.deepEqual(await state(),{count_chapter:0,published:false,last_chapter_at:null});
      assert.equal((await e.admin.query("SELECT content FROM public.chapter_contents WHERE chapter_id=$1",[chapterId])).rows[0].content,body.content);
    });
    await t.test("publish, edit keeps timestamp, draft clears, republish assigns a new one",async()=>{
      const save=(intent,content=body.content)=>request(path+"/"+chapterId,{method:"PUT",cookie,body:{...body,intent,content}});
      assert.equal((await save("publish")).status,200);const first=(await chapter()).published_at;
      assert.equal((await state()).count_chapter,1);assert.equal((await state()).published,true);
      await save("publish","Nội dung đã sửa");assert.deepEqual((await chapter()).published_at,first);
      await save("draft");assert.equal((await chapter()).published_at,null);assert.equal((await state()).last_chapter_at,null);
      await save("publish");assert.ok((await chapter()).published_at>=first);
    });
    await t.test("chapter validation, byte-size limit beyond global100KB, unauthorized and mass assignment",async()=>{
      for(const invalid of [{...body,title:" "},{...body,title:"x".repeat(151)},{...body,content:" "},{...body,content:"x".repeat(50001)},{...body,intent:"oops"},{...body,role:"admin"},{...body,chapter_number:12}]){
        assert.equal((await request(path,{method:"POST",cookie,body:invalid})).status,400);
      }
      assert.equal((await request(path,{method:"POST",cookie,body:{...body,content:"á".repeat(50000)}})).status,201);
      assert.equal((await request(path,{method:"POST",cookie,body:{...body,content:"x".repeat(512*1024)}})).status,413);
      assert.equal((await request(path,{method:"POST",cookie,raw:"{bad",headers:{"Content-Type":"application/json"}})).status,400);
      assert.equal((await request(path,{method:"POST",cookie,raw:"{}",headers:{"Content-Type":"text/plain"}})).status,415);
      assert.equal((await request(path,{method:"POST",cookie:readerCookie,body})).status,403);
      assert.equal((await request(path+"/"+foreignChapter.id,{method:"PUT",cookie,body})).status,404);
      assert.equal((await request(path+"/"+chapterId,{method:"PUT",cookie:adminCookie,body:{...body,intent:"publish"}})).status,200);
    });
    await t.test("MAX+1 includes drafts, concurrent creates unique and counters aggregate",async()=>{
      const responses=await Promise.all(Array.from({length:4},(_,i)=>request(path,{method:"POST",cookie,body:{...body,title:"Concurrent "+i,intent:i%2?"draft":"publish"}})));
      assert.ok(responses.every(r=>r.status===201),JSON.stringify(responses));
      const rows=(await e.admin.query("SELECT chapter_number FROM public.chapters WHERE novel_id=$1 ORDER BY chapter_number",[novel.id])).rows;
      assert.deepEqual(rows.map(r=>r.chapter_number),[1,2,3,4,5,6]);assert.equal((await state()).count_chapter,3);
    });
    await t.test("legacy content-to-canonical update stays byte exact and timestamp changes",async()=>{
      const before=(await e.admin.query("SELECT updated_at FROM public.chapters WHERE chapter_id=$1",[chapterId])).rows[0].updated_at;
      const legacy=" \r\nLegacy Unicode đĐ 🌸\r\n ";await e.admin.query("UPDATE public.chapter_contents SET content=$1 WHERE chapter_id=$2",[legacy,chapterId]);
      const row=(await e.admin.query("SELECT content,updated_at FROM public.chapters WHERE chapter_id=$1",[chapterId])).rows[0];assert.equal(row.content,legacy);assert.ok(row.updated_at>=before);
      await request(path+"/"+chapterId,{method:"PUT",cookie,body:{...body,content:body.content,intent:"publish"}});
      assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.chapters c JOIN public.chapter_contents cc USING(chapter_id) WHERE convert_to(c.content,'UTF8') IS DISTINCT FROM convert_to(cc.content,'UTF8')")).rows[0].n,0);
    });
    await t.test("nested replies/likes cleanup, trigger counters once, chapter delete keeps progress row",async()=>{
      const {rows:[parent]}=await e.admin.query("INSERT INTO public.comments(user_id,chapter_id,content) VALUES($1,$2,'parent') RETURNING comment_id",[reader.id,chapterId]);
      const {rows:[reply]}=await e.admin.query("INSERT INTO public.comments(user_id,chapter_id,parent_id,content) VALUES($1,$2,$3,'reply') RETURNING comment_id",[actor.id,chapterId,parent.comment_id]);
      await e.admin.query("INSERT INTO public.comments(user_id,chapter_id,parent_id,content) VALUES($1,$2,$3,'grandchild')",[reader.id,chapterId,reply.comment_id]);
      await e.admin.query("INSERT INTO public.chapter_likes(user_id,chapter_id) VALUES($1,$2)",[reader.id,chapterId]);
      await e.admin.query("INSERT INTO public.reading_progress(user_id,novel_id,chapter_id) VALUES($1,$2,$3)",[reader.id,novel.id,chapterId]);
      assert.deepEqual((await e.admin.query("SELECT count_comment,count_like FROM public.chapters WHERE chapter_id=$1",[chapterId])).rows[0],{count_comment:3,count_like:1});
      const result=await request(path+"/"+chapterId,{method:"DELETE",cookie});assert.equal(result.status,200,JSON.stringify(result.body));
      assert.deepEqual((await e.admin.query("SELECT novel_id,chapter_id FROM public.reading_progress WHERE user_id=$1 AND novel_id=$2",[reader.id,novel.id])).rows,[{novel_id:novel.id,chapter_id:null}]);
      for(const table of ["chapters","chapter_contents","chapter_likes","comments"]){assert.equal((await e.admin.query(`SELECT count(*)::int AS n FROM public.${table} WHERE chapter_id=$1`,[chapterId])).rows[0].n,0);}
      assert.equal((await state()).count_chapter,2);
      assert.equal((await request(path,{method:"POST",cookie,body})).status,201);
      assert.equal((await e.admin.query("SELECT max(chapter_number) AS n FROM public.chapters WHERE novel_id=$1",[novel.id])).rows[0].n,7);
    });
    await t.test("delete novel is atomic subtree cleanup, other novel and author unchanged",async()=>{
      await e.admin.query("INSERT INTO public.novel_likes(user_id,novel_id) VALUES($1,$2)",[reader.id,novel.id]);
      await e.admin.query("INSERT INTO public.bookshelves(user_id,novel_id) VALUES($1,$2)",[reader.id,novel.id]);
      await e.admin.query("INSERT INTO public.reviews(user_id,novel_id,rating) VALUES($1,$2,4)",[reader.id,novel.id]);
      await e.admin.query("INSERT INTO public.interact_novel(novel_id,view) VALUES($1,4)",[novel.id]);
      await e.admin.query("INSERT INTO public.interact_novel_day(novel_id,day) VALUES($1,CURRENT_DATE)",[novel.id]);
      assert.equal((await request(`writer/novels/${novel.id}`,{method:"DELETE",cookie:readerCookie})).status,403);
      const result=await request(`writer/novels/${novel.id}`,{method:"DELETE",cookie});assert.equal(result.status,200,JSON.stringify(result.body));
      for(const table of ["novels","chapters","novel_likes","novel_genres","bookshelves","reviews","reading_progress","interact_novel","interact_novel_day"]){assert.equal((await e.admin.query(`SELECT count(*)::int AS n FROM public.${table} WHERE novel_id=$1`,[novel.id])).rows[0].n,0);}
      assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.chapters WHERE novel_id=$1",[foreign.id])).rows[0].n,1);
      assert.equal((await e.admin.query("SELECT role FROM public.users WHERE user_id=$1",[actor.id])).rows[0].role,"author");
    });
  }finally{await e.close();}
});
