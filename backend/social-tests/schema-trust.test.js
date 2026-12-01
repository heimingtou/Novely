import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {novelLocal} from '../novel-tests/helpers/local.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';
test('Social public-schema trust and temp shadowing via restricted LOGIN', {timeout:120000},async t=>{
 const e=await novelLocal({publicTemp:true}),roles=[];
 try{
  await e.enableWrites();
  const candidate=JSON.parse(await readFile('backend/src/database/staging-social-plan.json','utf8'));
  await e.admin.query((await readFile('database/proposals/be06-social-access.sql','utf8')).replaceAll('__NOVELY_BE06_ROLE__','"'+e.role+'"').replaceAll('__NOVELY_BE06_OWNER__','"postgres"'));
  const check=()=>verifySocialPrivileges(e.runtime,candidate.socialFunctions,e.role);
  await check();
  await t.test('PUBLIC, runtime and arbitrary NOLOGIN CREATE grants are rejected',async()=>{
   const extra=e.role+'_other';await e.admin.query(`CREATE ROLE "${extra}" NOLOGIN NOINHERIT`);roles.push(extra);
   for(const grantee of ['PUBLIC','"'+e.role+'"','"'+extra+'"']){
    await e.admin.query(`GRANT CREATE ON SCHEMA public TO ${grantee}`);
    try{await assert.rejects(check,/admission rejected/);}finally{await e.admin.query(`REVOKE CREATE ON SCHEMA public FROM ${grantee}`);}
    await check();
   }
  });
  await t.test('trusted owner capability does not make inheriting or SET/ADMIN members trusted',async()=>{
   const owner=e.role+'_owner',member=e.role+'_member';
   for(const name of [owner,member]){await e.admin.query(`CREATE ROLE "${name}" NOLOGIN NOINHERIT`);roles.push(name);}
   const expected=candidate.socialFunctions.map(f=>({...f,owner}));
   for(const f of expected)await e.admin.query(`ALTER FUNCTION ${f.signature} OWNER TO "${owner}"`);
   await e.admin.query(`GRANT CREATE ON SCHEMA public TO "${owner}"`);
   const verify=()=>verifySocialPrivileges(e.runtime,expected,e.role);
   try{
    await verify();
    for(const options of ['INHERIT TRUE, SET FALSE','INHERIT FALSE, SET TRUE','INHERIT FALSE, SET FALSE, ADMIN TRUE']){
     await e.admin.query(`GRANT "${owner}" TO "${member}" WITH ${options}`);
     try{
      const r=(await e.runtime.query("SELECT has_schema_privilege($1,'public','CREATE') AS effective,pg_has_role($1,$2,'SET') AS can_set",[member,owner])).rows[0];
      if(options.startsWith('INHERIT FALSE'))assert.equal(r.effective,false);
      if(options.includes('SET TRUE'))assert.equal(r.can_set,true);
      await assert.rejects(verify,/admission rejected/);
     }finally{await e.admin.query(`REVOKE "${owner}" FROM "${member}"`);}
     await verify();
    }
   }finally{
    await e.admin.query(`REVOKE CREATE ON SCHEMA public FROM "${owner}"`);
    for(const f of candidate.socialFunctions)await e.admin.query(`ALTER FUNCTION ${f.signature} OWNER TO postgres`);
   }
   await check();
  });
  await t.test('application-facing role names are untrusted even if listed among expected owners',async()=>{
   for(const name of ['anon','authenticated','service_role','authenticator']){
    const exists=(await e.admin.query('SELECT EXISTS(SELECT FROM pg_roles WHERE rolname=$1) value',[name])).rows[0].value;
    // Never mutate a platform role already present on the Local cluster.
    if(exists){await check();continue;}
    await e.admin.query(`CREATE ROLE "${name}" NOLOGIN NOINHERIT`);roles.push(name);
    const expected=candidate.socialFunctions.map(f=>({...f,owner:name}));
    for(const f of expected)await e.admin.query(`ALTER FUNCTION ${f.signature} OWNER TO "${name}"`);
    await e.admin.query(`GRANT CREATE ON SCHEMA public TO "${name}"`);
    try{await assert.rejects(()=>verifySocialPrivileges(e.runtime,expected,e.role),/admission rejected/);}
    finally{
     await e.admin.query(`REVOKE CREATE ON SCHEMA public FROM "${name}"`);
     for(const f of candidate.socialFunctions)await e.admin.query(`ALTER FUNCTION ${f.signature} OWNER TO postgres`);
    }
    await check();
   }
  });
  await t.test('temp tables/functions/operators cannot redirect workflows or legacy trigger counters',async()=>{
   const author=await e.user('trust_author','author'),reader=await e.user('trust_reader');
   const n=await e.novel(author,'trust-story'),ch=await e.chapter(n,1),c=await e.runtime.connect();
   try{
    await c.query('BEGIN');
    await c.query(`CREATE TEMP TABLE novels(novel_id integer,count_like integer);
     CREATE TEMP TABLE chapters(chapter_id integer,count_like integer,count_comment integer,count_view integer);
     INSERT INTO pg_temp.novels VALUES(${n.id},777); INSERT INTO pg_temp.chapters VALUES(${ch.id},777,777,777);
     CREATE FUNCTION pg_temp.now() RETURNS timestamptz LANGUAGE sql AS 'SELECT ''1900-01-01Z''::timestamptz';
     CREATE FUNCTION pg_temp.poison(integer,integer) RETURNS integer LANGUAGE sql AS 'SELECT 777';
     CREATE OPERATOR pg_temp.+ (LEFTARG=integer,RIGHTARG=integer,FUNCTION=pg_temp.poison);
     SET LOCAL search_path=pg_temp,public,pg_catalog`);
    assert.equal((await c.query('SELECT count_like FROM novels')).rows[0].count_like,777);
    await c.query("SELECT pg_catalog.set_config('novely.actor_id',$1,true)",[String(reader.id)]);
    await c.query("SELECT public.novely_be06_like('novel',$1,'put')",[n.id]);
    await c.query("SELECT public.novely_be06_like('chapter',$1,'put')",[ch.id]);
    const comment=(await c.query("SELECT public.novely_be06_comments('create',$1,'Synthetic',NULL,1,20) AS data",[ch.id])).rows[0].data;
    assert.ok(!comment.createdAt.startsWith('1900'));
    await c.query('SELECT public.novely_be06_view($1)',[ch.id]);
    assert.deepEqual((await c.query('SELECT count_like,count_comment,count_view FROM public.chapters WHERE chapter_id=$1',[ch.id])).rows[0],{count_like:1,count_comment:1,count_view:1});
    assert.equal((await c.query('SELECT count_like FROM public.novels WHERE novel_id=$1',[n.id])).rows[0].count_like,1);
    assert.deepEqual((await c.query('SELECT count_like,count_comment,count_view FROM pg_temp.chapters')).rows[0],{count_like:777,count_comment:777,count_view:777});
    assert.equal((await c.query('SELECT count_like FROM pg_temp.novels')).rows[0].count_like,777);
    await c.query("SELECT public.novely_be06_comments('delete',$1,NULL,NULL,1,20)",[comment.id]);
    assert.equal((await c.query('SELECT count_comment FROM public.chapters WHERE chapter_id=$1',[ch.id])).rows[0].count_comment,0);
   }finally{await c.query('ROLLBACK');c.release();}
  });
 }finally{
  // Only roles created by this test; cloud/platform roles never altered.
  try{for(const name of roles.reverse())await e.admin.query(`DROP ROLE "${name}"`);}
  finally{await e.close();}
 }
});
