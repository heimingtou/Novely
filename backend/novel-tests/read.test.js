import assert from "node:assert/strict";
import test from "node:test";
import { novelLocal } from "./helpers/local.js";

test("BE04.3 Chapter & Writer Read — real restricted LOGIN",{timeout:60000},async t=>{
  const e=await novelLocal();
  try{
    const actor=await e.user("read_owner","author"),other=await e.user("read_reader"),admin=await e.user("read_admin","admin");
    const pub=await e.novel(actor,"public-read"),draft=await e.novel(actor,"draft-read",{published:false}),foreign=await e.novel(other,"foreign-read");
    const first=await e.chapter(pub,1),hidden=await e.chapter(pub,2,{status:"draft"}),last=await e.chapter(pub,4);
    await e.chapter(draft,1);const wrong=await e.chapter(foreign,1);
    const request=await e.serve(),ownerCookie=await e.cookie(actor),adminCookie=await e.cookie(admin),readerCookie=await e.cookie(other,"admin");
    await t.test("public chapter DTO, byte-exact Unicode, gaps and no draft leakage",async()=>{
      const summaries=await request(`novels/${pub.id}/chapters`);assert.deepEqual(summaries.body.data.map(c=>c.chapter_number),[1,4]);
      assert.ok(summaries.body.data.every(c=>!Object.hasOwn(c,"content")));
      const got=await request(`novels/${pub.slug}/chapters/1`);assert.equal(got.status,200);assert.equal(got.body.data.prev_chapter,null);assert.equal(got.body.data.next_chapter,4);
      assert.equal(got.body.data.content,"Đoạn một\r\n\r\nĐoạn hai 🌿");assert.deepEqual(got.body.data.paragraphs,["Đoạn một","Đoạn hai 🌿"]);
      assert.deepEqual(got.body.data.novel,{novel_id:pub.id,title:pub.slug,slug:pub.slug});
      const end=await request(`novels/${pub.id}/chapters/4`);assert.equal(end.body.data.prev_chapter,1);assert.equal(end.body.data.next_chapter,null);
      assert.equal((await request(`novels/${pub.id}/chapters/2`,{cookie:ownerCookie})).status,404);
      assert.equal((await request(`novels/${draft.id}/chapters`,{cookie:ownerCookie})).status,404);
      for(const id of ["0","1e0","2147483648","-1"]){assert.equal((await request(`novels/${pub.id}/chapters/${id}`)).status,400);}
    });
    await t.test("missing/invalid/expired/ambiguous session never grants Writer access",async()=>{
      for(const cookie of [undefined,"novely_session=broken",await e.cookie(actor,actor.role,-1),ownerCookie+"; "+ownerCookie]){
        assert.equal((await request("writer/novels",{cookie})).status,401);
      }
      assert.equal((await request("writer/novels",{cookie:readerCookie})).status,200);
    });
    await t.test("owner/admin from DB; JWT admin claim cannot authorize reader, client actor ignored",async()=>{
      assert.equal((await request(`writer/novels/${pub.id}?viewerId=${actor.id}`,{cookie:readerCookie})).status,403);
      const owned=await request(`writer/novels/${draft.id}`,{cookie:ownerCookie});assert.equal(owned.status,200);assert.equal(owned.body.data.published,false);
      assert.equal((await request(`writer/novels/${pub.id}`,{cookie:adminCookie})).status,200);
      assert.equal((await request(`writer/novels/${pub.id}/chapters/${wrong.id}`,{cookie:ownerCookie})).status,404);
      const chapter=(await request(`writer/novels/${pub.id}/chapters/${hidden.id}`,{cookie:ownerCookie})).body.data;assert.equal(chapter.status,"draft");assert.equal(chapter.number,2);
      const list=(await request("writer/novels",{cookie:ownerCookie})).body.data;assert.equal(list.length,2);assert.ok(list.some(n=>n.href===`/Writer/novels/${draft.id}`));
      assert.equal((await request("writer/novels",{cookie:adminCookie})).body.data.length,0);
      assert.doesNotMatch(JSON.stringify(list),/password|email|content/);
    });
    await t.test("statistics seven UTC days, first30 published, legacy counters and no writes",async()=>{
      for(let i=5;i<=35;i++)await e.chapter(pub,i);
      await e.admin.query("UPDATE public.chapters SET count_view=11,count_like=7 WHERE chapter_id=$1",[first.id]);
      await e.admin.query("INSERT INTO public.interact_novel(novel_id,view,under_eighteen,male) VALUES($1,123,2,2)",[pub.id]);
      await e.admin.query("INSERT INTO public.interact_novel_day(novel_id,day,count_view,count_like) VALUES($1,CURRENT_DATE,12,4)",[pub.id]);
      await e.admin.query("INSERT INTO public.reading_progress(user_id,novel_id,chapter_id) VALUES($1,$2,$3)",[other.id,pub.id,last.id]);
      await e.admin.query("INSERT INTO public.comments(user_id,chapter_id,content) VALUES($1,$2,'SYNTHETIC COMMENT')",[other.id,first.id]);
      const before=(await e.admin.query("SELECT count(*)::int AS n,sum(view)::text AS views FROM public.interact_novel")).rows[0];
      const got=await request(`writer/novels/${pub.id}/statistics`,{cookie:ownerCookie});assert.equal(got.status,200);
      const s=got.body.data;assert.equal(s.readers,1);assert.equal(s.views,123);assert.equal(s.daily.dates.length,7);assert.equal(s.daily.readers.at(-1),12);assert.equal(s.daily.comments.at(-1),1);
      assert.equal(s.chapterEngagement.chapters.length,30);assert.equal(s.chapterEngagement.chapters[0],"Chương 1");assert.equal(s.chapterEngagement.votes[0],7);
      assert.deepEqual(s.demographics.age,[["Dưới 18",100]]);
      assert.equal((await request(`writer/novels/${pub.id}/statistics`,{cookie:readerCookie})).status,403);
      assert.equal((await request(`writer/novels/${draft.id}/statistics`,{cookie:ownerCookie})).body.data.views,0);
      await request(`novels/${pub.id}/chapters/1`);
      assert.deepEqual((await e.admin.query("SELECT count(*)::int AS n,sum(view)::text AS views FROM public.interact_novel")).rows[0],before);
    });
    await t.test("deleted user loses access despite valid JWT",async()=>{
      const gone=await e.user("deleted_reader"),cookie=await e.cookie(gone);await e.admin.query("DELETE FROM public.users WHERE user_id=$1",[gone.id]);
      assert.equal((await request("writer/novels",{cookie})).status,401);
    });
  }finally{await e.close();}
});
