import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomBytes,createHash} from 'node:crypto';
import {once} from 'node:events';
import pg from 'pg';
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma-transition/index.js';
import {limitedLocal} from '../integration-prep-tests/helpers/limited-local.js';
import {openRestore} from '../scripts/lib/restore-target.js';
import {createApp} from '../src/app.js';
import {loadConfig} from '../src/config/env.js';
import {productionPlan} from '../src/database/verify-production.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const runtimeRole='novely_runtime_prod';
test('PC02 candidate SQL / restricted Local LOGIN / HTTP workflows / exact inverse',{timeout:120000},async t=>{
  const e=await limitedLocal({includeReadTables:true,includeNovelTables:true,publicTemp:true});
  let pool,prisma,server,createdRole=false,client;
  try{
    assert.equal((await e.admin.query('SELECT EXISTS(SELECT FROM pg_roles WHERE rolname=$1) AS present',[runtimeRole])).rows[0].present,false,'Do not touch a pre-existing Local role');
    // Metadata-only fixture, copied from guarded 127.0.0.1/novely_restore_test.
    // No Production/Staging credentials, data or connections are used.
    const source=await openRestore();
    try{
      const {rows:indexes}=await source.client.query(`SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY indexname`);
      for(const index of indexes){
        const exists=(await e.admin.query('SELECT to_regclass($1) AS value',['public.'+index.indexname])).rows[0].value;
        if(!exists)await e.admin.query(index.indexdef);
      }
      const {rows:functions}=await source.client.query("SELECT proname,pg_get_functiondef(oid) AS definition FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY proname");
      assert.equal(functions.length,8);
      for(const fn of functions){
        if(fn.proname==='recalc_counters')await e.admin.query(fn.definition);
      }
    }finally{source.client.release();await source.pool.end();}
    // Replace only the helper's synthetic policies in this disposable DB.
    const {rows:oldPolicies}=await e.admin.query("SELECT tablename,policyname FROM pg_policies WHERE schemaname='public'");
    for(const p of oldPolicies)await e.admin.query(`DROP POLICY "${p.policyname}" ON public."${p.tablename}"`);
    for(const table of productionPlan.transitionTables)await e.admin.query(`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY; ALTER TABLE public."${table}" NO FORCE ROW LEVEL SECURITY`);
    await e.admin.query(`CREATE POLICY novely_backend_genres_select ON public.genres FOR SELECT TO "${e.role}" USING(true)`);
    await e.admin.query('ALTER TABLE public.genres ADD COLUMN description text');
    await e.admin.query(`ALTER ROLE "${e.role}" IN DATABASE "${e.database}" SET pgrst.jwt_secret='synthetic_secret_should_not_leave_sql'`);
    const preserved=await readFile('backend/scripts/sql/production-preserved-security.sql','utf8');
    const baselineSnapshot=(await e.admin.query(preserved)).rows[0];
    for(const key of ['acls','columnAcls','schemas','databaseAcl','defaults','memberships']){
      for(const row of baselineSnapshot.metadata[key]??[])assert.equal(typeof row.grantor,'string',`${key}: grantor must be preserved`);
    }
    assert.doesNotMatch(JSON.stringify(baselineSnapshot.metadata),/synthetic_secret_should_not_leave_sql/);
    assert.ok(baselineSnapshot.metadata.settings.some(setting=>setting.other_setting_names.includes('pgrst.jwt_secret')));
    const baseline=baselineSnapshot.fingerprint;
    const legacyDefinitions=(await e.admin.query("SELECT proname AS name,pg_get_functiondef(oid) AS definition FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY proname")).rows;
    const catalogSql=await readFile('backend/scripts/sql/catalog-snapshot.sql','utf8');
    const baselineCatalog=(await e.admin.query(catalogSql)).rows[0].catalog;
    const original=(await readFile('database/proposals/pc02-production-access.sql','utf8'));
    await t.test('unapproved original proposal stops on Local identity before creating anything',async()=>{
      client=await e.admin.connect();
      try{await client.query('BEGIN');await assert.rejects(client.query(original),err=>err.code==='P0001');}
      finally{await client.query('ROLLBACK');client.release();client=null;}
      assert.equal((await e.admin.query('SELECT EXISTS(SELECT FROM pg_roles WHERE rolname=$1) AS present',[runtimeRole])).rows[0].present,false);
    });
    // Only the application delta is executed in the Local fixture. Production
    // target/review interlocks are NOT relaxed in the checked-in proposal.
    // Local PostgreSQL does not generate Supabase's administrative membership.
    // Require ZERO memberships locally; exercise the original platform guard
    // separately in management-sql.local.test.js over exact synthetic catalogs.
    // This translation is test-only; the Production SQL remains byte-for-byte strict.
    const platformGuardStart=original.indexOf('  -- Supabase PG16+');
    const platformGuardEnd=original.indexOf('  OR EXISTS(SELECT FROM pg_class c',platformGuardStart);
    assert.ok(platformGuardStart>0&&platformGuardEnd>platformGuardStart);
    const localCandidate=original.slice(0,platformGuardStart)
      + "  OR EXISTS(SELECT FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='novely_runtime_prod') OR member=(SELECT oid FROM pg_roles WHERE rolname='novely_runtime_prod'))\n"
      + original.slice(platformGuardEnd);
    const delta=localCandidate.slice(localCandidate.indexOf('CREATE ROLE novely_runtime_prod')).replaceAll('DATABASE postgres',`DATABASE "${e.database}"`);
    client=await e.admin.connect();
    try{await client.query('BEGIN');await client.query('SET LOCAL search_path=pg_catalog,public,pg_temp');await client.query(delta);await client.query('COMMIT');createdRole=true;}
    catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();client=null;}
    await t.test('only 156 column rows / 13 DELETE / 44 net-new policies / 7 workflows; preserved baseline unchanged',async()=>{
      assert.equal((await e.admin.query(preserved)).rows[0].fingerprint,baseline);
      const columns=(await e.admin.query("SELECT count(*)::int AS n FROM information_schema.column_privileges WHERE table_schema='public' AND grantee=$1",[runtimeRole])).rows[0].n;
      assert.equal(columns,156);
      const deletes=(await e.admin.query("SELECT count(*)::int AS n FROM information_schema.table_privileges WHERE table_schema='public' AND grantee=$1 AND privilege_type='DELETE'",[runtimeRole])).rows[0].n;
      assert.equal(deletes,13);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'")).rows[0].n,45);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM pg_proc WHERE pronamespace='public'::regnamespace")).rows[0].n,15);
      const planPolicies=JSON.parse(await readFile('backend/src/database/production-policies.json','utf8'));
      const actual=(await e.admin.query("SELECT tablename,policyname,permissive,roles::text[] roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname")).rows;
      assert.deepEqual(actual,planPolicies.map(p=>p.policyname==='novely_backend_genres_select'?{...p,roles:[e.role]}:p));
      const definitions=(await e.admin.query(`SELECT p.proname AS name,pg_get_function_identity_arguments(p.oid) AS args,pg_get_userbyid(p.proowner) AS owner,
        p.prosecdef AS "securityDefiner",p.prorettype::regtype::text AS "returnType",encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS "definitionSha256"
        FROM pg_proc p WHERE p.pronamespace='public'::regnamespace ORDER BY p.proname`)).rows;
      assert.deepEqual(definitions.filter(f=>f.securityDefiner),productionPlan.reviewedPublicFunctions.filter(f=>f.securityDefiner));
      for(const fn of legacyDefinitions){
        const after=(await e.admin.query('SELECT pg_get_functiondef(oid) AS definition FROM pg_proc WHERE pronamespace=\'public\'::regnamespace AND proname=$1',[fn.name])).rows[0].definition;
        assert.equal(after,fn.definition,'Legacy function must remain byte-for-byte unchanged');
        // Local legacy dump contains Windows CRLF; strict runtime compares RAW
        // hashes and is NOT relaxed. LF comparison here documents source parity.
        const normalized=createHash('sha256').update(fn.definition.replaceAll('\r\n','\n')).digest('hex');
        assert.equal(normalized,productionPlan.reviewedPublicFunctions.find(f=>f.name===fn.name).definitionSha256,fn.name);
      }
      for(const name of productionPlan.reviewedPublicFunctions.filter(f=>f.securityDefiner).map(f=>f.name)){
        const acl=(await e.admin.query(`SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS role,a.privilege_type,a.is_grantable
          FROM pg_proc p,LATERAL aclexplode(p.proacl) a WHERE p.pronamespace='public'::regnamespace AND p.proname=$1`,[name])).rows;
        assert.deepEqual(acl.map(r=>r.role).sort(),[runtimeRole,'postgres'].sort());
        assert.equal(acl.every(r=>r.privilege_type==='EXECUTE'&&(r.role==='postgres'||!r.is_grantable)),true);
      }
      const catalog=(await e.admin.query(catalogSql)).rows[0].catalog;
      const candidateHashes=Object.fromEntries(Object.keys(productionPlan.schemaHashes).map(key=>[key,hash(catalog[key])]));
      // Security-only delta must preserve ALL business schema surfaces byte for
      // byte. PG18 NOT NULL catalog entries differ from PG17; never overwrite a
      // pinned PG17 hash with that Local observation or relax runtime admission.
      for(const key of Object.keys(candidateHashes))assert.equal(candidateHashes[key],hash(baselineCatalog[key]),key);
      const staging=JSON.parse(await readFile('backend/src/database/staging-social-plan.json','utf8'));
      assert.equal(hash(catalog.columns.filter(c=>!(c.table==='genres'&&c.name==='description'))),staging.schemaHashes.columns);
      assert.ok(catalog.columns.some(c=>c.table==='genres'&&c.name==='description'&&c.type==='text'&&c.default===null&&!c.notNull));
      await mkdir('backend/.local/pc02-2',{recursive:true});
      await writeFile('backend/.local/pc02-2/local-candidate-metadata.json',JSON.stringify({kind:'Local PG18 source-derived candidate, NOT Production attestation',schemaHashes:candidateHashes,
        stagingComparison:Object.fromEntries(Object.keys(candidateHashes).map(key=>[key,candidateHashes[key]===staging.schemaHashes[key]])),columns:catalog.columns},null,2));
    });
    const password=randomBytes(48).toString('base64url');
    await e.admin.query(`ALTER ROLE novely_runtime_prod LOGIN PASSWORD '${password}'`);
    const options=e.admin.options,connectionString=new URL(options.connectionString);
    connectionString.username=runtimeRole;connectionString.password=password;
    pool=new pg.Pool({connectionString:connectionString.toString(),max:1,options:'-c timezone=UTC -c search_path=pg_catalog,public,pg_temp',statement_timeout:15000});
    await t.test('Render overlap admits two runtime sessions and rejects the third',async()=>{
      assert.equal((await e.admin.query('SELECT rolconnlimit FROM pg_roles WHERE rolname=$1',[runtimeRole])).rows[0].rolconnlimit,2);
      const held=await pool.connect(),second=new pg.Client({connectionString:connectionString.toString()}),third=new pg.Client({connectionString:connectionString.toString()});
      try{
        await second.connect();
        await assert.rejects(()=>third.connect(),error=>error.code==='53300');
      }finally{await third.end();await second.end();held.release();}
    });
    await t.test('restricted LOGIN denies counter/role escalation, direct novel INSERT, description and sequences',async()=>{
      const r=(await pool.query('SELECT current_user AS role,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
      assert.deepEqual(r,{role:runtimeRole,rolsuper:false,rolbypassrls:false});
      for(const sql of ["UPDATE public.users SET role='admin'","INSERT INTO public.novels(title) VALUES('denied')",'SELECT description FROM public.genres',
        "UPDATE public.interact_novel SET view=0","SELECT nextval('public.users_user_id_seq')"]){
        await assert.rejects(pool.query(sql),err=>err.code==='42501',sql);
      }
      assert.equal((await pool.query("SELECT has_database_privilege(current_user,current_database(),'CREATE') AS allowed")).rows[0].allowed,false);
      const verifier=await readFile('backend/src/database/verify-production.js','utf8');
      const grantCheck=verifier.match(/client\.query\(`(WITH actor AS[\s\S]*?AS delegated)`\)/)[1];
      assert.equal((await pool.query(grantCheck)).rows[0].delegated,false);
      await e.admin.query('GRANT SELECT(user_id) ON public.users TO novely_runtime_prod WITH GRANT OPTION');
      try{assert.equal((await pool.query(grantCheck)).rows[0].delegated,true);}
      finally{await e.admin.query('REVOKE GRANT OPTION FOR SELECT(user_id) ON public.users FROM novely_runtime_prod');}
      assert.equal((await pool.query(grantCheck)).rows[0].delegated,false);
    });
    prisma=new PrismaClient({adapter:new PrismaPg(pool,{schema:'public',disposeExternalPool:false}),log:[],errorFormat:'minimal',transactionOptions:{maxWait:12000,timeout:5000}});
    const secret=randomBytes(48).toString('base64url'),origin='https://novely-two.vercel.app';
    // SQL permission/HTTP Local evidence only; never impersonate PG17/TLS admission.
    const config={...loadConfig({NODE_ENV:'production',AUTH_SECRET:secret,CORS_ORIGINS:origin}),libraryPrivacy:true,socialEnabled:true};
    const coverStorage={deleteOldAfterCommit:false,async upload({key}){return 'https://example.invalid/owned-covers/'+key;},async removeOwned(){}};
    server=createApp({config,getClient:async()=>prisma,coverStorage,logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');
    const request=async(path,{method='GET',cookie,body}={})=>{
      const multipart=body instanceof FormData;
      const r=await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`,{method,headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body&&!multipart?{'Content-Type':'application/json'}:{})},body:multipart?body:body?JSON.stringify(body):undefined});
      return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0],headers:r.headers};
    };
    const users=[];let novelId,chapterId;
    try{
      await t.test('actual Express/Prisma registration/login/me + secure session',async()=>{
        for(const username of ['pc02_author','pc02_reader','pc02_rollback']){
          const r=await request('auth/register',{method:'POST',body:{username,email:username+'@example.invalid',password:'SyntheticPass123!',confirmPassword:'SyntheticPass123!',agreeTerms:true}});
          assert.equal(r.status,201,JSON.stringify(r.body));assert.match(r.headers.get('set-cookie'),/Secure/);users.push({id:r.body.data.user.id,cookie:r.cookie});
        }
        assert.equal((await request('auth/login',{method:'POST',body:{identifier:'pc02_reader',password:'SyntheticPass123!'}})).status,200);
        assert.equal((await request('auth/me',{cookie:users[1].cookie})).status,200);
      });
      await t.test('promotion and novel creation roll back atomically on failure',async()=>{
        const c=await pool.connect();
        try{
          await c.query('BEGIN');await c.query("SELECT set_config('novely.actor_id',$1,true)",[String(users[2].id)]);
          await c.query("SELECT public.novely_be04_create_novel('Rollback synthetic','pc02-rollback','Local only','ongoing',NULL)");
          assert.equal((await c.query('SELECT role FROM public.users WHERE user_id=$1',[users[2].id])).rows[0].role,'author');
          await assert.rejects(c.query('SELECT 1/0'),err=>err.code==='22012');
        }finally{await c.query('ROLLBACK');c.release();}
        assert.equal((await e.admin.query('SELECT role FROM public.users WHERE user_id=$1',[users[2].id])).rows[0].role,'reader');
        assert.equal((await e.admin.query("SELECT count(*)::int n FROM public.novels WHERE slug='pc02-rollback'")).rows[0].n,0);
      });
      await t.test('Writer promotion, stats remain absent before first view; Social view records atomically',async()=>{
        const genre=(await e.admin.query("INSERT INTO public.genres(name,slug) VALUES('PC02 local synthetic','pc02-local-synthetic') RETURNING genre_id")).rows[0];
        const form=new FormData();form.set('title','PC02 synthetic novel');form.set('description','Local only');form.set('status','ongoing');form.append('genre',String(genre.genre_id));
        form.set('cover',new File([new Uint8Array([137,80,78,71,13,10,26,10])],'synthetic.png',{type:'image/png'}));
        const n=await request('writer/novels',{method:'POST',cookie:users[0].cookie,body:form});
        assert.equal(n.status,201,JSON.stringify(n.body));novelId=n.body.data.novelId;
        assert.equal((await e.admin.query('SELECT role FROM public.users WHERE user_id=$1',[users[0].id])).rows[0].role,'author');
        assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.interact_novel WHERE novel_id=$1',[novelId])).rows[0].n,0);
        const c=await request(`writer/novels/${novelId}/chapters`,{method:'POST',cookie:users[0].cookie,body:{title:'Chapter one',content:'Synthetic UTF-8 text',intent:'publish'}});
        assert.equal(c.status,201,JSON.stringify(c.body));chapterId=c.body.data.chapterId;
        const view=await request(`chapters/${chapterId}/views`,{method:'POST',body:{}});assert.equal(view.status,200,JSON.stringify(view.body));
        assert.equal((await e.admin.query('SELECT view::text FROM public.interact_novel WHERE novel_id=$1',[novelId])).rows[0].view,'1');
        assert.equal((await e.admin.query('SELECT count_view FROM public.chapters WHERE chapter_id=$1',[chapterId])).rows[0].count_view,1);
        const views=await Promise.all(Array.from({length:4},()=>request(`chapters/${chapterId}/views`,{method:'POST',body:{}})));
        assert.equal(views.every(r=>r.status===200),true);
        assert.equal((await e.admin.query('SELECT view::text FROM public.interact_novel WHERE novel_id=$1',[novelId])).rows[0].view,'5');
        assert.equal((await e.admin.query('SELECT count_view FROM public.chapters WHERE chapter_id=$1',[chapterId])).rows[0].count_view,5);
        assert.equal((await e.admin.query('SELECT count_view FROM public.interact_novel_day WHERE novel_id=$1',[novelId])).rows[0].count_view,5);
      });
      await t.test('Library own-only / FK cleanup, no actor context leakage; exact recovery',async()=>{
        assert.equal((await request(`library/bookshelves/${novelId}`,{method:'PUT',cookie:users[1].cookie,body:{}})).status,200);
        const a=await request('library/bookshelves',{cookie:users[0].cookie});assert.equal(a.status,200);assert.equal(a.body.data.length,0);
        assert.equal((await pool.query('SELECT count(*)::int n FROM public.bookshelves')).rows[0].n,0);
        const denied=await pool.query('UPDATE public.chapters SET count_like=999 WHERE chapter_id=$1',[chapterId]);
        assert.equal(denied.rowCount,0,'No-context UPDATE must be hidden by RLS');
        const authorConnection=await pool.connect();
        try{
          await authorConnection.query('BEGIN');await authorConnection.query("SELECT set_config('novely.actor_id',$1,true)",[String(users[0].id)]);
          await assert.rejects(authorConnection.query('UPDATE public.chapters SET count_like=999 WHERE chapter_id=$1',[chapterId]),err=>err.code==='42501');
        }finally{await authorConnection.query('ROLLBACK');authorConnection.release();}
        assert.equal((await e.admin.query('SELECT count_like FROM public.chapters WHERE chapter_id=$1',[chapterId])).rows[0].count_like,0);
        assert.equal((await request(`writer/novels/${novelId}`,{method:'DELETE',cookie:users[0].cookie})).status,200);
        assert.equal((await e.admin.query('SELECT count(*)::int n FROM public.bookshelves WHERE novel_id=$1',[novelId])).rows[0].n,0);
      });
    }finally{
      server.closeAllConnections();await new Promise(r=>server.close(r));server=null;
      await prisma.$disconnect();prisma=null;await pool.end();pool=null;
      if(novelId)await e.admin.query('DELETE FROM public.novels WHERE novel_id=$1',[novelId]);
      if(users.length)await e.admin.query('DELETE FROM public.users WHERE user_id=ANY($1::int[])',[users.map(u=>u.id)]);
      await e.admin.query("DELETE FROM public.genres WHERE slug='pc02-local-synthetic'");
    }
    await t.test('inverse removes only net-new security objects and restores preserved metadata hash',async()=>{
      const inverse=await readFile('database/proposals/pc02-production-recovery.sql','utf8');
      const core=inverse.slice(inverse.indexOf('ALTER ROLE novely_runtime_prod NOLOGIN;')).replaceAll('DATABASE postgres',`DATABASE "${e.database}"`);
      client=await e.admin.connect();
      try{await client.query('BEGIN');await client.query(core);await client.query('COMMIT');createdRole=false;}
      catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();client=null;}
      assert.equal((await e.admin.query(preserved)).rows[0].fingerprint,baseline);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM pg_policies WHERE schemaname='public'")).rows[0].n,1);
      assert.equal((await e.admin.query("SELECT count(*)::int n FROM pg_proc WHERE pronamespace='public'::regnamespace")).rows[0].n,8);
    });
  }finally{
    if(client){await client.query('ROLLBACK');client.release();}
    if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
    await prisma?.$disconnect();await pool?.end();
    await e.close(); // Existing helper verifies exact Local path, DB/role cleanup and source schema unchanged.
    if(createdRole){const c=await openRestore();try{await c.client.query('DROP ROLE novely_runtime_prod');}finally{c.client.release();await c.pool.end();}}
  }
});
