import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
const state={user:{id:1},calls:[]};globalThis.__socialActions=state;
const data=s=>'data:text/javascript,'+encodeURIComponent(s);
const hook=registerHooks({resolve(s,c,next){let url;
 if(s==='server-only')url=data('export {};');
 else if(s==='@/server/auth/dal')url=data('export async function getCurrentUser(){return globalThis.__socialActions.user;}');
 else if(s==='@/server/backend-auth-user')url=data('export async function authUserRequest(path,options){return globalThis.__socialActions.request(path,options);}');
 else if(s.startsWith('@/'))url=new URL('../src/'+s.slice(2)+(s.endsWith('.mjs')?'':'.js'),import.meta.url).href;
 return url?{url,shortCircuit:true}:next(s,c);
}});
let actions;try{actions=await import('../src/app/social/actions.js');}finally{hook.deregister();}
state.request=async(path,options)=>{state.calls.push({path,...options});return {synthetic:true};};
test.after(()=>delete globalThis.__socialActions);
test('session comparator protects all account actions including guest views before transport',async()=>{
 state.calls=[];state.user={id:2};assert.equal((await actions.accountSocial(1,'novelLike',7)).code,'ACCOUNT_CHANGED');
 assert.equal((await actions.accountSocial(null,'view',7)).code,'ACCOUNT_CHANGED');
 state.user=null;assert.equal((await actions.accountSocial(1,'createComment',7,{content:'x'})).status,401);
 assert.equal(state.calls.length,0);assert.equal((await actions.accountSocial(null,'view',7)).ok,true);state.user={id:1};
});
test('all 17 endpoint contracts, public session omission and mutation methods remain exact',async()=>{
 state.calls=[];
 for(const kind of ['novel','chapter']){await actions.readSocial(kind+'Count',7);for(const operation of ['Own','Like','Unlike'])await actions.accountSocial(1,kind+operation,7);}
 await actions.readSocial('comments',9,{page:2,parentId:'9007199254740993'});
 await actions.accountSocial(1,'createComment',9,{content:'Hi',parentId:'9007199254740993',userId:999,role:'admin'});
 await actions.accountSocial(1,'editComment','9007199254740993',{content:'Edit',userId:999});
 await actions.accountSocial(1,'deleteComment','9007199254740993');
 await actions.readSocial('reviews',7,{page:2});await actions.accountSocial(1,'ownReview',7);
 await actions.accountSocial(1,'saveReview',7,{rating:4,content:' Review ',role:'admin'});await actions.accountSocial(1,'deleteReview',7);await actions.accountSocial(1,'view',9);
 assert.equal(state.calls.length,17);
 assert.deepEqual(state.calls.map(c=>c.method),['GET','GET','PUT','DELETE','GET','GET','PUT','DELETE','GET','POST','PATCH','DELETE','GET','GET','PUT','DELETE','POST']);
 for(const i of [0,4,8,12])assert.equal(state.calls[i].session,false);
 assert.equal(state.calls[8].path,'/chapters/9/comments?page=2&limit=20&parentId=9007199254740993');
 assert.equal(state.calls[10].path,'/comments/9007199254740993');assert.deepEqual(state.calls[9].body,{content:'Hi',parentId:'9007199254740993'});
 assert.deepEqual(state.calls[14].body,{rating:4,content:'Review'});assert.deepEqual(state.calls[16].body,{});
 for(const call of state.calls){assert.equal(call.body?.userId,undefined);assert.equal(call.body?.role,undefined);}
});
test('invalid IDs/paging/Unicode/action names fail before transport; unexpected failures hide details',async()=>{
 state.calls=[];
 for(const target of [-1,0,'7','../7',2147483648])assert.equal((await actions.readSocial('novelCount',target)).status,400);
 assert.equal((await actions.readSocial('comments',7,{parentId:9007199254740993})).status,400);
 assert.equal((await actions.readSocial('reviews',7,{page:0})).status,400);
 assert.equal((await actions.accountSocial(1,'createComment',9,{content:'🌿'.repeat(1501)})).status,400);
 assert.equal((await actions.accountSocial(1,'saveReview',9,{rating:5,content:'🌿'.repeat(3001)})).status,400);
 assert.equal((await actions.readSocial('view',7)).status,400);assert.equal((await actions.accountSocial(1,'arbitrary',7)).status,400);assert.equal(state.calls.length,0);
 state.request=async()=>{throw Error('secret SQL detail');};const result=await actions.accountSocial(1,'novelLike',7);assert.equal(result.status,503);assert.ok(!JSON.stringify(result).includes('secret'));
});
