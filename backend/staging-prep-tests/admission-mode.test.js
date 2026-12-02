import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDatabaseConfig } from '../src/config/database.js';
import { verifyAuthStaging } from '../src/database/verify-auth-staging.js';
import { rootCertificates } from 'node:tls';
import { resolve } from 'node:path';
const parse = (e) => parseDatabaseConfig(e, {readCa:()=>rootCertificates[0]});
const env = { DATABASE_PROFILE:'supabase-auth-staging',DATABASE_URL:'postgresql://novely_auth_staging.bcttdqldlvqtmepxhxwz:synthetic@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?schema=public',
  SUPABASE_PROJECT_REF:'bcttdqldlvqtmepxhxwz',SUPABASE_DB_ROLE:'novely_auth_staging',SUPABASE_DB_HOST:'aws-1-ap-northeast-1.pooler.supabase.com',DATABASE_CA_FILE:resolve('synthetic-ca.pem') };
test('Staging mode pins write target; Foundation remains read-only',()=>{
  const c=parse(env);assert.equal(c.pool.min,5);assert.match(c.pool.options,/search_path=pg_catalog,public,pg_temp/);assert.match(c.pool.options,/read_only=off/);
  assert.equal(parse({...env,DATABASE_PROFILE:'supabase'}).pool.min,undefined);
  assert.match(parse({...env,DATABASE_PROFILE:'supabase'}).pool.options,/read_only=on/);
  for(const override of [{SUPABASE_PROJECT_REF:'sctbtzvlzrhrhqveceln'},{SUPABASE_DB_ROLE:'postgres'},{SUPABASE_DB_HOST:'aws-0-ap-southeast-2.pooler.supabase.com'},{NODE_TLS_REJECT_UNAUTHORIZED:'0'},
    {DATABASE_URL:env.DATABASE_URL.replace(':5432',':6543')}])assert.throws(()=>parse({...env,...override}));
});
test('Staging admission rejects unverified TLS before catalog queries',async()=>{
  await assert.rejects(verifyAuthStaging({connection:{stream:{encrypted:true,authorized:false}},query(){throw Error('Must not query');}},parse(env)),/admission rejected/);
});
