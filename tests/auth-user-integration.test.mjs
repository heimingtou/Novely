import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {registerSchema,loginSchema} from '../backend/src/modules/auth/validation.js';
const actions=await readFile(new URL('../src/app/auth/actions.js',import.meta.url),'utf8');
const schemas=await import('data:text/javascript;base64,'+Buffer.from(`import {z} from ${JSON.stringify(import.meta.resolve('zod'))};\n`+actions.slice(actions.indexOf('const loginSchema'),actions.indexOf('const firstIssue'))+'\nexport {loginSchema,registerSchema};').toString('base64'));
test('new password registration UTF-8 boundaries match Next/Express, legacy login stays compatible',()=>{
 for(const [password,ok]of [['a'.repeat(72),true],['a'.repeat(73),false],['á'.repeat(36),true],['á'.repeat(37),false],['😀'.repeat(18),true],['😀'.repeat(19),false]]){
  for(const schema of [registerSchema,schemas.registerSchema]){
   const r=schema.safeParse({username:'synthetic',email:'synthetic@example.invalid',password,confirmPassword:password,agreeTerms:schema===registerSchema?true:'on'});
   assert.equal(r.success,ok);if(!ok)assert.equal(r.error.issues[0].message,'Mật khẩu tối đa 72 byte UTF-8.');
  }
  assert.equal(loginSchema.safeParse({identifier:'synthetic',password}).success,true);
 }
});
test('actual BFF transport: session cookie, CSRF, no-store, Set-Cookie and no retry',async()=>{
 const saved={fetch:globalThis.fetch,env:{...process.env}};
 const state={writes:[],calls:[],origin:'http://localhost:3000',response:()=>new Response(JSON.stringify({data:{ok:true}}),{headers:{'set-cookie':'novely_session=synthetic; Max-Age=86400; Path=/; HttpOnly; SameSite=Lax'}})};
 globalThis.__authUserTest=state;
 let source=await readFile(new URL('../src/server/backend-auth-user.js',import.meta.url),'utf8');
 source=source.replace('import "server-only";','').replace(/import \{ cookies, headers \}[^\n]+/,`const cookies=async()=>({get:()=>({value:'synthetic'}),set:(...args)=>globalThis.__authUserTest.writes.push(args)});const headers=async()=>new Headers({origin:globalThis.__authUserTest.origin});`)
  .replace(/import \{ ApiError \}[^\n]+/,`class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}`)
  .replace(/import \{ SESSION_COOKIE \}[^\n]+/,`const SESSION_COOKIE='novely_session';`);
 const {authUserRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 process.env.NOVELY_BACKEND_URL='http://127.0.0.1:4000';process.env.NEXT_PUBLIC_SUPABASE_URL='https://bcttdqldlvqtmepxhxwz.supabase.co';process.env.CORS_ORIGINS='http://localhost:3000';
 globalThis.fetch=async(...args)=>{state.calls.push(args);return state.response();};
 try{
  await authUserRequest('/auth/login',{method:'POST',body:{identifier:'synthetic',password:'synthetic'},mirrorCookie:true});
  const options=state.calls[0][1];assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(options.headers.Cookie,'novely_session=synthetic');
  assert.deepEqual(state.writes[0],['novely_session','synthetic',{httpOnly:true,path:'/',sameSite:'lax',secure:false,maxAge:86400}]);
  await authUserRequest('/users/1',{session:false});assert.equal(state.calls.at(-1)[1].headers.Cookie,undefined);
  state.origin='https://attacker.invalid';const count=state.calls.length;await assert.rejects(authUserRequest('/auth/logout',{method:'POST'}),e=>e.status===403);assert.equal(state.calls.length,count);
  state.origin='http://localhost:3000';state.response=()=>new Response(JSON.stringify({error:{code:'COMMIT_OUTCOME_UNKNOWN',message:'Đọc lại trạng thái.'}}),{status:503});
  await assert.rejects(authUserRequest('/users/2/follow-toggle',{method:'POST'}),e=>e.code==='COMMIT_OUTCOME_UNKNOWN');assert.equal(state.calls.length,count+1);
  state.response=()=>new Response(JSON.stringify({data:{ok:true}}),{headers:{'set-cookie':'novely_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax'}});
  await authUserRequest('/auth/logout',{method:'POST',mirrorCookie:true});assert.equal(state.writes.at(-1)[1],'');assert.equal(state.writes.at(-1)[2].expires.getTime(),0);
 }finally{globalThis.fetch=saved.fetch;process.env=saved.env;delete globalThis.__authUserTest;}
});
