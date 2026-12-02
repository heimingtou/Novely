import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {novelLocal} from '../novel-tests/helpers/local.js';

test('PC01 genre migration: isolated Local delta, Prisma projection, denied new column and changed strict catalog fingerprint',{timeout:60000},async()=>{
 const e=await novelLocal();
 try{
  const sql=await readFile('database/migrations/20261130_01_add_genre_description.sql','utf8');
  const snapshotSql=await readFile('backend/scripts/sql/catalog-snapshot.sql','utf8');
  const columns=async()=>(await e.admin.query(snapshotSql)).rows[0].catalog.columns;
  const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const before=await columns();assert.ok(!before.some(c=>c.table==='genres'&&c.name==='description'));
  const funcs=async()=>(await e.admin.query("SELECT proname,pg_get_functiondef(oid) definition FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY proname")).rows;
  const originalFunctions=await funcs();
  await e.admin.query(sql);await e.admin.query(sql); // Idempotent on the approved nullable TEXT shape.
  const after=await columns(),extra=after.filter(c=>!before.some(old=>old.table===c.table&&old.name===c.name));
  assert.equal(extra.length,1);assert.equal(extra[0].name,'description');assert.equal(extra[0].type,'text');assert.equal(extra[0].notNull,false);assert.equal(extra[0].default,null);
  assert.notEqual(digest(after),digest(before));assert.deepEqual(await funcs(),originalFunctions);
  await assert.rejects(e.runtime.query('SELECT description FROM public.genres'),error=>error.code==='42501');
  assert.ok(Array.isArray((await e.runtime.query('SELECT genre_id,name,slug FROM public.genres')).rows));
  assert.ok(Array.isArray(await e.prisma.genre.findMany())); // Existing generated projection does not select the new column.
  const models=await readFile('backend/prisma/transition/schema.prisma','utf8');assert.ok(!models.match(/model Genre \{([\s\S]*?)\n\}/)[1].includes('description'));
 }finally{await e.close();}
});

test('PC01 main schema snapshot is not executable target DDL: invalid FK fails in a rollback-only Local schema',{timeout:60000},async()=>{
 const e=await novelLocal();
 try{
  const original=execFileSync('git',['show','9a5aeea4086e829482717de337a43c17e43a9378:database/schema.sql'],{encoding:'utf8'});
  const sql=original.replace(/^\s*(?:BEGIN|COMMIT);\s*$/gm,'').replaceAll('public.','pc01_reference.');
  await e.admin.query('BEGIN');
  try{await e.admin.query('CREATE SCHEMA pc01_reference');await assert.rejects(e.admin.query(sql),error=>error.code==='42710'&&error.message.includes('fk_reading_progress_chapter'));}
  finally{await e.admin.query('ROLLBACK');}
  // Renaming just the duplicate in a rollback-only COPY exposes the next issue:
  // chapter novel_id is not a unique referenced key. Never patch cloud DDL here.
  const next=sql.replace('CONSTRAINT fk_reading_progress_chapter FOREIGN KEY (novel_id)','CONSTRAINT pc01_diagnostic_fk FOREIGN KEY (novel_id)');
  await e.admin.query('BEGIN');
  try{await e.admin.query('CREATE SCHEMA pc01_reference');await assert.rejects(e.admin.query(next),error=>error.code==='42830');}
  finally{await e.admin.query('ROLLBACK');}
  assert.equal((await e.admin.query("SELECT to_regnamespace('pc01_reference') AS schema")).rows[0].schema,null);
  assert.equal((await e.admin.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n,21);
 }finally{await e.close();}
});

test('PC01 canonical target preserves the approved 19 tables, 27 indexes and 11 triggers plus optional genre description',{timeout:60000},async()=>{
 const e=await novelLocal(),client=await e.admin.connect();
 try{
  const target=await readFile('database/schema.sql','utf8');
  const reference=await readFile('database/reference/20261130-main-schema-snapshot.sql');
  assert.deepEqual(reference,execFileSync('git',['show','9a5aeea4086e829482717de337a43c17e43a9378:database/schema.sql']));
  const baseline=execFileSync('git',['show','origin/feature/library-reading:database/schema.sql'],{encoding:'utf8'});
  const withoutComments=s=>s.split(/\r?\n/).filter(line=>!line.trim().startsWith('--')).join('\n');
  assert.equal(withoutComments(target).replace('  description text,\n  CONSTRAINT genres_pkey','  CONSTRAINT genres_pkey'),withoutComments(baseline));
  const sql=target.replace(/^\s*(?:BEGIN|COMMIT);\s*$/gm,'').replaceAll('public.','pc01_canonical.');
  await client.query('BEGIN');
  try{
   await client.query('CREATE SCHEMA pc01_canonical');await client.query(sql);
   assert.equal((await client.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='pc01_canonical'")).rows[0].n,19);
   const names=[...target.matchAll(/CREATE INDEX (\w+)/g)].map(m=>m[1]);assert.equal(names.length,27);
   assert.equal((await client.query("SELECT count(*)::int n FROM pg_indexes WHERE schemaname='pc01_canonical' AND indexname=ANY($1::text[])",[names])).rows[0].n,27);
   assert.equal((await client.query("SELECT count(*)::int n FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='pc01_canonical'::regnamespace AND NOT t.tgisinternal")).rows[0].n,11);
   assert.deepEqual((await client.query("SELECT data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='pc01_canonical' AND table_name='genres' AND column_name='description'")).rows[0],{data_type:'text',is_nullable:'YES',column_default:null});
  }finally{await client.query('ROLLBACK');}
 }finally{client.release();await e.close();}
});
