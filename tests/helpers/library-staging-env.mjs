import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { parseDatabaseConfig } from '../../backend/src/config/database.js';
export { openStagingAdmin, stagingRef } from '../../backend/staging-prep-tests/helpers/novel-target.js';
// Browser-only target guard. Does NOT expand any activation helper/verifier.
export function loadStaging() {
 const source=parseEnv(readFileSync('C:/Novely_Backups/novely-staging-integration.env','utf8'));
 const environment=parseEnv(readFileSync('C:/Novely_Backups/novely-staging-runtime.env','utf8'));
 const next=parseEnv(readFileSync('C:/Novely_Backups/novely-next-staging.env','utf8'));
 const url='https://bcttdqldlvqtmepxhxwz.supabase.co';
 assert.equal(source.NEXT_PUBLIC_SUPABASE_URL,url);assert.equal(next.NEXT_PUBLIC_SUPABASE_URL,url);
 assert.equal(environment.DATABASE_PROFILE,'supabase-library-staging');assert.equal(next.AUTH_SECRET,environment.AUTH_SECRET);
 assert.equal(next.NOVELY_BACKEND_URL,'http://127.0.0.1:4000');
 const config=parseDatabaseConfig(environment);assert.equal(config.expectedIdentity.projectRef,'bcttdqldlvqtmepxhxwz');
 for(const key of ['SUPABASE_STORAGE','SUPABASE_COVER_STORAGE'])assert.equal(environment[key+'_URL'],url);
 return {source,environment,runtime:environment,config};
}
