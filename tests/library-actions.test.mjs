import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const state={user:{id:1},calls:[]};globalThis.__libraryActions=state;
const moduleURL=s=>'data:text/javascript,'+encodeURIComponent(s);
const hook=registerHooks({resolve(s,c,next){let url;
 if(s==='server-only')url=moduleURL('export {};');
 else if(s==='@/server/auth/dal')url=moduleURL('export async function getCurrentUser(){return globalThis.__libraryActions.user;}');
 else if(s==='@/server/backend-auth-user')url=moduleURL(`export async function authUserRequest(path,options={}){return globalThis.__libraryActions.request(path,options);}`);
 else if(s.startsWith('@/'))url=new URL('../src/'+s.slice(2)+'.js',import.meta.url).href;
 return url?{url,shortCircuit:true}:next(s,c);
}});
let actions;try{actions=await import('../src/app/library/actions.js');}finally{hook.deregister();}
state.request=async(path,options)=>{state.calls.push({path,options});return {synthetic:true};};
test.after(()=>delete globalThis.__libraryActions);
test('current session must match intended account before any backend request',async()=>{
 state.calls=[];state.user={id:2};assert.equal((await actions.saveBook(1,9)).code,'ACCOUNT_CHANGED');assert.equal(state.calls.length,0);
 state.user=null;assert.equal((await actions.clearHistory(1)).status,401);assert.equal(state.calls.length,0);state.user={id:1};
});
test('all mutation and per-novel read contracts route exactly; actor is never forwarded',async()=>{
 state.calls=[];
 await actions.getBook(1,9);await actions.saveBook(1,9);await actions.updateReadingStatus(1,9,null);await actions.removeBook(1,9);
 await actions.getProgress(1,9);const input={chapterId:7,progress:0.5,scrollPosition:40,expectedVersion:'2026-01-01T00:00:00.123456Z'};
 await actions.saveProgress(1,9,input);await actions.deleteProgress(1,9,input.expectedVersion);await actions.clearHistory(1);
 assert.deepEqual(state.calls.map(c=>[c.path,c.options.method]),[['/library/bookshelves/9','GET'],['/library/bookshelves/9','PUT'],['/library/bookshelves/9','PATCH'],['/library/bookshelves/9','DELETE'],['/reading/progress/9','GET'],['/reading/progress/9','PUT'],['/reading/progress/9','DELETE'],['/reading/history','DELETE']]);
 assert.deepEqual(state.calls[5].options.body,input);assert.deepEqual(state.calls[2].options.body,{readingStatus:null});
 for(const c of state.calls)assert.equal(c.options.body?.userId,undefined);
 state.calls=[];assert.equal((await actions.removeBook(1,'..')).status,400);assert.equal(state.calls.length,0);
});
test('all pages beyond 100 are fetched, status NULL preserved and filters reach API',async()=>{
 state.calls=[];
 state.request=async(path,options)=>{state.calls.push({path,options});const u=new URL('http://local'+path),page=Number(u.searchParams.get('page'));const total=u.pathname.includes('bookshelves')?201:101;
 return {data:Array.from({length:Math.min(100,Math.max(0,total-(page-1)*100))},(_,i)=>({novel:{novelId:(page-1)*100+i+1},readingStatus:null})),meta:{totalPages:Math.ceil(total/100),total}};};
 const result=await actions.loadLibrary(1,{q:'Synthetic',readingStatus:'unknown'});assert.equal(result.ok,true);assert.equal(result.data.bookshelves.length,201);assert.equal(result.data.history.length,101);assert.equal(state.calls.length,5);
 assert.ok(result.data.bookshelves.every(row=>row.readingStatus===null));assert.ok(state.calls.filter(c=>c.path.startsWith('/library')).every(c=>new URL('http://local'+c.path).searchParams.get('readingStatus')==='unknown'));
});
