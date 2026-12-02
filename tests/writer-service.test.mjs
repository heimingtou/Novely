import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Actual adapters + transport; only Next request IO and network are substituted.
// Legacy PostgREST statement-retry tests move to HTTP-boundary assertions here:
// transaction/trigger/deadlock tests remain in the already accepted backend suite.
const state = { calls: [], cookie: "synthetic-session", origin: "http://localhost:3000", revalidated: [] };
globalThis.__novelAdapter = state;
const moduleURL = source => "data:text/javascript," + encodeURIComponent(source);
const hooks = registerHooks({ resolve(specifier, context, next) {
  let url;
  if (specifier === "server-only") url = moduleURL("export {};");
  else if (specifier === "next/headers") url = moduleURL("export const cookies=async()=>({get:()=>({value:globalThis.__novelAdapter.cookie})});export const headers=async()=>new Headers({origin:globalThis.__novelAdapter.origin});");
  else if (specifier === "next/cache") url = moduleURL("export const revalidatePath=(...v)=>globalThis.__novelAdapter.revalidated.push(v);");
  else if (specifier === "@/server/auth/dal") url = moduleURL("export const assertUser=async()=>({id:7,role:'reader'});");
  else if (specifier === "@/server/storage") url = moduleURL("export const isUploadedFile=v=>v instanceof File&&v.size>0;");
  else if (specifier.startsWith("@/")) url = new URL("../src/" + specifier.slice(2) + ".js", import.meta.url).href;
  else if (specifier.startsWith("./") && context.parentURL?.includes("/src/server/services/")) url = new URL(specifier + ".js", context.parentURL).href;
  return url ? {url,shortCircuit:true} : next(specifier,context);
}});
let writer,novels,chapters,genres,catalog,actions;
try {
 [writer,novels,chapters,genres,catalog,actions]=await Promise.all([
  import("../src/server/services/writer.js"),import("../src/server/services/novels.js"),
  import("../src/server/services/chapters.js"),import("../src/server/services/genres.js"),
  import("../src/server/services/catalog.js"),import("../src/app/Writer/actions.js"),
 ]);
} finally { hooks.deregister(); }
const oldFetch=globalThis.fetch,savedEnv={...process.env};
process.env.NOVELY_BACKEND_URL="http://127.0.0.1:4000";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://bcttdqldlvqtmepxhxwz.supabase.co";
process.env.CORS_ORIGINS="http://localhost:3000";
const actor={id:999,role:"admin"}; // Must never reach the backend.
const chapter={title:"Synthetic",content:"Synthetic content",publish:false};
const metadata={title:"Synthetic",description:"Synthetic description",genreIds:[5,6],coverFile:new File(["synthetic"],"cover.png",{type:"image/png"}),actorId:999,role:"admin",coverUrl:"https://attacker.invalid/cover"};
function response(data,status=200,meta){return new Response(JSON.stringify(status<400?{data,...(meta?{meta}:{})}:{error:data}),{status});}
function reset(reply=()=>response({novelId:91,chapterId:901,ok:true})){
 state.calls=[];state.origin="http://localhost:3000";state.revalidated=[];
 globalThis.fetch=async(url,options)=>{state.calls.push({url,options});return reply(url,options);};
}
test.after(()=>{globalThis.fetch=oldFetch;process.env=savedEnv;delete globalThis.__novelAdapter;});
test("Writer exact endpoints/methods, real session, Origin, no-store and legacy returns",async()=>{
 reset();const dto={id:91,title:"Synthetic"};let reads=0;
 globalThis.fetch=async(url,options)=>{state.calls.push({url,options});return response(options.method==="GET"?(reads++===0?[dto]:dto):{novelId:91,chapterId:901,ok:true});};
 assert.deepEqual(await writer.listMyNovels(actor),[dto]);assert.deepEqual(await writer.getMyNovel(actor,91),dto);
 assert.deepEqual(await writer.getMyChapter(actor,91,901),dto);assert.deepEqual(await writer.getNovelStatistics(actor,91),dto);
 assert.equal(await writer.createNovel(actor,metadata),91);assert.equal(await writer.updateNovel(actor,91,metadata),undefined);
 assert.equal(await writer.saveChapter(actor,91,null,chapter),901);assert.equal(await writer.saveChapter(actor,91,901,{...chapter,publish:true}),901);
 assert.equal(await writer.deleteChapter(actor,91,901),undefined);assert.equal(await writer.deleteNovel(actor,91),undefined);
 assert.deepEqual(state.calls.map(c=>[new URL(c.url).pathname,c.options.method]),[
 ["/api/v1/writer/novels","GET"],["/api/v1/writer/novels/91","GET"],["/api/v1/writer/novels/91/chapters/901","GET"],["/api/v1/writer/novels/91/statistics","GET"],
 ["/api/v1/writer/novels","POST"],["/api/v1/writer/novels/91","PUT"],["/api/v1/writer/novels/91/chapters","POST"],["/api/v1/writer/novels/91/chapters/901","PUT"],["/api/v1/writer/novels/91/chapters/901","DELETE"],["/api/v1/writer/novels/91","DELETE"]]);
 for(const {options} of state.calls){assert.equal(options.headers.Cookie,"novely_session=synthetic-session");assert.equal(options.cache,"no-store");if(options.method!=="GET")assert.equal(options.headers.Origin,state.origin);}
});
test("multipart and JSON whitelist excludes fake actor, role, arbitrary URL/key",async()=>{
 reset();await writer.createNovel(actor,metadata);const form=state.calls[0].options.body;
 assert.deepEqual([...form.keys()],["title","description","status","genre","genre","cover"]);assert.deepEqual(form.getAll("genre"),["5","6"]);assert.equal(form.get("cover").name,"cover.png");assert.equal(state.calls[0].options.headers["Content-Type"],undefined);
 await writer.saveChapter(actor,91,901,{...chapter,publish:true,actorId:999,role:"admin"});
 assert.deepEqual(JSON.parse(state.calls[1].options.body),{title:chapter.title,content:chapter.content,intent:"publish"});
});
test("dot segments and malformed IDs cannot turn chapter deletion into novel deletion",async()=>{
 reset();
 for(const id of ["..",".","1/../2","01",0,-1,2147483648]) {
  await assert.rejects(writer.deleteChapter(actor,91,id),e=>e.status===404);
  await assert.rejects(writer.saveChapter(actor,91,id,chapter),e=>e.status===404);
  await assert.rejects(writer.deleteNovel(actor,id),e=>e.status===404);
 }
 await assert.rejects(novels.getNovel(".."),e=>e.status===400);
 await assert.rejects(chapters.listChapters(".."),e=>e.status===400);
 await assert.rejects(chapters.getChapter("synthetic",".."),e=>e.status===400);
 assert.equal(await catalog.getNovelDetail(".."),null);assert.equal(state.calls.length,0);
});
for(const code of ["40P01","23505","23503","COMMIT_OUTCOME_UNKNOWN"])test("mutation "+code+" surfaces once without retry or compensating legacy write",async()=>{
 reset(()=>response({code,message:"Synthetic failure"},503));
 for(const operation of [()=>writer.createNovel(actor,metadata),()=>writer.updateNovel(actor,91,metadata),()=>writer.saveChapter(actor,91,null,chapter),()=>writer.saveChapter(actor,91,901,chapter),()=>writer.deleteChapter(actor,91,901),()=>writer.deleteNovel(actor,91)]){
 const before=state.calls.length;await assert.rejects(operation(),e=>e.code===code&&e.message==="Synthetic failure");assert.equal(state.calls.length,before+1);}
});
test("network ambiguity never replays; bad Origin stops HTTP; ownership error preserved",async()=>{
 reset(()=>{throw Error("Synthetic response lost");});await assert.rejects(writer.saveChapter(actor,91,null,chapter),e=>e.code==="BACKEND_UNAVAILABLE");assert.equal(state.calls.length,1);
 reset();state.origin="https://attacker.invalid";await assert.rejects(writer.createNovel(actor,metadata),e=>e.status===403);assert.equal(state.calls.length,0);
 reset(()=>response({code:"FORBIDDEN",message:"Synthetic ownership denial"},403));await assert.rejects(writer.deleteNovel(actor,91),e=>e.status===403&&e.code==="FORBIDDEN");assert.equal(state.calls.length,1);
});
test("all public paths and genre options omit session and preserve raw DTO/query encoding",async()=>{
 const dto={synthetic:true};reset(()=>response([{genre_id:-2504},{genre_id:0},{genre_id:5}],200,{total:1}));
 await genres.listGenres();await writer.listGenreOptions();
 // List endpoint must return an array, unlike individual DTOs.
 globalThis.fetch=async(url,options)=>{state.calls.push({url,options});return response(new URL(url).pathname==="/api/v1/novels"?[]:dto,200,{total:0});};
 await novels.listNovels({from:0,to:19,q:"a & b",genre:"staging-novely-fantasy"});
 await novels.getNovel("synthetic");await chapters.listChapters("synthetic");await chapters.getChapter("synthetic",1);
 await catalog.getHomeSections();assert.deepEqual(await catalog.getNovelDetail("synthetic"),dto);
 assert.deepEqual(state.calls.map(c=>new URL(c.url).pathname),["/api/v1/genres","/api/v1/genres","/api/v1/novels","/api/v1/novels/synthetic","/api/v1/novels/synthetic/chapters","/api/v1/novels/synthetic/chapters/1","/api/v1/catalog/home","/api/v1/catalog/novels/synthetic"]);
 assert.equal(new URL(state.calls[2].url).searchParams.get("q"),"a & b");
 for(const c of state.calls){assert.equal(c.options.headers.Cookie,undefined);assert.equal(c.options.cache,"no-store");}
});
test("Writer options filter only invalid IDs; action genre errors are Vietnamese",async()=>{
 reset(()=>response([{genre_id:-2504},{genre_id:0},{genre_id:5}]));
 assert.equal((await genres.listGenres()).length,3);
 assert.deepEqual(await writer.listGenreOptions(),[{genre_id:5}]);
 for(const ids of [[-2504],[0],[5,5],[]]){
  const form=new FormData();form.set('title','Synthetic');form.set('description','Synthetic');for(const id of ids)form.append('genre',String(id));
  assert.equal((await actions.saveNovelAction(null,form)).error,ids.length?'Thể loại không hợp lệ.':'Vui lòng chọn ít nhất một thể loại.');
 }
});
test("inclusive ranges preserve exact total, nonaligned pages and limit 100",async()=>{
 const all=Array.from({length:250},(_,i)=>({novel_id:i+1}));
 reset(url=>{const q=new URL(url).searchParams;const page=Number(q.get("page")),limit=Number(q.get("limit"));assert.ok(limit<=100);return response(all.slice((page-1)*limit,page*limit),200,{total:250});});
 assert.deepEqual(await novels.listNovels({from:15,to:44}),{items:all.slice(15,45),total:250});assert.equal(state.calls.length,2);
 assert.deepEqual(await novels.listNovels({from:50,to:220}),{items:all.slice(50,221),total:250});await assert.rejects(novels.listNovels({from:-1,to:20}),e=>e.status===400);
});
test("catalog missing/database mapping, genre lookup and stable paragraph IDs",async()=>{
 reset(url=>{
 const path=new URL(url).pathname;
 if(path.endsWith("/missing")||path.endsWith("/chapters/9"))return response({code:"NOT_FOUND",message:"Synthetic missing"},404);
 if(path.endsWith("/broken"))return response({code:"DATABASE_ERROR",message:"Synthetic database error"},503);
 if(path.endsWith("/genres"))return response([{genre_id:5,slug:"staging-novely-fantasy",name:"[STAGING] Novely Fantasy"}]);
 if(path.includes("/catalog/"))return response({id:"synthetic",chapters:[{number:1,title:"First"}]});
 if(path.endsWith("/chapters/1"))return response({chapter_id:901,novel:{novel_id:91},chapter_number:1,content:"First paragraph\n\nSecond paragraph",prev_chapter:null,next_chapter:2});
 if(path.endsWith("/chapters"))return response([{chapter_id:901,chapter_number:1}]);
 return response([{slug:"synthetic",title:"Synthetic",genres:[]}],200,{total:1});
 });
 assert.equal(await catalog.getNovelDetail("missing"),null);assert.equal(await catalog.getReaderData("synthetic",0),null);assert.equal(await catalog.getReaderData("synthetic",9),null);
 await assert.rejects(catalog.getNovelDetail("broken"),e=>e.status===503);
 assert.deepEqual((await catalog.getReaderData("synthetic",1)).chapter,{number:1,title:"First",paragraphs:[{id:"p1",text:"First paragraph"},{id:"p2",text:"Second paragraph"}]});
 assert.equal((await catalog.getGenrePage("[STAGING] NOVELY FANTASY")).genre.genre_id,5);assert.deepEqual(await catalog.getGenrePage("unknown"),{genre:null,novels:[]});
 assert.equal((await catalog.searchNovels("Synthetic")).items[0].id,"synthetic");
});
test("main search keeps accent normalization, title precedence, author fallback and empty states through Express",async()=>{
 assert.equal(novels.toSearchSlug("Đường KIẾM Việt"),"duong-kiem-viet");
 const book={novel_id:91,slug:"kiem-viet",title:"Kiếm Việt",genres:[]};
 reset(url=>{
  const query=new URL(url).searchParams;
  assert.equal(query.get("slugQuery"),"kiem");
  return response([book],200,{total:1});
 });
 const title=await catalog.searchNovels("kiem");assert.equal(title.matchedBy,"title");assert.equal(title.items[0].id,book.slug);
 assert.equal(title.authorName,null);assert.equal(state.calls.length,1);
 reset(url=>{
  const query=new URL(url).searchParams;
  return query.has("authorQuery")?response([book],200,{total:1,authors:[{user_id:7,username:"catalog_author"}]}):response([],200,{total:0});
 });
 const author=await catalog.searchNovels("catalog author");assert.equal(author.matchedBy,"author");assert.equal(author.authorName,"catalog_author");
 assert.equal(new URL(state.calls[1].url).searchParams.get("authorQuery"),"catalog-author");
 for(const call of state.calls)assert.equal(call.options.headers.Cookie,undefined);
 reset(()=>response([],200,{total:0}));
 assert.deepEqual(await catalog.searchNovels("missing"),{items:[],matchedBy:null,authorName:null});
 reset(()=>response([book],200,{total:1}));assert.equal((await catalog.searchNovels("",{limit:5})).matchedBy,null);
 assert.equal(new URL(state.calls[0].url).searchParams.get("limit"),"5");
});

test("Writer action validates IDs, preserves result and invalidates reader route",async()=>{
 reset();const form=new FormData();for(const [k,v] of Object.entries({novelId:"91",title:"Synthetic",content:"Synthetic content",intent:"draft"}))form.set(k,v);
 const result=await actions.saveChapterAction(null,form);assert.equal(result.ok,true);assert.equal(result.chapterId,901);assert.equal(result.updated,false);
 assert.ok(state.revalidated.some(v=>v[0]==="/novels/[id]/chapters/[chapterNumber]"&&v[1]==="page"));
 const before=state.calls.length;form.set("chapterId","not-an-id");assert.ok((await actions.saveChapterAction(null,form)).error);assert.equal(state.calls.length,before);
 for(const file of ["novels","chapters","genres","catalog","writer"]){const source=await readFile(new URL("../src/server/services/"+file+".js",import.meta.url),"utf8");assert.doesNotMatch(source,/createAdminClient|\.from\(|retryDeadlockedQuery|uploadImage|removeImage/);}
});
