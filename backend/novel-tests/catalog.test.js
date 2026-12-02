import assert from "node:assert/strict";
import test from "node:test";
import { novelLocal } from "./helpers/local.js";

test("BE04.2 Public Catalog — isolated transition PG, restricted LOGIN",{timeout:60000},async t=>{
  const e=await novelLocal();
  try {
    const actor=await e.user("catalog_author","author"), reader=await e.user("catalog_reader");
    const a=await e.novel(actor,"kiem-viet",{title:"Kiếm Việt",last:"2026-01-03T00:00:00Z",likes:4});
    const b=await e.novel(actor,"same-a",{title:"Cùng tên",last:"2026-01-02T00:00:00Z",likes:8});
    const c=await e.novel(actor,"same-b",{title:"Cùng tên",last:"2026-01-02T00:00:00Z",likes:8,status:"completed"});
    const d=await e.novel(actor,"no-statistics");
    const draft=await e.novel(actor,"private-draft",{published:false});
    await e.admin.query("INSERT INTO public.genres(genre_id,name,slug) OVERRIDING SYSTEM VALUE VALUES(1,'Tiên Hiệp','tien-hiep'),(2,'Kiếm Hiệp','kiem-hiep')");
    await e.admin.query("INSERT INTO public.novel_genres VALUES($1,1),($1,2),($2,1)",[a.id,b.id]);
    await e.admin.query("INSERT INTO public.interact_novel(novel_id,view) VALUES($1,12000),($2,5)",[a.id,b.id]);
    await e.admin.query("INSERT INTO public.reviews(user_id,novel_id,rating) VALUES($1,$2,3),($3,$2,4),($1,$4,5)",[actor.id,a.id,reader.id,b.id]);
    await e.admin.query("INSERT INTO public.bookshelves(user_id,novel_id) VALUES($1,$2),($3,$2)",[actor.id,b.id,reader.id]);
    await e.chapter(a,1); await e.chapter(a,2,{status:"draft"});
    const request=await e.serve();
    await t.test("genres/legacy DTO are explicit, public-only including owner cookie",async()=>{
      const genres=await request("genres"); assert.equal(genres.status,200);assert.equal(genres.body.data.length,2);
      const got=await request("novels/"+a.id);assert.equal(got.status,200);
      assert.deepEqual(Object.keys(got.body.data).sort(),["novel_id","title","slug","description","cover_url","status","vip","upper18","count_chapter","count_like","last_chapter_at","created_at","updated_at","author","genres","interact_novel"].sort());
      assert.deepEqual(got.body.data.author,{user_id:actor.id,username:actor.username,profile:{avatar:"https://example.invalid/avatar.png"}});
      assert.doesNotMatch(JSON.stringify(got.body),/password|email|phone|birthday/);
      assert.equal((await request("novels/"+draft.id,{cookie:await e.cookie(actor)})).status,404);
      assert.equal((await request("catalog/novels/private-draft")).status,404);
      assert.equal(got.headers.get("cache-control"),"no-store");
    });
    await t.test("pagination clamp, exact totals beyond page, invalid IDs and overflow",async()=>{
      const result=await request("novels?page=2&limit=2");assert.deepEqual(result.body.meta,{page:2,limit:2,total:4,totalPages:2});assert.equal(result.body.data.length,2);
      const beyond=await request("novels?page=10&limit=2");assert.equal(beyond.body.meta.total,4);assert.deepEqual(beyond.body.data,[]);
      assert.equal((await request("novels?limit=101&page=-2")).body.meta.limit,100);
      for(const path of ["novels/2147483648","novels/bad_slug","novels?q="+"x".repeat(101),"novels?page=99999999999999999999"]){assert.equal((await request(path)).status,400,path);}
      assert.equal((await request("novels/999999")).status,404);
    });
    await t.test("Vietnamese search and wildcard sanitization, parameterized injection",async()=>{
      assert.deepEqual((await request("novels?q="+encodeURIComponent("Kiếm"))).body.data.map(x=>x.novel_id),[a.id]);
      assert.equal((await request("novels?q=Kiem")).body.data.length,0);
      assert.equal((await request("novels?q="+encodeURIComponent("%' OR true --"))).body.data.length,0);
      const wildcard=await request("novels?q=%25");assert.ok(wildcard.body.data.length<4);
      assert.equal((await request("novels?q="+encodeURIComponent("Cùng"))).body.meta.total,2);
    });
    await t.test("genre inner projection, status filtering, sorting and stable ties",async()=>{
      const byGenre=await request("novels?genre=tien-hiep&sort=popular");assert.deepEqual(byGenre.body.data.map(x=>x.novel_id),[b.id,a.id]);assert.equal(byGenre.body.data[1].genres.length,1);
      assert.equal((await request("novels?genre=missing")).body.meta.total,0);
      assert.deepEqual((await request("novels?status=completed")).body.data.map(x=>x.novel_id),[c.id]);
      assert.equal((await request("novels?status=draft")).status,400);
      assert.deepEqual((await request("novels?sort=popular")).body.data.slice(0,2).map(x=>x.novel_id),[b.id,c.id]);
      assert.deepEqual((await request("novels?sort=title")).body.data.filter(x=>x.title==="Cùng tên").map(x=>x.novel_id),[b.id,c.id]);
      assert.equal((await request("novels?sort=not-valid")).body.data[0].novel_id,a.id);
    });
    await t.test("main search: unaccented slug OR title and bounded author fallback preserve draft privacy",async()=>{
      const slug = await request("novels?q=kiem&slugQuery=kiem");
      assert.equal(slug.status,200);assert.deepEqual(slug.body.data.map(n=>n.novel_id),[a.id]);
      const authors = await request("novels?authorQuery=catalog-author&limit=2");
      assert.equal(authors.status,200);assert.equal(authors.body.meta.total,4);
      assert.deepEqual(authors.body.meta.authors,[{user_id:actor.id,username:actor.username}]);
      assert.ok(authors.body.data.every(n=>n.novel_id!==draft.id));
      assert.doesNotMatch(JSON.stringify(authors.body),/password|email|phone|birthday/);
      assert.equal((await request("novels?authorQuery=missing-author")).body.meta.total,0);
      for (const suffix of ["slugQuery=bad%25", "authorQuery=bad%27", "slugQuery="+"x".repeat(101), "authorQuery=catalog&authorQuery=author"]) {
        assert.equal((await request("novels?"+suffix)).status,400,suffix);
      }
    });
    await t.test("detail ratings/summaries, null dates/statistics and presenter compatibility",async()=>{
      const got=(await request("catalog/novels/"+a.slug)).body.data;assert.equal(got.rating,3.5);assert.equal(got.reviewCount,2);assert.equal(got.views,"12K");assert.equal(got.chapters.length,1);assert.equal(got.chapters[0].title,"Tiêu đề");
      const missing=(await request("catalog/novels/"+d.id)).body.data;assert.equal(missing.views,"0");assert.equal(missing.rating,null);assert.equal(missing.coverImage,"/CardStory.jpg");
      assert.equal((await request("novels/"+d.id)).body.data.interact_novel,null);
    });
    await t.test("all seven seeded sections, accurate view/rating/bookshelf ordering",async()=>{
      const got=(await request("catalog/home")).body.data,again=(await request("catalog/home")).body.data;
      assert.deepEqual(got.map(x=>x.key),["trending","for-you","top-rated","most-followed","mood","latest","surprise"]);
      assert.equal(got[0].items[0].id,a.slug);assert.equal(got[2].items[0].id,b.slug);assert.equal(got[3].items[0].id,b.slug);
      assert.equal(got[0].items[0].likes,"12K");assert.equal(got[0].items[0].hearts,"4");assert.deepEqual(got,again);
      assert.ok(got.every(x=>x.items.every(n=>n.id!==draft.slug)));
    });
    await t.test("database unavailable remains an error, no secret SQL payload",async()=>{
      const bad=await e.serve({client:{$queryRawUnsafe:async()=>{throw Object.assign(new Error("SECRET SQL"),{code:"P1001"});}}});
      const result=await bad("novels");assert.equal(result.status,503);assert.doesNotMatch(JSON.stringify(result.body),/SECRET SQL/);
    });
    await t.test("Home ranks inside latest300 only, sections capped15 rather than global ranking",async()=>{
      await e.admin.query(`INSERT INTO public.novels(author_id,title,slug,published,last_chapter_at)
        SELECT $1,'Synthetic pool '||i,'synthetic-pool-'||i,true,'2026-11-29T00:00:00Z'::timestamptz+i*interval '1 second' FROM generate_series(1,305) i`,[actor.id]);
      const got=(await request("catalog/home")).body.data;
      assert.ok(got.every(s=>s.items.length<=15));assert.equal(got[0].items.length,15);
      assert.ok(got.every(s=>s.items.every(n=>n.id.startsWith("synthetic-pool-"))));
      assert.equal(got[4].items.length,0); // Pool has no genres; do not invent mood.
    });
  }finally{await e.close();}
});
