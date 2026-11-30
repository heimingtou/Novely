import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadingSync, readingPrefix, pauseReading, normalizeGuestHistory } from '../src/lib/reading-sync.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('malformed guest storage stays empty; hrefs are derived from validated identity',()=>{
 assert.deepEqual(normalizeGuestHistory([null,{},'malformed']),[]);
 assert.deepEqual(normalizeGuestHistory('{bad'),[]);
 const rows=normalizeGuestHistory([{id:1,slug:'safe',title:'Synthetic',author:'Author',lastReadAt:'2026-01-01T00:00:00Z',currentChapter:2,progress:200,detailHref:'javascript:alert(1)',resumeHref:'https://attacker.invalid'}]);
 assert.equal(rows[0].detailHref,'/novels/safe');assert.equal(rows[0].resumeHref,'/novels/safe/chapters/2');assert.equal(rows[0].progress,100);
});
test('restore barrier, microsecond token, one flight and newest coalesced measurement',async()=>{
 const load=deferred(),first=deferred(),calls=[];let live=0,max=0;
 const c=createReadingSync({accountId:1,novelId:1001,delay:5,read:()=>load.promise,write:async(a,n,input)=>{calls.push({a,n,input});max=Math.max(max,++live);const result=calls.length===1?await first.promise:{ok:true,data:{version:'2026-01-01T00:00:00.123458Z'}};live--;return result;}});
 try{const start=c.start();c.queue({chapterId:3,progress:0,scrollPosition:0});await c.flush();assert.equal(calls.length,0);
 load.resolve({ok:true,data:{chapterId:3,version:'2026-01-01T00:00:00.123456Z'}});await start;
 c.queue({chapterId:3,progress:0.2,scrollPosition:50});const sending=c.flush();await sleep(0);
 c.queue({chapterId:3,progress:0.3,scrollPosition:100});c.queue({chapterId:4,progress:0.1,scrollPosition:180});await c.flush();assert.equal(calls.length,1);
 first.resolve({ok:true,data:{version:'2026-01-01T00:00:00.123457Z'}});await sending;await sleep(20);
 assert.equal(max,1);assert.equal(calls.length,2);assert.equal(calls[0].input.expectedVersion,'2026-01-01T00:00:00.123456Z');
 assert.deepEqual(calls[1].input,{chapterId:4,progress:0.1,scrollPosition:180,expectedVersion:'2026-01-01T00:00:00.123457Z'});
 }finally{c.stop();}
});
for(const status of [409,503])test('conflict/unknown '+status+' reconciles GET once and never replays pending data',async()=>{
 let reads=0,writes=0;
 const c=createReadingSync({accountId:1,novelId:1000+status,delay:5,read:async()=>({ok:true,data:{version:++reads===1?'old':'fresh',progress:0.9}}),write:async()=>{writes++;return {ok:false,status,error:'Reconcile'};}});
 try{await c.start();c.queue({chapterId:1,progress:0.1,scrollPosition:10});await c.flush();assert.equal(reads,2);assert.equal(c.snapshot().paused,true);assert.equal(c.snapshot().progress.version,'fresh');c.queue({chapterId:1,progress:0,scrollPosition:0});await sleep(15);await c.flush();assert.equal(writes,1);}finally{c.stop();}
});
test('account/route change cancels queue, waits old flight and discards old response',async()=>{
 const old=deferred();let aWrites=0,bReads=0;
 const a=createReadingSync({accountId:1,novelId:2000,delay:50,read:async()=>({ok:true,data:{version:'A'}}),write:()=>{aWrites++;return old.promise;}});
 const b=createReadingSync({accountId:2,novelId:2000,read:async()=>{bReads++;return {ok:true,data:{version:'B'}};},write:async()=>{throw Error('No B write');}});
 try{await a.start();a.queue({chapterId:1,progress:0.5,scrollPosition:100});const flight=a.flush();await sleep(0);a.queue({chapterId:2,progress:1,scrollPosition:200});const starting=b.start();await sleep(0);assert.equal(bReads,0);old.resolve({ok:true,data:{version:'A-new'}});await flight;await starting;assert.equal(aWrites,1);assert.equal(bReads,1);assert.equal(b.snapshot().progress.version,'B');assert.equal(a.snapshot().progress.version,'A');}finally{a.stop();b.stop();}
});
test('clear cancels pending cloud data; guest/user keys never address legacy keys',async()=>{
 let writes=0;const c=createReadingSync({accountId:3,novelId:2001,delay:5,read:async()=>({ok:true,data:null}),write:async()=>{writes++;}});
 await c.start();c.queue({chapterId:1,progress:0.2,scrollPosition:20});pauseReading(3);await sleep(15);assert.equal(writes,0);c.stop();
 assert.notEqual(readingPrefix(1,7),readingPrefix(2,7));assert.notEqual(readingPrefix(null,7),readingPrefix(1,7));assert.ok(!readingPrefix(null,7).includes('v1'));
});
