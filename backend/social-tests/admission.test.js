import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {rootCertificates} from 'node:tls';
import {resolve} from 'node:path';
import {parseDatabaseConfig} from '../src/config/database.js';
import {loadConfig} from '../src/config/env.js';
import {stagingPlan,verifySocialStaging} from '../src/database/verify-social-staging.js';
const env={DATABASE_PROFILE:'supabase-social-staging',DATABASE_URL:'postgresql://novely_auth_staging.bcttdqldlvqtmepxhxwz:synthetic@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?schema=public',SUPABASE_PROJECT_REF:'bcttdqldlvqtmepxhxwz',SUPABASE_DB_ROLE:'novely_auth_staging',SUPABASE_DB_HOST:'aws-1-ap-northeast-1.pooler.supabase.com',DATABASE_CA_FILE:resolve('synthetic.pem')};
const config=(changes={})=>parseDatabaseConfig({...env,...changes},{readCa:()=>rootCertificates[0]});
test('Social profile is separate, pins TLS/Staging; old modes remain disabled',()=>{
 assert.equal(config().pool.ssl.rejectUnauthorized,true);assert.equal(loadConfig(env).socialEnabled,true);assert.equal(loadConfig(env).libraryPrivacy,true);
 for(const mode of ['supabase','supabase-auth-staging','supabase-novel-staging','supabase-library-staging'])assert.equal(loadConfig({...env,DATABASE_PROFILE:mode}).socialEnabled,false);
 for(const changes of [{SUPABASE_PROJECT_REF:'sctbtzvlzrhrhqveceln'},{SUPABASE_DB_ROLE:'postgres'},{SUPABASE_DB_HOST:'attacker.invalid'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'}])assert.throws(()=>config(changes));
});
test('candidate is +4 exact functions only; policies/columns/BE05 privacy unchanged',()=>{
 const old=JSON.parse(readFileSync('backend/src/database/staging-library-plan.json','utf8'));
 for(const key of ['columns','deleteTables','schemaHashes','sequencePrivileges','aggregateFunctions','promotion'])assert.deepEqual(stagingPlan[key],old[key]);
 assert.equal(stagingPlan.reviewedPublicFunctions.length,16);assert.equal(stagingPlan.socialFunctions.length,4);
 assert.equal(stagingPlan.expectedColumnPrivilegeRows,156);assert.equal(stagingPlan.expectedRuntimePolicyCount,44);
 for(const [path,hash]of Object.entries(stagingPlan.sqlSha256))assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash);
});
test('Social admission rejects TLS/identity before catalog access',async()=>{
 for(const stream of [{encrypted:false,authorized:true},{encrypted:true,authorized:false}])await assert.rejects(()=>verifySocialStaging({connection:{stream},query(){throw Error('No catalog access');}},config()),/identity/);
 await assert.rejects(()=>verifySocialStaging({connection:{stream:{encrypted:true,authorized:true}},async query(){return {rows:[{db:'postgres',role:'postgres',version:170012}]};}},config()),/identity/);
});
