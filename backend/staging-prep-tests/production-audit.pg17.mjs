import {createHash, X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseEnv} from 'node:util';
import pg from 'pg';
import {parseDatabaseConfig} from '../src/config/database.js';
import {stagingPlan, verifySocialStaging} from '../src/database/verify-social-staging.js';
import {verifySocialPrivileges} from '../src/database/verify-social-privileges.js';

const ROOT=fileURLToPath(new URL('../../',import.meta.url));
const BACKUPS='C:\\Novely_Backups';
const CA_SHA256='700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7';
const PROD_REF='sctbtzvlzrhrhqveceln';
const PROD_HOST='aws-0-ap-southeast-2.pooler.supabase.com';
const STAGING_REF='bcttdqldlvqtmepxhxwz';
const STAGING_HOST='aws-1-ap-northeast-1.pooler.supabase.com';
const TRANSITION_TABLES=[
  'bookshelves','chapter_contents','chapter_likes','chapters','comments','follows',
  'forum_category','forum_comment','forum_post','forum_reaction','forum_report','genres',
  'interact_novel','interact_novel_day','novel_genres','novel_likes','novels','profiles',
  'reading_progress','reviews','users',
];
const CATALOG_SQL=readFileSync(join(ROOT,'backend','scripts','sql','catalog-snapshot.sql'),'utf8');
const LEGACY_SQL=readFileSync(join(ROOT,'database','checks','legacy-data-fingerprint.sql'),'utf8');
const EXPECTED_PROD_RUNTIME=join(BACKUPS,'novely-backend-runtime.env');
const PROD_ADMIN_SECRET=join(BACKUPS,'novely-production-audit.secret');
const STAGING_RUNTIME=join(BACKUPS,'novely-staging-runtime.env');
const STAGING_SOURCE=join(BACKUPS,'novely-staging-integration.env');
export const STAGING_ADMISSION_SESSION=Object.freeze({
  expectedRole:'novely_auth_staging',expectedRef:STAGING_REF,timeoutMs:15000,
});
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const isHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const isCount=value=>Number.isSafeInteger(value)&&value>=0;
const isCountText=value=>typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value);
// pg leaves int8 (OID 20) as decimal text and name[] (OID 1003) as array
// text. Validate those wire shapes without Number rounding or changing the
// raw metadata/social digests in a historical receipt. No global pg parsers.
export function canonicalAuditInt8(value){
  const text=isCount(value)?String(value):value;
  return isCountText(text)&&text.length<=19&&BigInt(text)<=9223372036854775807n?text:null;
}
export function canonicalAuditRoleNames(value){
  let roles=value;
  if(typeof value==='string'){
    if(!value.startsWith('{')||!value.endsWith('}'))return null;
    const body=value.slice(1,-1),token=/"(?:[^"\\]|\\.)*"|(?:[^{},"\\\s]|\\.)+/y;
    roles=[];
    for(let offset=0;offset<body.length;){
      token.lastIndex=offset;
      const match=token.exec(body);
      if(!match||match[0]==='NULL')return null;
      const item=match[0],quoted=item.startsWith('"');
      roles.push((quoted?item.slice(1,-1):item).replace(/\\(.)/gs,'$1'));
      offset=token.lastIndex;
      if(offset===body.length)break;
      if(body[offset]!==','||++offset===body.length)return null;
    }
  }
  return Array.isArray(roles)&&roles.every(role=>typeof role==='string'&&role.length>0
    &&!role.includes('\0')&&Buffer.byteLength(role,'utf8')<=63)
    &&new Set(roles).size===roles.length?[...roles]:null;
}
const fields=(value,keys)=>value!==null&&typeof value==='object'&&keys.every(key=>Object.hasOwn(value,key));
const sameNames=(actual,expected)=>Array.isArray(actual)&&actual.length===expected.length
  &&[...actual].sort().every((name,index)=>name===[...expected].sort()[index]);
export const REQUIRED_INTEGRITY_METRICS=Object.freeze([
  'missing_chapter_contents','chapter_content_mismatches','reading_status_null','reading_status_non_null',
  'cross_chapter_comment_parents','missing_statistics','published_chapter_counter_mismatches',
  'last_chapter_timestamp_mismatches','novel_like_counter_mismatches','user_following_counter_mismatches',
  'user_follower_counter_mismatches','chapter_like_counter_mismatches','chapter_comment_counter_mismatches',
  'novel_daily_view_counter_mismatches','novel_chapter_view_counter_mismatches',
]);

function envFile(path){
  return parseEnv(readFileSync(path,'utf8'));
}

function verifyCa(path){
  const ca=readFileSync(path);
  const certificate=new X509Certificate(ca);
  const sha256=createHash('sha256').update(ca).digest('hex');
  if(certificate.ca!==true||sha256!==CA_SHA256||Date.now()<Date.parse(certificate.validFrom)
    ||Date.now()>Date.parse(certificate.validTo)){
    throw new Error('Configured Supabase CA did not match the reviewed certificate.');
  }
  return {ca:ca.toString('utf8'),sha256,subject:certificate.subject,validTo:certificate.validTo};
}

function runtimeTarget(env,expected){
  const config=parseDatabaseConfig(env);
  const url=new URL(env.DATABASE_URL);
  const ca=verifyCa(env.DATABASE_CA_FILE);
  if(env.SUPABASE_PROJECT_REF!==expected.ref||env.SUPABASE_DB_HOST!==expected.host
    ||env.SUPABASE_DB_ROLE!==expected.role||url.hostname!==expected.host
    ||(url.port||'5432')!=='5432'||url.pathname!=='/postgres'
    ||decodeURIComponent(url.username)!==`${expected.role}.${expected.ref}`
    ||config.expectedIdentity?.projectRef!==expected.ref
    ||config.expectedIdentity?.role!==expected.role){
    throw new Error('Runtime target did not match the reviewed project, host, and role.');
  }
  return {config,url,ca};
}

function adminTarget(){
  let env;
  try{env=envFile(EXPECTED_PROD_RUNTIME);}
  catch{throw Object.assign(new Error(),{auditStage:'production_admin_preflight',auditReason:'runtime_config_unavailable'});}
  let target;
  try{target=runtimeTarget(env,{ref:PROD_REF,host:PROD_HOST,role:'novely_backend'});}
  catch{throw Object.assign(new Error(),{auditStage:'production_admin_preflight',auditReason:'runtime_target_or_ca_invalid'});}
  let password;
  try{password=readFileSync(PROD_ADMIN_SECRET,'utf8').trim();}
  catch{throw Object.assign(new Error(),{auditStage:'production_admin_preflight',auditReason:'secret_file_unreadable'});}
  const caPath=env.DATABASE_CA_FILE.replaceAll('/','\\').toLowerCase();
  if(caPath!=='d:\\prod-ca-2021.crt')
    throw Object.assign(new Error(),{auditStage:'production_admin_preflight',auditReason:'ca_path_mismatch'});
  if(!password)
    throw Object.assign(new Error(),{auditStage:'production_admin_preflight',auditReason:'secret_empty'});
  return {url:target.url,host:PROD_HOST,ca:target.ca,password};
}

function safeFailure(stage,error){
  return {
    status:'BLOCKED',
    stage,
    reason:error?.auditReason??null,
    sqlstate:/^[0-9A-Z]{5}$/.test(error?.code??'')?error.code:null,
  };
}

async function transaction(client,{stage,expectedRole,expectedRef,timeoutMs=60000},work){
  let connected=false;
  const startedAt=new Date().toISOString();
  try{
    await client.connect();
    connected=true;
    if(client.connection?.stream?.encrypted!==true||client.connection.stream.authorized!==true){
      throw Object.assign(new Error(),{auditStage:'tls'});
    }
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query(`SET LOCAL statement_timeout='${timeoutMs}ms'`);
    const identity=(await client.query(`SELECT current_database() AS database,current_user AS role,
      current_setting('server_version_num')::integer AS version,
      current_setting('supabase.project_ref',true) AS project_ref,
      current_setting('transaction_read_only')='on' AS read_only`)).rows[0];
    if(identity.database!=='postgres'||identity.role!==expectedRole
      ||Math.floor(identity.version/10000)!==17||identity.read_only!==true
      ||(identity.project_ref&&identity.project_ref!==expectedRef)){
      throw Object.assign(new Error(),{auditStage:'identity'});
    }
    const result=await work(client,identity);
    await client.query('ROLLBACK');
    // Guard evidence cannot be overwritten by a callback payload.
    return {...result,status:'PASS',identity,tls:{encrypted:true,authorized:true},transaction:'READ ONLY',
      auditWindow:{startedAt,completedAt:new Date().toISOString()},statementTimeoutMs:timeoutMs};
  }catch(error){
    if(connected){
      try{await client.query('ROLLBACK');}catch{}
    }
    return safeFailure(error?.auditStage??stage,error);
  }finally{
    await client.end().catch(()=>{});
  }
}

async function optionalQuery(client,sql,values=[]){
  await client.query('SAVEPOINT pc021_optional');
  try{
    const result=await client.query(sql,values);
    await client.query('RELEASE SAVEPOINT pc021_optional');
    return {status:'PASS',rows:result.rows};
  }catch(error){
    await client.query('ROLLBACK TO SAVEPOINT pc021_optional');
    await client.query('RELEASE SAVEPOINT pc021_optional');
    return {status:'BLOCKED',sqlstate:/^[0-9A-Z]{5}$/.test(error?.code??'')?error.code:null};
  }
}

async function rowFingerprints(client,tables){
  const result={};
  for(const table of tables){
    if(!/^[a-z_][a-z0-9_]*$/.test(table))continue;
    const {rows:[row]}=await client.query(`WITH row_hashes AS (
      SELECT encode(sha256(convert_to(row_to_json(t)::text,'UTF8')),'hex') AS value
      FROM public."${table}" t
    )
    SELECT count(*)::text AS rows,
      encode(sha256(convert_to(COALESCE(string_agg(value,'' ORDER BY value),''),'UTF8')),'hex') AS fingerprint
    FROM row_hashes`);
    result[table]=row;
  }
  return result;
}

async function dataIntegrity(client){
  const integrity=(await client.query(`SELECT
    (SELECT count(*)::integer FROM public.chapters c LEFT JOIN public.chapter_contents cc USING(chapter_id)
      WHERE cc.chapter_id IS NULL) AS missing_chapter_contents,
    (SELECT count(*)::integer FROM public.chapters c JOIN public.chapter_contents cc USING(chapter_id)
      WHERE convert_to(c.content,'UTF8') IS DISTINCT FROM convert_to(cc.content,'UTF8')) AS chapter_content_mismatches,
    (SELECT count(*)::integer FROM public.bookshelves WHERE reading_status IS NULL) AS reading_status_null,
    (SELECT count(*)::integer FROM public.bookshelves WHERE reading_status IS NOT NULL) AS reading_status_non_null,
    (SELECT count(*)::integer FROM public.comments c JOIN public.comments p ON p.comment_id=c.parent_id
      WHERE c.chapter_id<>p.chapter_id) AS cross_chapter_comment_parents,
    (SELECT count(*)::integer FROM public.novels n LEFT JOIN public.interact_novel i USING(novel_id)
      WHERE i.novel_id IS NULL) AS missing_statistics,
    (SELECT count(*)::integer FROM public.novels n WHERE n.count_chapter IS DISTINCT FROM
      (SELECT count(*)::integer FROM public.chapters c WHERE c.novel_id=n.novel_id AND c.status='published'))
      AS published_chapter_counter_mismatches,
    (SELECT count(*)::integer FROM public.novels n WHERE n.last_chapter_at IS DISTINCT FROM
      (SELECT max(c.published_at) FROM public.chapters c WHERE c.novel_id=n.novel_id AND c.status='published'))
      AS last_chapter_timestamp_mismatches,
    (SELECT count(*)::integer FROM public.novels n WHERE n.count_like IS DISTINCT FROM
      (SELECT count(*)::integer FROM public.novel_likes l WHERE l.novel_id=n.novel_id))
      AS novel_like_counter_mismatches,
    (SELECT count(*)::integer FROM public.users u WHERE u.count_following IS DISTINCT FROM
      (SELECT count(*)::integer FROM public.follows f WHERE f.follower_id=u.user_id))
      AS user_following_counter_mismatches,
    (SELECT count(*)::integer FROM public.users u WHERE u.count_follower IS DISTINCT FROM
      (SELECT count(*)::integer FROM public.follows f WHERE f.follow_id=u.user_id))
      AS user_follower_counter_mismatches,
    (SELECT count(*)::integer FROM public.chapters c WHERE c.count_like IS DISTINCT FROM
      (SELECT count(*)::integer FROM public.chapter_likes l WHERE l.chapter_id=c.chapter_id))
      AS chapter_like_counter_mismatches,
    (SELECT count(*)::integer FROM public.chapters c WHERE c.count_comment IS DISTINCT FROM
      (SELECT count(*)::integer FROM public.comments x WHERE x.chapter_id=c.chapter_id AND x.deleted_at IS NULL))
      AS chapter_comment_counter_mismatches,
    (SELECT count(*)::integer FROM (
      SELECT i.novel_id,i.view,COALESCE(sum(d.count_view),0) AS daily_views
      FROM public.interact_novel i LEFT JOIN public.interact_novel_day d USING(novel_id)
      GROUP BY i.novel_id,i.view
    ) v WHERE v.view IS DISTINCT FROM v.daily_views) AS novel_daily_view_counter_mismatches,
    (SELECT count(*)::integer FROM (
      SELECT i.novel_id,i.view,COALESCE(sum(c.count_view),0) AS chapter_views
      FROM public.interact_novel i LEFT JOIN public.chapters c USING(novel_id)
      GROUP BY i.novel_id,i.view
    ) v WHERE v.view IS DISTINCT FROM v.chapter_views) AS novel_chapter_view_counter_mismatches`)).rows[0];
  const missingStatistics=(await client.query(`SELECT published,status,count(*)::integer AS count,
    count(*) FILTER(WHERE created_at>=TIMESTAMPTZ '2026-11-27 00:00:00+00')::integer AS created_since_be024
    FROM public.novels n LEFT JOIN public.interact_novel i USING(novel_id)
    WHERE i.novel_id IS NULL GROUP BY published,status ORDER BY published,status`)).rows;
  const novelViewRollup=(await client.query(`SELECT count(*)::integer AS statistics_rows,
    count(*) FILTER(WHERE lifetime_views=daily_views)::integer AS equal,
    count(*) FILTER(WHERE lifetime_views>daily_views)::integer AS lifetime_greater,
    count(*) FILTER(WHERE lifetime_views<daily_views)::integer AS daily_greater,
    (SELECT min(day)::text FROM public.interact_novel_day) AS first_daily_date,
    (SELECT max(day)::text FROM public.interact_novel_day) AS last_daily_date
    FROM (SELECT i.novel_id,i.view AS lifetime_views,COALESCE(sum(d.count_view),0) AS daily_views
      FROM public.interact_novel i LEFT JOIN public.interact_novel_day d USING(novel_id)
      GROUP BY i.novel_id,i.view) v`)).rows[0];
  return {integrity,missingStatistics,novelViewRollup};
}

async function legacyIdAudit(client){
  const primaryKeyColumns=(await client.query(`SELECT c.relname AS table_name,a.attname AS column_name,
    format_type(a.atttypid,a.atttypmod) AS data_type
    FROM pg_constraint p JOIN pg_class c ON c.oid=p.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL unnest(p.conkey) AS key(attnum)
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=key.attnum
    WHERE p.contype='p' AND n.nspname='public' AND a.atttypid IN
      ('smallint'::regtype,'integer'::regtype,'bigint'::regtype)
    ORDER BY c.relname,a.attnum`)).rows;
  const ids=[];
  for(const key of primaryKeyColumns){
    if(!/^[a-z_][a-z0-9_]*$/.test(key.table_name)||!/^[a-z_][a-z0-9_]*$/.test(key.column_name))continue;
    const {rows:[result]}=await client.query(`SELECT count(*)::text AS rows,
      count(*) FILTER(WHERE "${key.column_name}"<=0)::text AS non_positive_ids,
      min("${key.column_name}")::text AS min_id,max("${key.column_name}")::text AS max_id
      FROM public."${key.table_name}"`);
    ids.push({...key,...result});
  }
  const sequences=(await client.query(`SELECT s.schemaname,s.sequencename,
    format('%I.%I',s.schemaname,s.sequencename) AS quoted_sequence,s.last_value::text,s.start_value::text,
    s.increment_by::text,s.min_value::text,s.max_value::text,s.cycle,
    t.relname AS table_name,a.attname AS column_name
    FROM pg_sequences s LEFT JOIN pg_class seq ON seq.relname=s.sequencename
      AND seq.relnamespace=to_regnamespace(s.schemaname)
    LEFT JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=seq.oid
      AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i')
    LEFT JOIN pg_class t ON t.oid=d.refobjid
    LEFT JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=d.refobjsubid
    WHERE s.schemaname='public' ORDER BY s.sequencename`)).rows;
  for(const sequence of sequences){
    if(!sequence.table_name||!sequence.column_name){
      delete sequence.quoted_sequence;
      continue;
    }
    const safeIdentifier=/^[a-z_][a-z0-9_]*$/;
    if(!safeIdentifier.test(sequence.schemaname)||!safeIdentifier.test(sequence.sequencename)
      ||!safeIdentifier.test(sequence.table_name)||!safeIdentifier.test(sequence.column_name)){
      sequence.stateAudit='SKIPPED_UNEXPECTED_IDENTIFIER';
      delete sequence.quoted_sequence;
      continue;
    }
    const sequenceSql=`SELECT last_value::text,is_called FROM ${sequence.quoted_sequence}`;
    const sequenceState=(await client.query(sequenceSql)).rows[0];
    const {rows:[maximum]}=await client.query(`SELECT max("${sequence.column_name}")::text AS max_id
      FROM public."${sequence.table_name}"`);
    sequence.last_value=sequenceState.last_value;
    sequence.is_called=sequenceState.is_called;
    sequence.max_id=maximum.max_id;
    sequence.behind_max=maximum.max_id===null?false:sequenceState.is_called
      ?BigInt(sequenceState.last_value)<BigInt(maximum.max_id)
      :BigInt(sequenceState.last_value)<=BigInt(maximum.max_id);
    delete sequence.quoted_sequence;
  }
  return {integerPrimaryKeys:ids,sequences};
}

async function storageMetadata(client){
  const exists=(await client.query(`SELECT to_regclass('storage.buckets') IS NOT NULL AS buckets,
    to_regclass('storage.objects') IS NOT NULL AS objects`)).rows[0];
  if(!exists.buckets||!exists.objects)return {status:'TABLES_ABSENT'};
  const result=await optionalQuery(client,`SELECT b.name,b.public,b.file_size_limit,b.allowed_mime_types,
    (SELECT count(*)::integer FROM storage.objects o WHERE o.bucket_id=b.id) AS object_count
    FROM storage.buckets b WHERE b.name IN ('avatars','covers') ORDER BY b.name`);
  if(result.status!=='PASS')return result;
  const policies=(await client.query(`SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
    FROM pg_policies WHERE schemaname='storage' AND tablename IN ('buckets','objects')
    ORDER BY tablename,policyname`)).rows;
  const rls=(await client.query(`SELECT c.relname,pg_get_userbyid(c.relowner) AS owner,
    c.relrowsecurity,c.relforcerowsecurity FROM pg_class c
    WHERE c.oid IN (to_regclass('storage.buckets'),to_regclass('storage.objects'))
    ORDER BY c.relname`)).rows;
  const effectiveRights=(await client.query(`SELECT r.rolname,
    has_table_privilege(r.oid,'storage.buckets','SELECT') AS buckets_select,
    has_table_privilege(r.oid,'storage.buckets','INSERT') AS buckets_insert,
    has_table_privilege(r.oid,'storage.objects','SELECT') AS objects_select,
    has_table_privilege(r.oid,'storage.objects','INSERT') AS objects_insert,
    has_table_privilege(r.oid,'storage.objects','UPDATE') AS objects_update,
    has_table_privilege(r.oid,'storage.objects','DELETE') AS objects_delete
    FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role','postgres','supabase_admin')
    ORDER BY r.rolname`)).rows;
  return {status:'PASS',buckets:result.rows,policies,rls,effectiveRights};
}

async function catalogSummary(client,roleName){
  const catalogResult=await client.query(CATALOG_SQL);
  const catalog=catalogResult.rows[0].catalog;
  const schemaFingerprints={};
  for(const key of ['tables','columns','constraints','indexes','triggers','functions','policies']){
    schemaFingerprints[key]=createHash('sha256').update(JSON.stringify(catalog[key])).digest('hex');
  }
  const counts=(await client.query(`SELECT
    (SELECT count(*)::integer FROM pg_tables WHERE schemaname='public') AS tables,
    (SELECT count(*)::integer FROM pg_indexes WHERE schemaname='public') AS indexes,
    (SELECT count(*)::integer FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal) AS triggers,
    (SELECT count(*)::integer FROM pg_proc WHERE pronamespace='public'::regnamespace) AS public_functions,
    (SELECT count(*)::integer FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
      WHERE c.relnamespace='public'::regnamespace) AS policies,
    (SELECT count(*)::integer FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='S') AS sequences,
    (SELECT count(*)::integer FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
      WHERE c.relnamespace='public'::regnamespace AND (NOT i.indisvalid OR NOT i.indisready)) AS invalid_indexes,
    (SELECT count(*)::integer FROM pg_constraint WHERE connamespace='public'::regnamespace
      AND NOT convalidated) AS unvalidated_constraints,
    (SELECT count(*)::integer FROM pg_event_trigger) AS event_triggers`)).rows[0];
  const relations=(await client.query(`SELECT c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,
    pg_get_userbyid(c.relowner) AS owner,
    has_table_privilege($1,c.oid,'SELECT') AS can_select,
    has_table_privilege($1,c.oid,'INSERT') AS can_insert,
    has_table_privilege($1,c.oid,'UPDATE') AS can_update,
    has_table_privilege($1,c.oid,'DELETE') AS can_delete,
    has_table_privilege($1,c.oid,'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS extra_privileges,
    CASE WHEN c.relkind='S' THEN has_sequence_privilege($1,c.oid,'USAGE,SELECT,UPDATE') ELSE false END AS sequence_rights
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S') ORDER BY c.relname`,[roleName])).rows;
  const columnRights=(await client.query(`SELECT c.relname AS table_name,a.attname AS column_name,
    has_column_privilege($1,c.oid,a.attnum,'SELECT') AS can_select,
    has_column_privilege($1,c.oid,a.attnum,'INSERT') AS can_insert,
    has_column_privilege($1,c.oid,a.attnum,'UPDATE') AS can_update,
    has_column_privilege($1,c.oid,a.attnum,'REFERENCES') AS can_reference
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
    AND (has_column_privilege($1,c.oid,a.attnum,'SELECT') OR has_column_privilege($1,c.oid,a.attnum,'INSERT')
      OR has_column_privilege($1,c.oid,a.attnum,'UPDATE') OR has_column_privilege($1,c.oid,a.attnum,'REFERENCES'))
    ORDER BY c.relname,a.attnum`,[roleName])).rows;
  const policies=(await client.query(`SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
    FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname`)).rows;
  const functions=(await client.query(`SELECT p.oid::regprocedure::text AS signature,pg_get_userbyid(p.proowner) AS owner,
    p.prosecdef AS security_definer,p.provolatile AS volatility,l.lanname AS language,p.proconfig AS settings,
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS definition_sha256,
    has_function_privilege($1,p.oid,'EXECUTE') AS runtime_execute,
    ARRAY(SELECT r.rolname::text FROM pg_roles r WHERE has_function_privilege(r.oid,p.oid,'EXECUTE')
      ORDER BY r.rolname) AS effective_execute_roles,
    COALESCE((SELECT json_agg(json_build_object('role',CASE WHEN a.grantee=0 THEN 'PUBLIC'
      ELSE pg_get_userbyid(a.grantee) END,'privilege',a.privilege_type,'grantable',a.is_grantable)
      ORDER BY a.grantee,a.privilege_type) FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a),'[]'::json) AS acl
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
    WHERE n.nspname='public' ORDER BY p.proname,p.oid::regprocedure::text`,[roleName])).rows;
  const memberships=(await client.query(`SELECT member.rolname AS member,role.rolname AS granted_role,
    m.admin_option,m.inherit_option,m.set_option FROM pg_auth_members m
    JOIN pg_roles member ON member.oid=m.member JOIN pg_roles role ON role.oid=m.roleid
    ORDER BY member.rolname,role.rolname`)).rows;
  const databaseAcls=(await client.query(`SELECT d.datname,pg_get_userbyid(d.datdba) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type,a.is_grantable FROM pg_database d
    CROSS JOIN LATERAL aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
    WHERE d.datname=current_database() ORDER BY grantee,privilege_type`)).rows;
  const relationAcls=(await client.query(`SELECT n.nspname AS schema_name,c.relname AS object_name,c.relkind,
    pg_get_userbyid(c.relowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type,a.is_grantable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault(
      CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')
    ORDER BY n.nspname,c.relname,grantee,privilege_type`)).rows;
  const columnAcls=(await client.query(`SELECT c.relname AS table_name,a.attname AS column_name,
    CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END AS grantee,
    x.privilege_type,x.is_grantable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_attribute a ON a.attrelid=c.oid CROSS JOIN LATERAL aclexplode(a.attacl) x
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
      AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
    ORDER BY c.relname,a.attnum,grantee,privilege_type`)).rows;
  const defaults=(await client.query(`SELECT pg_get_userbyid(d.defaclrole) AS creator,
    CASE WHEN d.defaclnamespace=0 THEN '(global)' ELSE n.nspname END AS schema,
    d.defaclobjtype AS object_type,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,
    a.privilege_type,a.is_grantable
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclnamespace=0 OR n.nspname='public'
    ORDER BY creator,schema,object_type,grantee,privilege_type`)).rows;
  const schemas=(await client.query(`SELECT n.nspname,pg_get_userbyid(n.nspowner) AS owner,
    has_schema_privilege($1,n.oid,'USAGE') AS runtime_usage,
    has_schema_privilege($1,n.oid,'CREATE') AS runtime_create,
    EXISTS(SELECT 1 FROM aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) x
      WHERE x.grantee=0 AND x.privilege_type='CREATE') AS public_create
    FROM pg_namespace n WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    ORDER BY n.nspname`,[roleName])).rows;
  const roleTrust=(await client.query(`SELECT r.rolname,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolreplication,
    r.rolbypassrls,r.rolinherit,has_schema_privilege(r.oid,'public','CREATE') AS public_create
    FROM pg_roles r WHERE has_schema_privilege(r.oid,'public','CREATE')
      OR r.rolname IN ('anon','authenticated','service_role','authenticator','postgres',
        'supabase_admin','pg_database_owner',$1) ORDER BY r.rolname`,[roleName])).rows;
  const constraintTypes=(await client.query(`SELECT contype,count(*)::integer AS count,
    count(*) FILTER(WHERE NOT convalidated)::integer AS unvalidated
    FROM pg_constraint WHERE connamespace='public'::regnamespace GROUP BY contype ORDER BY contype`)).rows;
  const eventTriggers=(await client.query(`SELECT e.evtname AS name,e.evtevent AS event,e.evtenabled AS enabled,
    e.evttags AS tags,p.proname AS function_name,pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS security_definer
    FROM pg_event_trigger e JOIN pg_proc p ON p.oid=e.evtfoid ORDER BY e.evtname`)).rows;
  // Same schema-trust predicate as verifySocialPrivileges, collected independently
  // for an observational Production audit (which has no Social workflows yet).
  // Existing owners are recorded, not approved as future Production definer owners.
  const schemaTrust=(await client.query(`WITH untrusted AS (
    SELECT r.oid FROM pg_roles r WHERE
      r.rolname=ANY(ARRAY[$1::text,'anon','authenticated','service_role','authenticator'])
      OR (NOT r.rolsuper AND NOT (r.rolname=ANY($2::text[])))
    ) SELECT
      EXISTS(SELECT FROM pg_namespace n,LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
        WHERE n.nspname='public' AND a.grantee=0 AND a.privilege_type='CREATE') AS public_create,
      EXISTS(SELECT FROM untrusted u CROSS JOIN pg_roles target
        WHERE has_schema_privilege(target.oid,'public','CREATE')
          AND (u.oid=target.oid OR pg_has_role(u.oid,target.oid,'USAGE')
            OR pg_has_role(u.oid,target.oid,'SET') OR pg_has_role(u.oid,target.oid,'MEMBER WITH ADMIN OPTION'))) AS unsafe_path,
      EXISTS(SELECT FROM pg_roles WHERE rolname=$1) AS runtime_exists`,
  [roleName,[...new Set([...functions.map(fn=>fn.owner),'supabase_admin','pg_database_owner'])]])).rows[0];
  const metadata={counts,schemaFingerprints,relations,columnRights,policies,functions,allRoleMemberships:memberships,
    databaseAcls,relationAcls,columnAcls,defaultPrivileges:defaults,schemas,rolesWithPublicCreate:roleTrust,
    constraintTypes,eventTriggers,schemaTrust};
  return {...metadata,metadataFingerprint:digest(metadata)};
}

async function productionRuntimeAudit(){
  const env=envFile(EXPECTED_PROD_RUNTIME);
  const {config,ca}=runtimeTarget(env,{ref:PROD_REF,host:PROD_HOST,role:'novely_backend'});
  const client=new pg.Client({...config.pool,application_name:'novely-pc02-1-readonly-audit'});
  return transaction(client,{stage:'production_runtime',expectedRole:'novely_backend',expectedRef:PROD_REF},async(c,identity)=>{
    const session=(await c.query(`SELECT current_setting('search_path') AS search_path,
      current_setting('timezone') AS timezone,current_setting('statement_timeout') AS statement_timeout,
      current_setting('default_transaction_read_only')='on' AS default_read_only,
      has_database_privilege(current_user,current_database(),'CONNECT') AS database_connect,
      has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
      has_database_privilege(current_user,current_database(),'TEMP') AS database_temp,
      has_schema_privilege(current_user,'public','USAGE') AS public_usage,
      has_schema_privilege(current_user,'public','CREATE') AS public_create,
      r.rolcanlogin,r.rolinherit,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolbypassrls,r.rolconnlimit
      FROM pg_roles r WHERE r.rolname=current_user`)).rows[0];
    const roleSettings=(await c.query(`SELECT setconfig FROM pg_db_role_setting
      WHERE setrole=(SELECT oid FROM pg_roles WHERE rolname=current_user)
        AND setdatabase=(SELECT oid FROM pg_database WHERE datname=current_database())`)).rows;
    const summary=await catalogSummary(c,'novely_backend');
    const readable=summary.relations.filter(r=>r.can_select&&['r','p'].includes(r.relkind));
    const readableCounts=[];
    for(const relation of readable){
      if(!/^[a-z_][a-z0-9_]*$/.test(relation.relname))continue;
      const {rows:[count]}=await c.query(`SELECT count(*)::text AS rows FROM public."${relation.relname}"`);
      readableCounts.push({table:relation.relname,rows:count.rows});
    }
    const {rows:[genreDescription]}=await c.query(`SELECT data_type,is_nullable,column_default
      FROM information_schema.columns WHERE table_schema='public' AND table_name='genres' AND column_name='description'`);
    const storageRights=(await c.query(`SELECT c.relname,
      has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
      has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
      has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,
      has_table_privilege(current_user,c.oid,'DELETE') AS can_delete
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='storage' AND c.relname IN ('buckets','objects') ORDER BY c.relname`)).rows;
    return {target:{projectRef:PROD_REF,host:PROD_HOST,port:5432,database:'postgres',role:'novely_backend',caSha256:ca.sha256},
      session,roleSettings,identity,metadata:summary,readableCounts,genreDescription:genreDescription??null,
      storageCatalogRights:storageRights};
  });
}

async function productionAdminAudit(){
  if(!existsSync(PROD_ADMIN_SECRET))return {status:'MISSING_CREDENTIAL'};
  const target=adminTarget();
  const client=new pg.Client({host:target.host,port:5432,database:'postgres',
    user:`postgres.${PROD_REF}`,password:target.password,
    ssl:{ca:target.ca.ca,rejectUnauthorized:true,servername:target.host},
    connectionTimeoutMillis:10000,statement_timeout:60000,
    application_name:'novely-pc02-1-readonly-admin-audit',
    options:'-c timezone=UTC -c statement_timeout=60000'});
  return transaction(client,{stage:'production_admin',expectedRole:'postgres',expectedRef:PROD_REF},async(c,identity)=>{
    const catalog=await catalogSummary(c,'novely_backend');
    const tableNames=(await c.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`))
      .rows.map(r=>r.tablename);
    const fingerprints=await rowFingerprints(c,tableNames);
    const legacy=(await c.query(LEGACY_SQL)).rows;
    const data=await dataIntegrity(c);
    const legacyIds=await legacyIdAudit(c);
    const storage=await storageMetadata(c);
    const column=(await c.query(`SELECT data_type,is_nullable,column_default
      FROM information_schema.columns WHERE table_schema='public' AND table_name='genres' AND column_name='description'`)).rows[0]??null;
    return {target:{projectRef:PROD_REF,host:PROD_HOST,port:5432,database:'postgres',role:'postgres',caSha256:target.ca.sha256},
      tableSet:{names:tableNames,count:tableNames.length,matchesExpected:JSON.stringify(tableNames)===JSON.stringify(TRANSITION_TABLES)},
      metadata:catalog,rowCountsAndFingerprints:fingerprints,legacy16:legacy,dataIntegrity:data,legacyIdAudit:legacyIds,
      genreDescription:column,storage,socialAudit:socialAuditEvidence(catalog,'OBSERVED_NOT_CANDIDATE')};
  });
}

async function stagingCandidateAudit(){
  const runtime=envFile(STAGING_RUNTIME);
  const source=envFile(STAGING_SOURCE);
  const {config,url,ca}=runtimeTarget(runtime,{ref:STAGING_REF,host:STAGING_HOST,role:'novely_auth_staging'});
  if(source.NEXT_PUBLIC_SUPABASE_URL!==`https://${STAGING_REF}.supabase.co`
    ||!source.NOVELY_STAGING_DB_PASSWORD){
    throw new Error('Staging audit credential or project pin was unavailable.');
  }
  const client=new pg.Client({host:url.hostname,port:5432,database:'postgres',
    user:`postgres.${STAGING_REF}`,password:source.NOVELY_STAGING_DB_PASSWORD,
    ssl:{ca:ca.ca,rejectUnauthorized:true,servername:STAGING_HOST},
    connectionTimeoutMillis:10000,statement_timeout:60000,
    application_name:'novely-pc02-1-readonly-staging-audit',
    options:'-c timezone=UTC -c statement_timeout=60000'});
  return transaction(client,{stage:'staging_candidate',expectedRole:'postgres',expectedRef:STAGING_REF},async(c,identity)=>{
    let socialFunctions='PASS';
    try{await verifySocialPrivileges(c,stagingPlan.socialFunctions,stagingPlan.target.role);}
    catch(error){socialFunctions=error.message==='Social workflow admission rejected'?'REJECTED':'BLOCKED';}
    const catalogResult=await c.query(CATALOG_SQL);
    const catalog=catalogResult.rows[0].catalog;
    const schemaHashes={};
    for(const [key,expected] of Object.entries(stagingPlan.schemaHashes)){
      const actual=digest(catalog[key]);
      schemaHashes[key]={actual,matchesCandidate:actual===expected};
    }
    const counts=(await c.query(`SELECT
      (SELECT count(*)::integer FROM pg_tables WHERE schemaname='public') AS tables,
      (SELECT count(*)::integer FROM pg_indexes WHERE schemaname='public') AS indexes,
      (SELECT count(*)::integer FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
        WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal) AS triggers,
      (SELECT count(*)::integer FROM pg_proc WHERE pronamespace='public'::regnamespace) AS public_functions,
      (SELECT count(*)::integer FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
        WHERE c.relnamespace='public'::regnamespace) AS policies,
      (SELECT count(*)::integer FROM information_schema.column_privileges
        WHERE table_schema='public' AND grantee=$1) AS runtime_column_grants,
      (SELECT count(*)::integer FROM information_schema.table_privileges
        WHERE table_schema='public' AND grantee=$1 AND privilege_type='DELETE') AS runtime_delete_grants,
      (SELECT count(*)::integer FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='S') AS sequences,
      (SELECT count(*)::integer FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
        WHERE c.relnamespace='public'::regnamespace AND (NOT i.indisvalid OR NOT i.indisready)) AS invalid_indexes,
      (SELECT count(*)::integer FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated)
        AS unvalidated_constraints`,[stagingPlan.target.role])).rows[0];
    const tables=(await c.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`))
      .rows.map(r=>r.tablename);
    const fingerprints=await rowFingerprints(c,tables);
    const legacy=(await c.query(LEGACY_SQL)).rows;
    const data=await dataIntegrity(c);
    const storage=await storageMetadata(c);
    const metadata=await catalogSummary(c,stagingPlan.target.role);
    const genreDescription=(await c.query(`SELECT data_type,is_nullable,column_default
      FROM information_schema.columns WHERE table_schema='public' AND table_name='genres' AND column_name='description'`))
      .rows[0]??null;
    const connectionBudget=(await c.query(`SELECT r.rolconnlimit AS connection_limit,
      count(a.pid)::integer AS current_connections
      FROM pg_roles r LEFT JOIN pg_stat_activity a ON a.usename=r.rolname
        AND a.datname=current_database() AND a.backend_type='client backend'
      WHERE r.rolname=$1 GROUP BY r.rolconnlimit`,[stagingPlan.target.role])).rows[0]??null;
    let runtimeAdmission={status:'SKIPPED_NO_CONNECTION_BUDGET'};
    if(connectionBudget&&connectionBudget.connection_limit>0
      &&connectionBudget.current_connections<connectionBudget.connection_limit){
      const runtimeClient=new pg.Client({...config.pool,application_name:'novely-pc02-1-readonly-admission'});
      runtimeAdmission=await transaction(runtimeClient,{stage:'staging_runtime_admission',
        ...STAGING_ADMISSION_SESSION},async(runtime)=>{
          await verifySocialStaging(runtime,config);
          return {verifier:'verifySocialStaging',target:{projectRef:STAGING_REF,host:STAGING_HOST,
            database:'postgres',role:stagingPlan.target.role,port:5432,caSha256:ca.sha256}};
        });
    }
    return {target:{projectRef:STAGING_REF,host:STAGING_HOST,port:5432,database:'postgres',role:'postgres',caSha256:ca.sha256},
      candidate:{socialFunctionAndTrustAudit:socialFunctions,socialAudit:socialAuditEvidence(metadata,socialFunctions),
        metadata,schemaHashes,counts,tableSetCount:tables.length,tableNames:tables,
        rowCountsAndFingerprints:fingerprints,legacy16:legacy,dataIntegrity:data,genreDescription,storage,
        connectionBudget,runtimeAdmission}};
  });
}

// COMPLETE means required evidence was collected.
// It does not approve Production cutover or data repair.

function hasAllTableFingerprints(fingerprints){
  return Object.keys(fingerprints??{}).length===TRANSITION_TABLES.length
    &&TRANSITION_TABLES.every(table=>{
      const entry=fingerprints?.[table];
      return isCountText(entry?.rows)&&isHash(entry?.fingerprint);
    });
}

function hasRequiredStorageEvidence(storage){
  return storage?.status==='PASS'
    &&Array.isArray(storage.buckets)
    &&sameNames(storage.buckets.map(bucket=>bucket.name),['avatars','covers'])
    &&storage.buckets.every(bucket=>typeof bucket.public==='boolean'&&isCount(bucket.object_count)
      &&fields(bucket,['file_size_limit','allowed_mime_types'])
      &&(bucket.file_size_limit===null||canonicalAuditInt8(bucket.file_size_limit)!==null)
      &&(bucket.allowed_mime_types===null||Array.isArray(bucket.allowed_mime_types)
        &&bucket.allowed_mime_types.every(mime=>typeof mime==='string')))
    &&Array.isArray(storage.rls)
    &&sameNames(storage.rls.map(table=>table.relname),['buckets','objects'])
    &&storage.rls.every(table=>typeof table.owner==='string'&&table.owner.length>0
      &&typeof table.relrowsecurity==='boolean'&&typeof table.relforcerowsecurity==='boolean')
    &&Array.isArray(storage.policies)
    &&storage.policies.every(policy=>fields(policy,['schemaname','tablename','policyname','permissive','roles','cmd','qual','with_check']))
    &&Array.isArray(storage.effectiveRights)
    &&sameNames(storage.effectiveRights.map(role=>role.rolname),['anon','authenticated','service_role','postgres','supabase_admin'])
    &&storage.effectiveRights.every(role=>['buckets_select','buckets_insert','objects_select','objects_insert','objects_update','objects_delete']
      .every(key=>typeof role[key]==='boolean'));
}

function sessionComplete(result,{ref,host,role}){
  const identity=result?.identity;
  const target=result?.target;
  const window=result?.auditWindow;
  return result?.status==='PASS'&&target?.projectRef===ref&&target.host===host
    &&target.port===5432&&target.database==='postgres'&&target.role===role&&target.caSha256===CA_SHA256
    &&identity?.database==='postgres'&&identity.role===role&&Number.isInteger(identity.version)
    &&Math.floor(identity.version/10000)===17&&fields(identity,['project_ref'])
    &&[null,'',ref].includes(identity.project_ref)&&identity.read_only===true
    &&result.tls?.encrypted===true&&result.tls.authorized===true&&result.transaction==='READ ONLY'
    &&Number.isFinite(Date.parse(window?.startedAt))&&Number.isFinite(Date.parse(window?.completedAt))
    &&Date.parse(window.completedAt)>=Date.parse(window.startedAt)&&isCount(result.statementTimeoutMs)&&result.statementTimeoutMs>0;
}

const METADATA_ARRAYS=['relations','columnRights','policies','functions','allRoleMemberships',
  'databaseAcls','relationAcls','columnAcls','defaultPrivileges','schemas','rolesWithPublicCreate','constraintTypes','eventTriggers'];
const METADATA_ROW_FIELDS={
  columnRights:['table_name','column_name','can_select','can_insert','can_update','can_reference'],
  policies:['schemaname','tablename','policyname','permissive','roles','cmd','qual','with_check'],
  allRoleMemberships:['member','granted_role','admin_option','inherit_option','set_option'],
  databaseAcls:['datname','owner','grantee','privilege_type','is_grantable'],
  relationAcls:['schema_name','object_name','relkind','owner','grantee','privilege_type','is_grantable'],
  columnAcls:['table_name','column_name','grantee','privilege_type','is_grantable'],
  defaultPrivileges:['creator','schema','object_type','grantee','privilege_type','is_grantable'],
  schemas:['nspname','owner','runtime_usage','runtime_create','public_create'],
  rolesWithPublicCreate:['rolname','rolsuper','rolcreatedb','rolcreaterole','rolreplication','rolbypassrls','rolinherit','public_create'],
  constraintTypes:['contype','count','unvalidated'],
  eventTriggers:['name','event','enabled','tags','function_name','owner','security_definer'],
};
function metadataComplete(metadata){
  if(!metadata||!METADATA_ARRAYS.every(key=>Array.isArray(metadata[key])))return false;
  const {metadataFingerprint,...snapshot}=metadata;
  return isHash(metadataFingerprint)&&digest(snapshot)===metadataFingerprint
    &&Object.entries(METADATA_ROW_FIELDS).every(([key,keys])=>metadata[key].every(row=>fields(row,keys)))
    &&['tables','indexes','triggers','public_functions','policies','sequences','invalid_indexes','unvalidated_constraints','event_triggers']
      .every(key=>isCount(metadata.counts?.[key]))
    &&metadata.counts.tables===21
    &&['tables','columns','constraints','indexes','triggers','functions','policies'].every(key=>isHash(metadata.schemaFingerprints?.[key]))
    &&sameNames(metadata.relations.filter(row=>['r','p'].includes(row.relkind)).map(row=>row.relname),TRANSITION_TABLES)
    &&metadata.relations.every(row=>fields(row,['owner','relrowsecurity','relforcerowsecurity','can_select',
      'can_insert','can_update','can_delete','extra_privileges','sequence_rights']))
    &&metadata.functions.length===metadata.counts.public_functions
    &&metadata.functions.every(fn=>fields(fn,['signature','owner','security_definer','volatility','language','settings','runtime_execute'])
      &&isHash(fn.definition_sha256)&&canonicalAuditRoleNames(fn.effective_execute_roles)!==null&&Array.isArray(fn.acl))
    &&metadata.policies.length===metadata.counts.policies
    &&metadata.eventTriggers.length===metadata.counts.event_triggers
    &&metadata.schemas.some(schema=>schema.nspname==='public'&&fields(schema,['owner','runtime_usage','runtime_create','public_create']))
    &&['public_create','unsafe_path','runtime_exists'].every(key=>typeof metadata.schemaTrust?.[key]==='boolean')
    &&metadata.databaseAcls.length>0&&metadata.relationAcls.length>0&&metadata.rolesWithPublicCreate.length>0
    &&metadata.constraintTypes.length>0;
}

function integrityComplete(data,fingerprints){
  const rollup=data?.novelViewRollup;
  return REQUIRED_INTEGRITY_METRICS.every(key=>isCount(data?.integrity?.[key]))
    &&Array.isArray(data.missingStatistics)
    &&data.missingStatistics.every(row=>typeof row.published==='boolean'&&typeof row.status==='string'
      &&isCount(row.count)&&isCount(row.created_since_be024)&&row.created_since_be024<=row.count)
    &&data.missingStatistics.reduce((sum,row)=>sum+row.count,0)===data.integrity.missing_statistics
    &&['statistics_rows','equal','lifetime_greater','daily_greater'].every(key=>isCount(rollup?.[key]))
    &&fields(rollup,['first_daily_date','last_daily_date'])
    &&['first_daily_date','last_daily_date'].every(key=>rollup[key]===null||/^\d{4}-\d{2}-\d{2}$/.test(rollup[key]))
    &&rollup.statistics_rows===rollup.equal+rollup.lifetime_greater+rollup.daily_greater
    &&BigInt(rollup.statistics_rows)===BigInt(fingerprints.interact_novel.rows)
    &&BigInt(data.integrity.reading_status_null)+BigInt(data.integrity.reading_status_non_null)===BigInt(fingerprints.bookshelves.rows);
}

// Production is observational: do not run the Staging candidate verifier against it.
// These hashes bind the trust/function inventory to the collected metadata, not a safety approval.
function socialAuditEvidence(metadata,status){
  return {status,functionsFingerprint:digest(metadata.functions),
    trustFingerprint:digest({schemas:metadata.schemas,roles:metadata.rolesWithPublicCreate,
      memberships:metadata.allRoleMemberships,schemaTrust:metadata.schemaTrust})};
}
function socialEvidenceComplete(metadata,evidence,status){
  const expected=socialAuditEvidence(metadata,status);
  return evidence?.status===status&&evidence.functionsFingerprint===expected.functionsFingerprint
    &&evidence.trustFingerprint===expected.trustFingerprint;
}

export function productionAdminComplete(result){
  try{return sessionComplete(result,{ref:PROD_REF,host:PROD_HOST,role:'postgres'})
    &&result.tableSet?.matchesExpected===true
    &&result.tableSet.count===TRANSITION_TABLES.length
    &&sameNames(result.tableSet.names,TRANSITION_TABLES)
    &&metadataComplete(result.metadata)
    &&hasAllTableFingerprints(result.rowCountsAndFingerprints)
    &&integrityComplete(result.dataIntegrity,result.rowCountsAndFingerprints)
    &&hasRequiredStorageEvidence(result.storage)
    &&socialEvidenceComplete(result.metadata,result.socialAudit,'OBSERVED_NOT_CANDIDATE');
  }catch{return false;}
}

export function stagingCandidateComplete(result){
  try{
  const candidate=result?.candidate;
  const expectedHashKeys=Object.keys(stagingPlan.schemaHashes);

  return sessionComplete(result,{ref:STAGING_REF,host:STAGING_HOST,role:'postgres'})
    &&candidate?.socialFunctionAndTrustAudit==='PASS'
    &&metadataComplete(candidate.metadata)
    &&socialEvidenceComplete(candidate.metadata,candidate.socialAudit,'PASS')
    &&candidate.metadata.schemaTrust.runtime_exists===true
    &&candidate.metadata.schemaTrust.public_create===false&&candidate.metadata.schemaTrust.unsafe_path===false
    &&expectedHashKeys.length>0
    &&expectedHashKeys.every(key=>
      candidate.schemaHashes?.[key]?.matchesCandidate===true
      &&candidate.schemaHashes[key].actual===stagingPlan.schemaHashes[key]
      &&candidate.metadata.schemaFingerprints[key]===candidate.schemaHashes[key].actual)
    &&candidate.tableSetCount===TRANSITION_TABLES.length
    &&sameNames(candidate.tableNames,TRANSITION_TABLES)
    &&['tables','indexes','triggers','public_functions','policies','sequences','invalid_indexes','unvalidated_constraints']
      .every(key=>isCount(candidate.counts?.[key])&&candidate.counts[key]===candidate.metadata.counts[key])
    &&['runtime_column_grants','runtime_delete_grants'].every(key=>isCount(candidate.counts?.[key]))
    &&hasAllTableFingerprints(candidate.rowCountsAndFingerprints)
    &&integrityComplete(candidate.dataIntegrity,candidate.rowCountsAndFingerprints)
    &&hasRequiredStorageEvidence(candidate.storage)
    &&sessionComplete(candidate.runtimeAdmission,{ref:STAGING_REF,host:STAGING_HOST,role:stagingPlan.target.role})
    &&candidate.runtimeAdmission.verifier==='verifySocialStaging'
    &&candidate.runtimeAdmission.statementTimeoutMs===15000
    &&Date.parse(candidate.runtimeAdmission.auditWindow.startedAt)>=Date.parse(result.auditWindow.startedAt)
    &&Date.parse(candidate.runtimeAdmission.auditWindow.completedAt)<=Date.parse(result.auditWindow.completedAt);
  }catch{return false;}
}

export function sourceProvenance(){
  const runner='backend/staging-prep-tests/production-audit.pg17.mjs';
  let sourceGitSha=null,runnerGitStatus=null;
  try{
    sourceGitSha=execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim();
    runnerGitStatus=execFileSync('git',['status','--porcelain=v1','--',runner],{cwd:ROOT,encoding:'utf8'}).trim()||'clean tracked';
  }catch{}
  return {capturedAt:new Date().toISOString(),sourceGitSha,runnerGitStatus,
    runnerSha256:createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
    receiptPath:null,limitation:'Output is not persisted by this runner. Archive stdout outside Git with restricted ACL; HEAD alone does not identify modified/untracked runner bytes.'};
}

async function main(){
  if(process.argv.includes('--production-admin-only')){
    let result;

    try{
      result=await productionAdminAudit();
    }catch(error){
      result=safeFailure('production_admin_preflight',error);
    }

    const complete=productionAdminComplete(result);

    console.log(JSON.stringify({
      generatedAt:new Date().toISOString(),
      provenance:sourceProvenance(),
      mode:'Production admin audit only; REPEATABLE READ READ ONLY; ROLLBACK',
      overall:complete?'COMPLETE':'PARTIAL_NOT_PASS',
      productionAdmin:result
    },null,2));

    if(!complete)process.exitCode=1;
    return;
  }

  const output={
    generatedAt:new Date().toISOString(),
    provenance:sourceProvenance(),
    mode:'read-only; no DDL/DML/GRANT/REVOKE',
    production:{runtime:null,admin:null},
    stagingCandidate:null
  };

  try{
    output.production.runtime=await productionRuntimeAudit();
  }catch(error){
    output.production.runtime=safeFailure('production_runtime_preflight',error);
  }

  try{
    output.production.admin=await productionAdminAudit();
  }catch(error){
    output.production.admin=safeFailure('production_admin_preflight',error);
  }

  try{
    output.stagingCandidate=await stagingCandidateAudit();
  }catch(error){
    output.stagingCandidate=safeFailure('staging_candidate_preflight',error);
  }

  const complete=sessionComplete(output.production.runtime,{ref:PROD_REF,host:PROD_HOST,role:'novely_backend'})
    &&productionAdminComplete(output.production.admin)
    &&stagingCandidateComplete(output.stagingCandidate);

  output.overall=complete?'COMPLETE':'PARTIAL_NOT_PASS';

  console.log(JSON.stringify(output,null,2));

  if(!complete)process.exitCode=1;
}

export {transaction,TRANSITION_TABLES,socialAuditEvidence};
// Importing this module for offline regression must never connect to a database.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
