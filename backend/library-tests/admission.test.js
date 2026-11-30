import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { rootCertificates } from "node:tls";
import { resolve } from "node:path";
import { parseDatabaseConfig } from "../src/config/database.js";
import { loadConfig } from "../src/config/env.js";
import { stagingPlan, verifyLibraryStaging } from "../src/database/verify-library-staging.js";
import { inputs } from "../src/modules/library/library.validation.js";
const env = { DATABASE_PROFILE:"supabase-library-staging", DATABASE_URL:"postgresql://novely_auth_staging.bcttdqldlvqtmepxhxwz:synthetic@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?schema=public",
  SUPABASE_PROJECT_REF:"bcttdqldlvqtmepxhxwz",SUPABASE_DB_ROLE:"novely_auth_staging",SUPABASE_DB_HOST:"aws-1-ap-northeast-1.pooler.supabase.com",DATABASE_CA_FILE:resolve("synthetic.pem") };
const config=(changes={})=>parseDatabaseConfig({...env,...changes},{readCa:()=>rootCertificates[0]});
test("new Library profile pins Staging/TLS and leaves old mode settings independent",()=>{
  const c=config();assert.equal(c.client,"transition");assert.equal(c.pool.ssl.rejectUnauthorized,true);assert.equal(c.pool.min,1);
  assert.equal(loadConfig(env).libraryPrivacy,true);
  assert.equal(loadConfig({DATABASE_PROFILE:'local-transition',LOCAL_LIBRARY_PRIVACY:'approved-local'}).libraryPrivacy,true);
  assert.equal(loadConfig({DATABASE_PROFILE:'supabase',LOCAL_LIBRARY_PRIVACY:'approved-local'}).libraryPrivacy,false);
  for(const mode of ["supabase","supabase-auth-staging","supabase-novel-staging"]){assert.equal(config({DATABASE_PROFILE:mode}).profile,mode);assert.equal(loadConfig({...env,DATABASE_PROFILE:mode}).libraryPrivacy,false);}
  for(const change of [{SUPABASE_PROJECT_REF:"sctbtzvlzrhrhqveceln"},{SUPABASE_DB_ROLE:"postgres"},{SUPABASE_DB_HOST:"evil.invalid"},{NODE_TLS_REJECT_UNAUTHORIZED:"0"},{DATABASE_URL:env.DATABASE_URL.replace(":5432",":6543")}])assert.throws(()=>config(change));
});
test('progress explicitly rejects nonfinite numbers rather than JSON/clamping shortcuts',()=>{
  for(const progress of [NaN,Infinity,-Infinity])assert.equal(inputs.progress.safeParse({chapterId:1,progress,scrollPosition:0,expectedVersion:null}).success,false);
});
test("candidate exact policy/column/function union and SQL hashes match reviewed source",()=>{
  const old=JSON.parse(readFileSync("backend/src/database/staging-novel-plan.json","utf8"));
  const policies=JSON.parse(readFileSync("backend/src/database/staging-library-policies.json","utf8"));
  assert.equal(stagingPlan.expectedColumnPrivilegeRows,156);assert.equal(stagingPlan.expectedRuntimePolicyCount,44);assert.equal(policies.length,44);
  const personal=policies.filter(p=>["bookshelves","reading_progress"].includes(p.tablename));assert.equal(personal.length,8);assert.ok(personal.every(p=>p.policyname.startsWith("be05_")));
  assert.deepEqual(stagingPlan.schemaHashes,old.schemaHashes);assert.deepEqual(stagingPlan.deleteTables,old.deleteTables);assert.deepEqual(stagingPlan.sequencePrivileges,old.sequencePrivileges);
  assert.deepEqual(stagingPlan.columns.users,old.columns.users);assert.equal(stagingPlan.reviewedPublicFunctions.length,old.reviewedPublicFunctions.length+2);
  for(const [path,hash]of Object.entries(stagingPlan.sqlSha256))assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash);
  assert.deepEqual(stagingPlan.promotion,old.promotion);
});
test("Library admission rejects missing TLS/target and unsafe role before catalog reads",async()=>{
  for(const stream of [{encrypted:false,authorized:true},{encrypted:true,authorized:false}])await assert.rejects(verifyLibraryStaging({connection:{stream},query(){throw Error('No query permitted');}},config()),/identity/);
  const identity={db:'postgres',role:'novely_auth_staging',version:170012,path:'pg_catalog,public,pg_temp',ro:'off',timezone:'UTC',timeout:'15s',rolcanlogin:true,rolconnlimit:5,temp:true,public_temp:true,public_connect:true,
    rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,rolinherit:false,membership:false,ownership:false};
  for(const change of [{version:180003},{path:'pg_temp,public'},{membership:true},{ownership:true},{rolsuper:true},{rolbypassrls:true},{rolinherit:true},{public_temp:false}]){
    let calls=0;await assert.rejects(verifyLibraryStaging({connection:{stream:{encrypted:true,authorized:true}},async query(){calls++;return {rows:[{...identity,...change}]};}},config()),/identity/);assert.equal(calls,1);
  }
});
