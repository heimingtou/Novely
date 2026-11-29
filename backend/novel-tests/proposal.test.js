import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { novelLocal } from "./helpers/local.js";

test("BE04.6 candidate receipts match real Local ACL/policies and preserve all legacy triggers",{timeout:60000},async()=>{
  const e=await novelLocal();
  try{
    const manifest=JSON.parse(await readFile(new URL("../../database/proposals/be04-6-admission-delta.json",import.meta.url),"utf8"));
    const triggers=()=>e.admin.query(`SELECT t.tgname,t.tgrelid::regclass::text AS relation,pg_get_triggerdef(t.oid) AS definition,
      pg_get_functiondef(t.tgfoid) AS function FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY relation,t.tgname`);
    const before=(await triggers()).rows;
    // Emulate a named default grant in THIS disposable database only. The new
    // definer must harden its own ACL, not assume revoking PUBLIC is sufficient.
    await e.admin.query("ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO pg_monitor");
    await e.enableWrites();
    assert.deepEqual((await triggers()).rows,before);assert.equal(before.length,14);
    const {rows:policies}=await e.admin.query("SELECT tablename,policyname,permissive,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND policyname LIKE 'be04_%' ORDER BY tablename,policyname");
    assert.deepEqual(policies,manifest.additionalPolicies);assert.equal(policies.length,30);
    const {rows:columns}=await e.admin.query("SELECT table_name,column_name,privilege_type FROM information_schema.column_privileges WHERE grantee=$1 AND table_schema='public' ORDER BY table_name,column_name,privilege_type",[e.role]);
    assert.deepEqual(columns,manifest.effectiveLocalColumnPrivileges);
    const {rows:[f]}=await e.admin.query("SELECT pg_get_functiondef(oid) AS definition,prosecdef,proconfig FROM pg_proc WHERE oid='public.novely_be04_create_novel(text,text,text,text,text)'::regprocedure");
    assert.equal(createHash("sha256").update(f.definition).digest("hex"),manifest.promotion.definitionSha256);
    assert.equal(f.prosecdef,true);assert.deepEqual(f.proconfig,["search_path=pg_catalog"]);
    assert.equal((await e.admin.query("SELECT has_function_privilege('pg_monitor','public.novely_be04_create_novel(text,text,text,text,text)','EXECUTE') AS ok")).rows[0].ok,false);
    assert.equal((await e.runtime.query("SELECT has_function_privilege(current_user,'public.novely_be04_create_novel(text,text,text,text,text)','EXECUTE') AS ok")).rows[0].ok,true);
    assert.equal((await e.admin.query("SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity")).rows[0].n,21);
    for(const table of ["forum_category","forum_post","forum_comment","forum_report","forum_reaction"]){await assert.rejects(e.runtime.query(`SELECT * FROM public.${table}`),err=>err.code==="42501");}
    for(const [file,hash] of Object.entries(manifest.sqlSha256))assert.equal(createHash("sha256").update((await readFile(new URL("../../"+file,import.meta.url),"utf8")).replaceAll("\r\n","\n")).digest("hex"),hash);
    // Exercise Auth/User under the UNION role, not only the old BE03-only role.
    const request=await e.serve(),cookies=[],users=[];
    for(const name of ["union_actor","union_target"]){
      const result=await request("auth/register",{method:"POST",body:{username:name,email:name+"@example.invalid",password:"synthetic-password",confirmPassword:"synthetic-password",agreeTerms:true}});
      assert.equal(result.status,201);users.push(result.body.data.user);cookies.push(result.headers.get("set-cookie").split(";",1)[0]);
    }
    assert.equal((await request("auth/me",{cookie:cookies[0]})).status,200);
    assert.equal((await request("users/"+users[0].id,{cookie:cookies[0]})).status,200);
    assert.equal((await request("users/"+users[0].id+"/profile",{cookie:cookies[0]})).status,200);
    assert.equal((await request("users/me/profile",{method:"PUT",cookie:cookies[0],body:{username:"union_actor",email:"union_actor@example.invalid",bio:"Union role synthetic"}})).status,200);
    assert.equal((await request("users/"+users[1].id+"/follow-toggle",{method:"POST",cookie:cookies[0]})).status,200);
  }finally{await e.close();}
});
