import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openRestore} from '../scripts/lib/restore-target.js';
import {PRODUCTION_TRUST_SQL,assertProductionPlatformTrust} from '../src/database/production-platform-trust.js';

// Execute the actual guard expressions over synthetic catalog CTEs in READ
// ONLY. No CREATE ROLE, grants, application data, migrations or restore.
const access=readFileSync('database/proposals/pc02-production-access.sql','utf8');
const recovery=readFileSync('database/proposals/pc02-production-recovery.sql','utf8');
const preserved=readFileSync('backend/scripts/sql/production-preserved-security.sql','utf8');
const start=access.indexOf('  OR (SELECT count(*) FROM pg_auth_members');
const end=access.indexOf('  OR EXISTS(SELECT FROM pg_class',start);
assert.ok(start>0&&end>start);
const accessGuard=access.slice(start,end);
const recoveryGuard=recovery.match(/(\s+OR \(SELECT count\(\*\) FROM pg_auth_members[\s\S]*?) THEN/)?.[1];
assert.ok(recoveryGuard);
const preservationWhere=preserved.match(/WHERE NOT \(role\.rolname='novely_runtime_prod'[\s\S]*?m\.set_option\)/)?.[0];
assert.ok(preservationWhere);
const cte=`WITH pg_roles(oid,rolname) AS (VALUES(1,'novely_runtime_prod'),(2,'postgres'),
 (3,'supabase_admin'),(4,'novely_backend'),(5,'authenticator')),
 pg_auth_members AS (SELECT * FROM jsonb_to_recordset($1::jsonb)
 AS m(roleid integer,member integer,grantor integer,admin_option boolean,inherit_option boolean,set_option boolean))`;
const edge=(roleid=1,member=2,grantor=3,admin_option=true,inherit_option=false,set_option=false)=>
  ({roleid,member,grantor,admin_option,inherit_option,set_option});
test('Local READ ONLY: access/recovery exact management edge and preservation boundary',async t=>{
  const {pool,client}=await openRestore();
  try{
    await client.query('BEGIN READ ONLY');await client.query("SET LOCAL statement_timeout='5s'");
    for(const [name,rows,rejected]of [
      ['exact admin-only edge',[edge()],false],['missing edge',[],true],
      ['wrong member',[edge(1,5)],true],['wrong grantor',[edge(1,2,2)],true],
      ['SET enabled',[edge(1,2,3,true,false,true)],true],['INHERIT enabled',[edge(1,2,3,true,true)],true],
      ['ADMIN missing',[edge(1,2,3,false)],true],['extra incoming',[edge(),edge(1,5)],true],
      ['runtime outgoing',[edge(),edge(2,1)],true],['unrelated old edge',[edge(),edge(4,2)],false],
    ])await t.test(name,async()=>{
      for(const fragment of [accessGuard,recoveryGuard]){
        const {rows:[actual]}=await client.query(cte+` SELECT false ${fragment} AS rejected`,[JSON.stringify(rows)]);
        assert.equal(actual.rejected,rejected);
      }
    });
    await t.test('preserved fingerprint projection omits only exact net-new edge',async()=>{
      // Only the catalog OID resolver is redirected to the synthetic role CTE.
      // Do not create a Supabase platform role in the Local cluster for a test.
      const where=preservationWhere.replace('pg_get_userbyid(m.grantor)','grantor.rolname');
      const select=cte+` SELECT count(*)::integer AS remaining FROM pg_auth_members m
        JOIN pg_roles member ON member.oid=m.member JOIN pg_roles role ON role.oid=m.roleid
        JOIN pg_roles grantor ON grantor.oid=m.grantor ${where}`;
      for(const rows of [[edge(4,2)],[edge(4,2),edge()],[edge(4,2),edge(1,2,3,true,false,true)]]){
        const {rows:[result]}=await client.query(select,[JSON.stringify(rows)]);
        assert.equal(result.remaining,rows.length===1?1:rows[1].set_option?2:1);
      }
    });
    await t.test('actual full preservation SQL leaves unrelated Local metadata unchanged',async()=>{
      const before=(await client.query(preserved.replace(preservationWhere,''))).rows[0];
      const after=(await client.query(preserved)).rows[0];
      assert.equal(after.fingerprint,before.fingerprint);
    });
    await t.test('Production trust collector executes as one read-only query; missing review rejects',async()=>{
      const {rows:[row]}=await client.query(PRODUCTION_TRUST_SQL),s=row.production_trust;
      assert.ok(s.roles.length>0);assert.equal(s.capabilities.length,s.roles.length*(s.roles.length-1));
      assert.throws(()=>assertProductionPlatformTrust(s,undefined),/rejected/);
    });
  }finally{
    try{await client.query('ROLLBACK');}finally{client.release();await pool.end();}
  }
});
