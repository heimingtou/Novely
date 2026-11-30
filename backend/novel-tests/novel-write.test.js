import assert from "node:assert/strict";
import test from "node:test";
import { novelLocal,origin } from "./helpers/local.js";
import { createSupabaseCoverStorage,COVER_MAX_BYTES } from "../src/modules/novels/cover-storage.js";
import { uncertain,failAfter } from "./helpers/faults.js";

export function novelForm({title="Truyện kiểm thử",description="Giới thiệu synthetic",genres=[1],cover=true,size=4,magic=[0x89,0x50,0x4e,0x47]}={}){
  const form=new FormData();form.set("title",title);form.set("description",description);for(const id of genres)form.append("genre",String(id));
  if(cover){const bytes=new Uint8Array(size);bytes.set(magic.slice(0,size));form.set("cover",new File([bytes],"fake.jpg",{type:"image/jpeg"}));}
  return form;
}
test("BE04.4 Novel write & covers — isolated PG, limited role, fake Storage HTTP",{timeout:60000},async t=>{
  const e=await novelLocal();
  try{
    await e.enableWrites();
    await e.admin.query("INSERT INTO public.genres(genre_id,name,slug) OVERRIDING SYSTEM VALUE VALUES(1,'Tiên Hiệp','tien-hiep'),(2,'Kiếm Hiệp','kiem-hiep')");
    const actor=await e.user("writer_reader"),other=await e.user("writer_other"),admin=await e.user("writer_admin","admin");
    const http=[],storage=createSupabaseCoverStorage({projectRef:"abcdefghijklmnopqrst",url:"https://abcdefghijklmnopqrst.supabase.co",secretKey:"sb_secret_"+"synthetic".repeat(5)},
      {fetchImpl:async(url,options)=>{http.push({url,method:options.method,body:options.body,headers:options.headers});return new Response("{}",{status:200});}});
    const request=await e.serve({storage}),cookie=await e.cookie(actor),otherCookie=await e.cookie(other),adminCookie=await e.cookie(admin);
    let novelId;
    await t.test("create atomically inserts metadata, genres and promotes only own reader",async()=>{
      const got=await request("writer/novels",{method:"POST",cookie,body:novelForm()});assert.equal(got.status,201,JSON.stringify(got.body));novelId=got.body.data.novelId;
      const row=(await e.admin.query("SELECT author_id,slug,published FROM public.novels WHERE novel_id=$1",[novelId])).rows[0];assert.deepEqual(row,{author_id:actor.id,slug:"truyen-kiem-thu",published:false});
      assert.equal((await e.admin.query("SELECT role FROM public.users WHERE user_id=$1",[actor.id])).rows[0].role,"author");
      assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.novel_genres WHERE novel_id=$1",[novelId])).rows[0].n,1);
      assert.equal(http.at(-1).headers["x-upsert"],"false");assert.match(http.at(-1).url,new RegExp(`/covers/${actor.id}/[a-f0-9-]+\\.png$`));
    });
    await t.test("slug collisions suffix, update full metadata/genres and preserve cover",async()=>{
      const second=await request("writer/novels",{method:"POST",cookie,body:novelForm()});assert.equal(second.status,201);
      assert.equal((await e.admin.query("SELECT slug FROM public.novels WHERE novel_id=$1",[second.body.data.novelId])).rows[0].slug,"truyen-kiem-thu-2");
      const before=(await e.admin.query("SELECT cover_url FROM public.novels WHERE novel_id=$1",[novelId])).rows[0].cover_url;
      const got=await request(`writer/novels/${novelId}`,{method:"PUT",cookie,body:novelForm({cover:false,title:"Đổi tựa",genres:[2]})});assert.equal(got.status,200);
      const row=(await e.admin.query("SELECT title,slug,cover_url FROM public.novels WHERE novel_id=$1",[novelId])).rows[0];assert.deepEqual(row,{title:"Đổi tựa",slug:"doi-tua",cover_url:before});
      assert.deepEqual((await e.admin.query("SELECT genre_id FROM public.novel_genres WHERE novel_id=$1",[novelId])).rows,[{genre_id:2}]);
    });
    await t.test("IDOR/admin DB role, Origin and mass-assignment/duplicate denial",async()=>{
      assert.equal((await request(`writer/novels/${novelId}`,{method:"PUT",cookie:otherCookie,body:novelForm({cover:false})})).status,403);
      assert.equal((await request(`writer/novels/${novelId}`,{method:"PUT",cookie:adminCookie,body:novelForm({cover:false})})).status,200);
      const forged=await e.cookie(other,"admin");assert.equal((await request(`writer/novels/${novelId}`,{method:"PUT",cookie:forged,body:novelForm({cover:false})})).status,403);
      for(const headers of [{Origin:""},{Origin:"https://bad.example"}])assert.equal((await request("writer/novels",{method:"POST",cookie,body:novelForm(),headers})).status,403);
      assert.equal((await request("writer/novels",{method:"POST",body:novelForm()})).status,401);
      for(const field of ["role","author_id","published","count_like","cover_url","__proto__"]){const form=novelForm();form.set(field,"admin");assert.equal((await request("writer/novels",{method:"POST",cookie,body:form})).status,400);}
      const duplicate=novelForm();duplicate.append("title","another");assert.equal((await request("writer/novels",{method:"POST",cookie,body:duplicate})).status,400);
    });
    await t.test("validation, duplicate genres, real missing genre and file boundaries",async()=>{
      for(const input of [{title:" "},{title:"x".repeat(121)},{description:"x".repeat(3001)},{genres:[]},{genres:[1,1]},{genres:[999]},{genres:[999999999]},{cover:false},{size:COVER_MAX_BYTES+1},{magic:[1,2,3,4]}]){
        const got=await request("writer/novels",{method:"POST",cookie,body:novelForm(input)});assert.equal(got.status,400,JSON.stringify({input,body:got.body}));
      }
      const boundary=await request("writer/novels",{method:"POST",cookie,body:novelForm({title:"x".repeat(120),description:"y".repeat(3000),size:COVER_MAX_BYTES})});assert.equal(boundary.status,201);
      const large=novelForm();large.set("extra","x".repeat(3*1024*1024));assert.equal((await request("writer/novels",{method:"POST",cookie,body:large})).status,413);
      assert.equal((await request("writer/novels",{method:"POST",cookie,body:{title:"wrong format"}})).status,415);
    });
    await t.test("promotion function scope and no direct role/counter grants",async()=>{
      assert.equal((await e.runtime.query("SELECT has_column_privilege(current_user,'public.users','role','UPDATE') AS ok")).rows[0].ok,false);
      assert.equal((await e.runtime.query("SELECT has_any_column_privilege(current_user,'public.novels','INSERT') AS ok")).rows[0].ok,false);
      assert.equal((await e.runtime.query("SELECT to_regprocedure('public.novely_be04_promote_author(integer)') AS fn")).rows[0].fn,null);
      const c=await e.runtime.connect();try{
        await assert.rejects(c.query("SELECT public.novely_be04_create_novel('forbidden','no-actor','synthetic','ongoing','synthetic')"),err=>err.code==="42501");
        await assert.rejects(c.query("INSERT INTO public.novels(author_id,title,slug) VALUES($1,'forbidden','forbidden')",[actor.id]),err=>err.code==="42501");
        await assert.rejects(c.query("UPDATE public.users SET role='admin' WHERE user_id=$1",[actor.id]),err=>err.code==="42501");
      }finally{await c.query("ROLLBACK");c.release();}
    });
    await t.test("forced error after promotion rolls back role, novel, genres and cleans only new image",async()=>{
      const fresh=await e.user("rollback_reader"),bad=await e.serve({client:failAfter(e.prisma,/INSERT INTO public.novel_genres/),storage});
      const before=http.filter(x=>x.method==="DELETE").length;
      const got=await bad("writer/novels",{method:"POST",cookie:await e.cookie(fresh),body:novelForm({title:"Atomic rollback"})});assert.equal(got.status,409);
      assert.equal((await e.admin.query("SELECT role FROM public.users WHERE user_id=$1",[fresh.id])).rows[0].role,"reader");
      assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.novels WHERE author_id=$1",[fresh.id])).rows[0].n,0);
      assert.equal(http.filter(x=>x.method==="DELETE").length,before+1);
    });
    await t.test("Storage failure/fail-closed writes no DB and hides provider payload",async()=>{
      const badStorage=createSupabaseCoverStorage({projectRef:"abcdefghijklmnopqrst",url:"https://abcdefghijklmnopqrst.supabase.co",secretKey:"sb_secret_"+"synthetic".repeat(5)},
        {fetchImpl:async()=>new Response("SENSITIVE PROVIDER MESSAGE",{status:403})});
      const bad=await e.serve({storage:badStorage}),off=await e.serve();
      assert.equal((await off("writer/novels",{method:"POST",cookie,body:novelForm()})).status,503);
      const result=await bad("writer/novels",{method:"POST",cookie,body:novelForm()});assert.equal(result.status,502);assert.doesNotMatch(JSON.stringify(result.body),/SENSITIVE/);
    });
    await t.test("concurrent covers + no-cover update retain committed ref, old deletion off",async()=>{
      const before=http.filter(x=>x.method==="DELETE").length;
      const results=await Promise.all([true,true,false].map(cover=>request(`writer/novels/${novelId}`,{method:"PUT",cookie,body:novelForm({cover})})));
      assert.ok(results.every(x=>x.status===200));assert.equal(http.filter(x=>x.method==="DELETE").length,before);
      const row=(await e.admin.query("SELECT cover_url FROM public.novels WHERE novel_id=$1",[novelId])).rows[0];assert.match(row.cover_url,/\/covers\/\d+\/[a-f0-9-]+\.png$/);
    });
    await t.test("both commit outcomes unknown retain images, no retry or false success",async()=>{
      for(const rollback of [false,true]){
        const client=uncertain(e.prisma,rollback),call=await e.serve({client,storage}),title="Unknown "+rollback;
        const before=http.length,result=await call("writer/novels",{method:"POST",cookie,body:novelForm({title})});
        assert.equal(result.status,503);assert.equal(result.body.error.code,"COMMIT_OUTCOME_UNKNOWN");assert.equal(http.length,before+1);
        assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM public.novels WHERE title=$1",[title])).rows[0].n,rollback?0:1);
      }
    });
  }finally{await e.close();}
});
