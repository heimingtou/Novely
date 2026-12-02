import test from 'node:test';
import assert from 'node:assert/strict';
import {openRestore} from '../scripts/lib/restore-target.js';

// Four finite CHECK domains already specified in database/schema.sql and the
// historical schema-only backup. No live hash is used as an expected value.
const domains={ck_chapters_status:['draft','published'],ck_novels_status:['ongoing','completed'],
  ck_profiles_gender:['male','female','other'],ck_users_role:['reader','author','admin']};
test('Local READ ONLY: whole varchar[] cast and per-element text casts preserve CHECK truth values',async t=>{
  const {pool,client}=await openRestore();
  try{
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout='5s'");
    assert.equal((await client.query("SELECT current_setting('transaction_read_only') AS ro")).rows[0].ro,'on');
    const {rows:[cast]}=await client.query("SELECT castmethod,castcontext FROM pg_cast WHERE castsource='character varying'::regtype AND casttarget='text'::regtype");
    assert.deepEqual(cast,{castmethod:'b',castcontext:'i'});
    for(const [name,values]of Object.entries(domains))await t.test(name,async()=>{
      const literals=values.map(v=>`'${v}'::character varying`);
      const {rows:[result]}=await client.query(`WITH input AS (SELECT unnest($1::varchar[]) AS value)
        SELECT count(*)::integer AS cases,count(*) FILTER(WHERE
          (value::text=ANY(ARRAY[${literals.join(',')}]::text[])) IS DISTINCT FROM
          (value::text=ANY(ARRAY[${literals.map(v=>v+'::text').join(',')}]))
        )::integer AS mismatches FROM input`,[[null,'','invalid','DRAFT','draft ','Tiếng Việt','你好',...values]]);
      assert.equal(result.cases,7+values.length);assert.equal(result.mismatches,0);
    });
  }finally{
    try{await client.query('ROLLBACK');}finally{client.release();await pool.end();}
  }
});

test('Local PG18 reparsing reproduces the four candidate cast renderings; TEMP only and ROLLBACK',async t=>{
  const {pool,client}=await openRestore();
  try{
    await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='5s'");
    const version=Number((await client.query("SELECT current_setting('server_version_num') AS version")).rows[0].version);
    assert.equal(Math.floor(version/10000),18,'This diagnostic specifically proves the existing PG18 Local restore path');
    for(const [name,values]of Object.entries(domains))await t.test(name,async()=>{
      const literals=values.map(v=>`'${v}'::character varying`),table='pc02_3a_'+name;
      await client.query(`CREATE TEMP TABLE ${table}(value varchar CHECK (value::text=ANY(ARRAY[${literals.join(',')}]::text[]))) ON COMMIT DROP`);
      const {rows:[row]}=await client.query(`SELECT pg_get_constraintdef(oid,true) AS definition FROM pg_constraint
        WHERE conrelid=$1::regclass AND contype='c'`,['pg_temp.'+table]);
      assert.equal(row.definition,`CHECK (value::text = ANY (ARRAY[${literals.map(v=>v+'::text').join(', ')}]))`);
    });
  }finally{
    try{await client.query('ROLLBACK');}finally{client.release();await pool.end();}
  }
});
