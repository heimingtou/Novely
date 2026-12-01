import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';

// Actual main chatbot modules; only Supabase IO and the provider are synthetic.
const state={queries:[],reply:()=>({data:[],error:null})};globalThis.__pc01Chatbot=state;
const data=source=>'data:text/javascript,'+encodeURIComponent(source);
const hook=registerHooks({resolve(s,c,next){let url;
 if(s==='server-only')url=data('export {};');
 else if(s==='@/lib/supabase/admin')url=data('export function createAdminClient(){return globalThis.__pc01Chatbot.client;}');
 else if(s.startsWith('@/'))url=new URL('../src/'+s.slice(2)+'.js',import.meta.url).href;
 return url?{url,shortCircuit:true}:next(s,c);
}});
let library,route;try{library=await import('../src/server/chatbot/library.js');route=await import('../src/app/api/chatbot/route.js');}finally{hook.deregister();}
state.client={from(table){const query={table,steps:[]};state.queries.push(query);const builder={then(resolve,reject){return Promise.resolve(state.reply(query)).then(resolve,reject);}};for(const method of ['select','eq','order','in','limit','or'])builder[method]=(...args)=>{query.steps.push([method,...args]);return builder;};return builder;}};
const originalFetch=globalThis.fetch,originalEnv={...process.env};
test.after(()=>{globalThis.fetch=originalFetch;process.env=originalEnv;delete globalThis.__pc01Chatbot;});
const novel={novel_id:71,title:'Synthetic Fantasy',slug:'synthetic-fantasy',status:'ongoing',description:'A hidden portal',author:{username:'Synthetic'},genres:[{name:'Fantasy',slug:'fantasy',description:'Magic and adventure'}]};
function reset(){state.queries=[];state.reply=q=>({data:q.table==='genres'?[{genre_id:5,name:'Fantasy',slug:'fantasy',description:'Magic'}]:q.table==='novels'?[novel]:[],error:null});}
const request=body=>new Request('http://localhost/api/chatbot',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

test('main intent routing, bounded recommendations and published-only PostgREST filters survive integration',async()=>{
 reset();assert.equal(library.getLibraryIntent('Gợi ý truyện thể loại Fantasy').useGenreDescriptions,true);
 const catalog=await library.fetchGenreCatalog();assert.deepEqual(library.matchGenreNames('Tôi thích fantasy',catalog),[5]);
 const result=await library.findRecommendedNovels('Gợi ý truyện Fantasy',{useGenreDescriptions:true,genreIds:[5]});assert.equal(result[0].novelId,71);assert.equal(result[0].genres[0].description,'Magic and adventure');assert.equal(result[0].description,undefined);
 const query=state.queries.find(q=>q.table==='novels');assert.ok(query.steps.some(s=>s[0]==='eq'&&s[1]==='published'&&s[2]===true));assert.ok(query.steps.some(s=>s[0]==='limit'&&s[1]===100));assert.ok(query.steps.some(s=>s[0]==='in'&&s[1]==='genres.genre_id'));
});
test('legacy chapter_contents remains the chapter lookup source with published chapter + novel filters',async()=>{
 reset();state.reply=q=>({data:q.table==='novels'?[novel]:[{content:'A hidden portal glows.',chapter:{chapter_number:1,title:'Portal',novel:{...novel,published:true}}}],error:null});
 const result=await library.findMatchingChapters('Trong Synthetic Fantasy chương nào có hidden portal?');assert.equal(result.chapters[0].chapterNumber,1);
 const query=state.queries.find(q=>q.table==='chapter_contents');assert.ok(query.steps.some(s=>s[0]==='eq'&&s[1]==='chapter.status'&&s[2]==='published'));assert.ok(query.steps.some(s=>s[0]==='eq'&&s[1]==='chapter.novel.published'&&s[2]===true));
 assert.ok(!JSON.stringify(result).includes('password_hash'));
});
test('missing genre description has a limited recommendation fallback, but catalog lookup remains a rollout blocker',async()=>{
 reset();state.reply=q=>q.steps.some(s=>s[0]==='select'&&s[1].includes('description'))?{data:null,error:{code:'42703',message:'genres.description missing'}}:{data:[novel],error:null};
 const result=await library.findRecommendedNovels('Fantasy',{useGenreDescriptions:true});assert.equal(result[0].novelId,71);assert.equal(result[0].genres[0].description,undefined);assert.equal(state.queries.length,2);
 const old=console.error;console.error=()=>{};try{await assert.rejects(library.fetchGenreCatalog());}finally{console.error=old;}
});
test('chatbot route preserves endpoint validation, provider replies and source whitelist without network',async()=>{
 reset();delete process.env.KEY;assert.equal((await route.POST(request({message:'Hello'}))).status,503);
 process.env.KEY='synthetic-not-a-real-key';process.env.VITE_API_URL='https://attacker.invalid/interactions';assert.equal((await route.POST(request({message:'Hello'}))).status,503);
 process.env.VITE_API_URL='https://generativelanguage.googleapis.com/v1beta/interactions';assert.equal((await route.POST(request({message:''}))).status,400);
 const calls=[];globalThis.fetch=async(url,options)=>{calls.push({url:String(url),options});return Response.json({id:'synthetic-interaction',output_text:JSON.stringify({selectedNovelIds:[71,999]})});};
 const response=await route.POST(request({message:'Gợi ý truyện Fantasy'})),body=await response.json();assert.equal(response.status,200);assert.equal(body.sources.length,1);assert.equal(body.sources[0].href,'/novels/synthetic-fantasy');assert.ok(body.reply.includes('Synthetic Fantasy'));assert.equal(calls.length,1);assert.equal(calls[0].options.cache,'no-store');assert.equal(calls[0].options.headers['x-goog-api-key'],'synthetic-not-a-real-key');
});
