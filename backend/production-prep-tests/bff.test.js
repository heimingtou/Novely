import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Production env template selects the reviewed Render origin without client secrets',()=>{
  const source=readFileSync('.env.production.example','utf8');
  const env=Object.fromEntries(source.split(/\r?\n/).filter(line=>line&&!line.startsWith('#')).map(line=>{
    const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)];
  }));
  assert.equal(env.NOVELY_BACKEND_URL,'https://novely-d33y.onrender.com');
  assert.equal(env.NOVELY_BACKEND_ALLOWED_ORIGINS,env.NOVELY_BACKEND_URL);
  assert.equal(env.NOVELY_INTEGRATION_PROFILE,'production');
  assert.equal(env.CORS_ORIGINS,'https://novely-two.vercel.app');
  assert.equal(env.AUTH_SECRET,'');assert.equal(env.SUPABASE_SECRET_KEY,'');
  assert.ok(!Object.keys(env).some(key=>key.startsWith('NEXT_PUBLIC_')&&/SECRET|BACKEND|DATABASE/.test(key)));
});

test('Production BFF: explicit HTTPS allowlist, no fallback/retry, cookie/Origin privacy',async()=>{
  const saved={env:{...process.env},fetch:globalThis.fetch,timeout:AbortSignal.timeout};
  const timeouts=[];AbortSignal.timeout=ms=>{timeouts.push(ms);return saved.timeout(ms);};
  const state={calls:[],writes:[],origin:'https://novely-two.vercel.app',cookie:'synthetic',
    response:()=>new Response(JSON.stringify({data:{ok:true}}),{headers:{'set-cookie':'novely_session=synthetic; Max-Age=86400; Path=/; HttpOnly; SameSite=Lax; Secure'}})};
  globalThis.__pc02Bff=state;
  let source=readFileSync('src/server/backend-auth-user.js','utf8');
  source=source.replace('import "server-only";','').replace(/import \{ cookies, headers \}[^\n]+/,
    `const cookies=async()=>({get:()=>({value:globalThis.__pc02Bff.cookie}),set:(...args)=>globalThis.__pc02Bff.writes.push(args)}); const headers=async()=>new Headers({origin:globalThis.__pc02Bff.origin});`)
    .replace(/import \{ ApiError \}[^\n]+/,`class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}`)
    .replace(/import \{ SESSION_COOKIE \}[^\n]+/,`const SESSION_COOKIE='novely_session';`);
  const {authUserRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  // Reviewed Render origin; HTTP is still fully synthetic in this test.
  const base='https://novely-d33y.onrender.com';
  const environment={NOVELY_INTEGRATION_PROFILE:'production',NOVELY_BACKEND_URL:base,NOVELY_BACKEND_ALLOWED_ORIGINS:base,
    CORS_ORIGINS:state.origin,NEXT_PUBLIC_SUPABASE_URL:'https://sctbtzvlzrhrhqveceln.supabase.co',AUTH_SECRET:'synthetic_shared_secret_for_offline_checks'};
  const reset=()=>{process.env={...saved.env,...environment};delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;};
  globalThis.fetch=async(...args)=>{state.calls.push(args);return state.response();};
  try{
    for(const changes of [{NOVELY_BACKEND_URL:''},{NOVELY_BACKEND_ALLOWED_ORIGINS:''},{NOVELY_BACKEND_ALLOWED_ORIGINS:'*'},
      {NOVELY_BACKEND_ALLOWED_ORIGINS:'https://*.example.invalid'},{NOVELY_BACKEND_ALLOWED_ORIGINS:base+'/path'},
      {NOVELY_BACKEND_URL:'http://localhost:4000',NOVELY_BACKEND_ALLOWED_ORIGINS:'http://localhost:4000'},
      {NOVELY_BACKEND_URL:'https://localhost',NOVELY_BACKEND_ALLOWED_ORIGINS:'https://localhost'},
      {NOVELY_BACKEND_URL:base+'/',NOVELY_BACKEND_ALLOWED_ORIGINS:base},
      {NEXT_PUBLIC_SUPABASE_URL:'https://bcttdqldlvqtmepxhxwz.supabase.co'},
      {AUTH_SECRET:''},{NODE_TLS_REJECT_UNAUTHORIZED:'0'},{CORS_ORIGINS:'*'},{CORS_ORIGINS:state.origin+',https://attacker.invalid'}]){
      reset();Object.assign(process.env,changes);const before=state.calls.length;
      await assert.rejects(authUserRequest('/auth/me'),e=>e.code==='INTEGRATION_CONFIG');assert.equal(state.calls.length,before);
    }
    reset();await authUserRequest('/auth/login',{method:'POST',body:{identifier:'synthetic',password:'synthetic'},mirrorCookie:true});
    assert.equal(timeouts.at(-1),90000);
    assert.equal(state.calls.at(-1)[0],base+'/api/v1/auth/login');
    assert.equal(state.calls.at(-1)[1].headers.Origin,state.origin);assert.equal(state.calls.at(-1)[1].cache,'no-store');
    assert.equal(state.calls.at(-1)[1].redirect,'error');assert.equal(state.writes.at(-1)[2].secure,true);
    await authUserRequest('/novels',{session:false});assert.equal(state.calls.at(-1)[1].headers.Cookie,undefined);
    state.origin='https://attacker.invalid';let before=state.calls.length;
    await assert.rejects(authUserRequest('/auth/logout',{method:'POST'}),e=>e.status===403);assert.equal(state.calls.length,before);
    state.origin=environment.CORS_ORIGINS;
    state.response=()=>new Response(JSON.stringify({error:{code:'COMMIT_OUTCOME_UNKNOWN',message:'Read again'}}),{status:503});before=state.calls.length;
    await assert.rejects(authUserRequest('/users/2/follow-toggle',{method:'POST'}),e=>e.code==='COMMIT_OUTCOME_UNKNOWN');assert.equal(state.calls.length,before+1);
    state.response=()=>new Response(JSON.stringify({data:{ok:true}}),{headers:{'set-cookie':'novely_session=synthetic; Path=/; HttpOnly; SameSite=Lax'}});
    await assert.rejects(authUserRequest('/auth/login',{method:'POST',mirrorCookie:true}),e=>e.code==='SESSION_COOKIE');
    state.response=()=>new Response(JSON.stringify({data:{ok:true}}),{headers:{'set-cookie':'novely_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax; Secure'}});
    await authUserRequest('/auth/logout',{method:'POST',mirrorCookie:true});assert.equal(state.writes.at(-1)[1],'');
    assert.equal(state.writes.at(-1)[2].secure,true);assert.equal(state.writes.at(-1)[2].maxAge,0);
    state.response=()=>{throw Error('Synthetic cold start timeout');};before=state.calls.length;
    await assert.rejects(authUserRequest('/users/2/follow-toggle',{method:'POST'}),e=>e.code==='BACKEND_UNAVAILABLE');
    assert.equal(state.calls.length,before+1); // no mutation replay after timeout
    state.response=()=>new Response(JSON.stringify({data:{ok:true}}));
    reset();Object.assign(process.env,{NOVELY_INTEGRATION_PROFILE:'staging',NOVELY_BACKEND_URL:'http://localhost:4000',NEXT_PUBLIC_SUPABASE_URL:'https://bcttdqldlvqtmepxhxwz.supabase.co'});
    await authUserRequest('/auth/me');assert.equal(timeouts.at(-1),30000);
    reset();delete process.env.NOVELY_INTEGRATION_PROFILE;
    await assert.rejects(authUserRequest('/auth/me'),e=>e.code==='INTEGRATION_CONFIG'); // old mode never gains Production implicitly
  }finally{AbortSignal.timeout=saved.timeout;globalThis.fetch=saved.fetch;process.env=saved.env;delete globalThis.__pc02Bff;}
});
