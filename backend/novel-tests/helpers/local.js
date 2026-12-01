import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma-transition/index.js";
import { limitedLocal } from "../../integration-prep-tests/helpers/limited-local.js";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/env.js";
import { createSessionTokens } from "../../src/modules/auth/token.js";
import { readFile } from "node:fs/promises";

export const origin = "http://localhost:3000";
export async function novelLocal({publicTemp = false} = {}) {
  const env = await limitedLocal({ includeNovelTables: true, includeReadTables: true, publicTemp });
  const r = '"' + env.role + '"';
  const {rows:allTables}=await env.admin.query("SELECT tablename FROM pg_tables WHERE schemaname='public'");
  if(allTables.length!==21)throw new Error("Expected full 21-table Local transition clone.");
  for (const {tablename:table} of allTables) {
    await env.admin.query(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY`);
  }
  const readSql=await readFile(new URL("../../../database/proposals/be04-6-novel-read-access.sql",import.meta.url),"utf8");
  await env.admin.query(readSql.replaceAll("__NOVELY_BE04_ROLE__",r));
  const prisma = new PrismaClient({ adapter: new PrismaPg(env.runtime, { schema: "public", disposeExternalPool: false }), log: [], errorFormat: "minimal" });
  const secret = randomBytes(48).toString("base64url"), config = loadConfig({ NODE_ENV: "test", AUTH_SECRET: secret, CORS_ORIGINS: origin });
  const tokens = createSessionTokens({ secret }), servers = [];
  async function enableWrites(){
    // Only security objects in the new disposable database. Never source/cloud.
    for(const table of ["chapter_contents","chapter_likes","novel_likes"]){
      await env.admin.query(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY; ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY`);
    }
    const sql=await readFile(new URL("../../../database/proposals/be04-6-novel-write-access.sql",import.meta.url),"utf8");
    const c=await env.admin.connect();
    try{await c.query("BEGIN");await c.query(sql.replaceAll("__NOVELY_BE04_ROLE__",r));await c.query("COMMIT");}
    catch(error){await c.query("ROLLBACK");throw error;}finally{c.release();}
  }
  async function serve({ client = prisma, getClient, logger = {error(){}}, storage, libraryPrivacy = false, socialEnabled = false } = {}) {
    const server = createApp({ config: {...config,libraryPrivacy,socialEnabled}, getClient: getClient ?? (async () => client), coverStorage: storage, logger }).listen(0,"127.0.0.1");
    servers.push(server); await once(server,"listening");
    return async (path,{ method="GET",cookie,body,headers={},raw }={}) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, {
        method, headers: { Origin: origin, ...(cookie?{Cookie:cookie}:{}),
          ...(body && !(body instanceof FormData)?{"Content-Type":"application/json"}:{}), ...headers },
        body: raw ?? (body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)),
        ...(raw instanceof ReadableStream?{duplex:"half"}:{}),
      });
      return { status:response.status, headers:response.headers, body:await response.json() };
    };
  }
  async function user(name,role="reader") {
    const {rows:[row]}=await env.admin.query("INSERT INTO public.users(username,email,password_hash,role) VALUES($1,$2,'SYNTHETIC_NOT_LOGIN',$3) RETURNING user_id AS id,username,role",[name,name+"@example.invalid",role]);
    await env.admin.query("INSERT INTO public.profiles(user_id,avatar) VALUES($1,'https://example.invalid/avatar.png')",[row.id]);
    return row;
  }
  async function cookie(user,role=user.role,ttl=86400) {
    return "novely_session="+(await tokens.sign({userId:user.id,role},ttl)).token;
  }
  async function novel(actor,slug,extra={}) {
    const {rows:[row]}=await env.admin.query(`INSERT INTO public.novels(author_id,title,slug,published,status,description,last_chapter_at,count_like)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING novel_id AS id,slug`,[actor.id,extra.title??slug,slug,extra.published??true,extra.status??"ongoing",extra.description??null,extra.last??null,extra.likes??0]);
    return row;
  }
  async function chapter(novel,number,{status="published",content="Đoạn một\r\n\r\nĐoạn hai 🌿",publishedAt="2026-01-01T00:00:00Z"}={}) {
    const {rows:[row]}=await env.admin.query(`INSERT INTO public.chapters(novel_id,chapter_number,title,status,content,published_at)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING chapter_id AS id`,[novel.id,number,"Chương "+number+": Tiêu đề",status,content,status==="draft"?null:publishedAt]);
    return row;
  }
  return {...env,prisma,serve,user,cookie,novel,chapter,enableWrites,async close(){
    for(const server of servers){server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));}
    await prisma.$disconnect(); await env.close();
  }};
}
