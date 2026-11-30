import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { novelLocal } from "./helpers/local.js";
import { createSupabaseCoverStorage,prepareCover,COVER_MAX_BYTES } from "../src/modules/novels/cover-storage.js";

test("BE04 final review — covers native HTTP adapter, origin/key/size denial",async()=>{
  const settings={projectRef:"abcdefghijklmnopqrst",url:"https://abcdefghijklmnopqrst.supabase.co",secretKey:"sb_secret_"+"synthetic".repeat(5)},calls=[];
  const storage=createSupabaseCoverStorage(settings,{fetchImpl:async(url,options)=>{calls.push({url,options});return new Response("{}",{status:200});}});
  const file=bytes=>new File([new Uint8Array(bytes)],"../../pretend.jpg",{type:"application/octet-stream"});
  for(const bytes of [[0x89,0x50,0x4e,0x47],[0xff,0xd8,0xff],[82,73,70,70,0,0,0,0,87,69,66,80]]){
    const image=await prepareCover(file(bytes),17),url=await storage.upload(image);assert.match(url,/\/covers\/17\//);
    assert.equal(calls.at(-1).options.redirect,"error");assert.equal(calls.at(-1).options.headers["x-upsert"],"false");
    await storage.removeOwned(url,17);assert.equal(calls.at(-1).options.method,"DELETE");
  }
  assert.equal(storage.deleteOldAfterCommit,false);
  const before=calls.length;
  for(const url of [`https://foreign.example/storage/v1/object/public/covers/17/${randomUUID()}.png`,`${settings.url}/storage/v1/object/public/covers/18/${randomUUID()}.png`,`${settings.url}/storage/v1/object/public/covers/17/../fake.png`,`${settings.url}/storage/v1/object/public/covers/17/${randomUUID()}.png?query=1`])await storage.removeOwned(url,17);
  assert.equal(calls.length,before);
  for(const settingsOverride of [{projectRef:"sctbtzvlzrhrhqveceln",url:"https://sctbtzvlzrhrhqveceln.supabase.co"},{url:"https://foreign.example"},{secretKey:"wrong"}])assert.throws(()=>createSupabaseCoverStorage({...settings,...settingsOverride}));
  await assert.rejects(createSupabaseCoverStorage().upload({}),error=>error.code==="STORAGE_UNAVAILABLE");
  const image=await prepareCover(file([0x89,0x50,0x4e,0x47]),17);
  for(const override of [{bucket:"avatars"},{key:`18/../${randomUUID()}.png`},{contentType:"image/jpeg"},{bytes:new Uint8Array(COVER_MAX_BYTES+1)}])await assert.rejects(storage.upload({...image,...override}),error=>error.code==="BAD_FILE");
  assert.equal(calls.length,before);
});

test("BE04 final review — bounded streaming parsers and safe content types",{timeout:60000},async t=>{
  const e=await novelLocal();
  try{
    await e.enableWrites();const actor=await e.user("parser_actor","author"),novel=await e.novel(actor,"parser-draft",{published:false}),cookie=await e.cookie(actor),request=await e.serve();
    const path=`writer/novels/${novel.id}/chapters`,data={title:"Parser",content:"Synthetic content",intent:"draft"};
    await t.test("UTF8 quoted charset succeeds; unsupported encodings and malformed payloads fail",async()=>{
      assert.equal((await request(path,{method:"POST",cookie,body:data,headers:{"Content-Type":'application/json; charset="UTF-8"'}})).status,201);
      for(const headers of [{"Content-Type":"application/json; charset=latin1"},{"Content-Type":"application/json","Content-Encoding":"gzip"}])assert.equal((await request(path,{method:"POST",cookie,body:data,headers})).status,415);
      assert.equal((await request(path,{method:"POST",cookie,raw:new Uint8Array([0xff]),headers:{"Content-Type":"application/json"}})).status,400);
      assert.equal((await request("writer/novels",{method:"POST",cookie,raw:"malformed multipart",headers:{"Content-Type":"multipart/form-data; boundary=bad"}})).status,400);
    });
    await t.test("chunked over-limit multipart/JSON rejected without buffering full request",async()=>{
      const stream=size=>new ReadableStream({start(controller){for(let i=0;i<size;i+=65536)controller.enqueue(new Uint8Array(Math.min(65536,size-i)));controller.close();}});
      assert.equal((await request(path,{method:"POST",cookie,raw:stream(512*1024+1),headers:{"Content-Type":"application/json"}})).status,413);
      assert.equal((await request("writer/novels",{method:"POST",cookie,raw:stream(3*1024*1024+1),headers:{"Content-Type":"multipart/form-data; boundary=large"}})).status,413);
    });
    await t.test("metadata and intent use strict whitelist, malformed IDs cannot become create",async()=>{
      for(const id of ["0","1e0","2147483648","NaN"]){assert.equal((await request(`writer/novels/${id}/chapters`,{method:"POST",cookie,body:data})).status,400);}
      assert.equal((await request(path,{method:"POST",cookie,body:{...data,authorId:actor.id}})).status,400);
      assert.equal((await request(path,{method:"POST",cookie,body:{...data,intent:null}})).status,400);
    });
  }finally{await e.close();}
});
