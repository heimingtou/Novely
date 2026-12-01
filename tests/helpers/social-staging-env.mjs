import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {parseDatabaseConfig} from '../../backend/src/config/database.js';
export {openStagingAdmin,stagingRef} from '../../backend/staging-prep-tests/helpers/novel-target.js';
// Browser-only guard for the already activated Social mode. Old guards unchanged.
export function loadSocialStaging(){
 const source=parseEnv(readFileSync('C:/Novely_Backups/novely-staging-integration.env','utf8'));
 const environment=parseEnv(readFileSync('C:/Novely_Backups/novely-staging-runtime.env','utf8'));
 const next=parseEnv(readFileSync('C:/Novely_Backups/novely-next-staging.env','utf8'));
 const url='https://bcttdqldlvqtmepxhxwz.supabase.co';
 assert.equal(environment.DATABASE_PROFILE,'supabase-social-staging');
 assert.equal(next.NEXT_PUBLIC_SUPABASE_URL,url);assert.equal(source.NEXT_PUBLIC_SUPABASE_URL,url);
 assert.equal(next.AUTH_SECRET,environment.AUTH_SECRET);assert.equal(next.NOVELY_BACKEND_URL,'http://127.0.0.1:4000');
 for(const kind of ['SUPABASE_STORAGE','SUPABASE_COVER_STORAGE']){assert.equal(environment[kind+'_URL'],url);assert.equal(environment[kind+'_PROJECT_REF'],'bcttdqldlvqtmepxhxwz');}
 const config=parseDatabaseConfig(environment);assert.equal(config.expectedIdentity.role,'novely_auth_staging');assert.equal(config.expectedIdentity.projectRef,'bcttdqldlvqtmepxhxwz');
 return {source,environment,runtime:environment,config};
}
