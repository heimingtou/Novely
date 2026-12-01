if(process.env.NOVELY_PC01_OFFLINE!=='approved-local')throw Error('Explicit Local-only approval required');
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,openSync,closeSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium,expect} from '@playwright/test';
import {createSessionTokens} from '../backend/src/modules/auth/token.js';
const directory='backend/.local/pc01',secret='synthetic-pc01-session-secret-not-for-production';
const calls=[],result={offline:true,checks:[],passed:false},errors=[];let child,browser;
const card={id:'pc01-story',title:'PC01 synthetic story',description:'Offline fixture',hearts:'0',likes:'0',genres:'Fantasy',coverImage:'/CardStorys1.jpg',badges:[]};
const sections=Array.from({length:7},(_,i)=>({key:'pc01-'+i,title:'PC01 section '+i,items:[card]}));
let logoutFinished=false;
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;calls.push({path,method:req.method,hasCookie:Boolean(req.headers.cookie)});res.setHeader('Content-Type','application/json');let data;
 if(path==='/api/v1/genres')data=[{genre_id:5,name:'PC01 Fantasy',slug:'pc01-fantasy'}];
 else if(path==='/api/v1/catalog/home')data=sections;
 else if(path==='/api/v1/auth/me')data=req.headers.cookie?{id:77,username:'pc01_synthetic',role:'reader',expiresAt:Date.now()+86400000}:null;
 else if(path==='/api/v1/auth/logout'){await new Promise(r=>setTimeout(r,700));logoutFinished=true;res.setHeader('Set-Cookie','novely_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax');data={ok:true};}
 else if(['/api/v1/library/bookshelves','/api/v1/reading/history'].includes(path)){res.end(JSON.stringify({data:[],meta:{page:1,limit:100,total:0,totalPages:0}}));return;}
 else {res.statusCode=404;res.end(JSON.stringify({error:{code:'NOT_FOUND',message:'Offline fixture not found'}}));return;}
 res.end(JSON.stringify({data}));
});
const pass=name=>{result.checks.push(name);console.log('PASS '+name);};
try{
 server.listen(4000,'127.0.0.1');await once(server,'listening');
 const output=openSync(directory+'/next-smoke.stdout.log','w'),err=openSync(directory+'/next-smoke.stderr.log','w');
 const env={...process.env,NODE_ENV:'production',NOVELY_BACKEND_URL:'http://127.0.0.1:4000',NEXT_PUBLIC_SUPABASE_URL:'https://bcttdqldlvqtmepxhxwz.supabase.co',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic-pc01-public-key',SUPABASE_SECRET_KEY:'synthetic-pc01-server-key',AUTH_SECRET:secret,CORS_ORIGINS:'http://localhost:3000',VITE_API_URL:'https://generativelanguage.googleapis.com/v1beta/interactions',KEY:'synthetic-pc01-provider-key',NODE_OPTIONS:'--require='+resolve(directory+'/offline-guard.cjs')};
 child=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-p','3000'],{cwd:process.cwd(),env,windowsHide:true,stdio:['ignore',output,err]});closeSync(output);closeSync(err);
 let ready=false;for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('Offline Next exited');try{const r=await fetch('http://localhost:3000');await r.body?.cancel();if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}assert.equal(ready,true);
 browser=await chromium.launch({channel:'chrome',headless:true});const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.message));
 await context.route('**/*',async route=>{const url=new URL(route.request().url());if(!['localhost','127.0.0.1'].includes(url.hostname))throw Error('External browser request denied');await route.continue();});
 await page.goto('http://localhost:3000');await expect(page.locator('.homeContaint .Contain')).toHaveCount(7);await expect(page.locator('.home-hero')).toBeVisible();await expect(page.getByRole('button',{name:'Mở trợ lý Novely',exact:true})).toBeVisible();
 pass('merged production build renders Homepage7 sections, main Hero and chatbot widget with BE public DTO');
 await page.route('**/api/chatbot',route=>route.fulfill({json:{reply:'PC01 offline chatbot response',interactionId:'synthetic',sources:[{title:card.title,href:'/novels/pc01-story',author:'Synthetic',genres:['Fantasy']}]}}));
 await page.getByRole('button',{name:'Mở trợ lý Novely',exact:true}).click();await page.locator('.chatbot-popup input[name=message]').fill('PC01 synthetic message');await page.getByRole('button',{name:'Gửi tin nhắn',exact:true}).click();await expect(page.getByText('PC01 offline chatbot response',{exact:true})).toBeVisible();await expect(page.locator('.chatbot-sources a')).toHaveAttribute('href','/novels/pc01-story');await page.getByRole('button',{name:'Đóng cửa sổ chat',exact:true}).click();
 pass('main chatbot open/send/reply/sources/close preserved; browser AI response is explicitly mocked');
 const signed=await createSessionTokens({secret}).sign({userId:77,role:'reader'},86400);await context.addCookies([{name:'novely_session',value:signed.token,url:'http://localhost:3000',httpOnly:true,sameSite:'Lax'}]);await page.goto('http://localhost:3000/library');await expect(page.locator('.library-subtitle')).toHaveText('Dữ liệu thư viện tài khoản');
 await page.getByRole('button',{name:'Menu tài khoản',exact:true}).click();await page.getByRole('button',{name:'Đăng xuất',exact:true}).click();await page.waitForTimeout(150);assert.equal(new URL(page.url()).pathname,'/library');assert.equal(logoutFinished,false);
 await page.waitForURL(url=>url.pathname==='/');assert.equal(logoutFinished,true);assert.ok(!(await context.cookies()).some(c=>c.name==='novely_session'));assert.equal(calls.filter(c=>c.path==='/api/v1/auth/logout').length,1);
 pass('main logout-to-Home intent waits for BE03 Set-Cookie/session logout; no nested link/navigation race');
 assert.ok(calls.filter(c=>c.path==='/api/v1/genres'||c.path==='/api/v1/catalog/home').every(c=>!c.hasCookie));assert.deepEqual(errors,[]);pass('public adapters omit session cookies; no browser page errors');
 await page.screenshot({path:directory+'/offline-home.png',fullPage:true});result.passed=true;
}finally{
 await browser?.close();if(child&&child.exitCode===null){child.kill();await once(child,'exit');}server.closeAllConnections();await new Promise(r=>server.close(r));
 result.calls=calls;writeFileSync(directory+'/browser-smoke.json',JSON.stringify(result,null,2));
}
