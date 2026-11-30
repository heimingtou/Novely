import { setActorContext } from "../../database/actor-context.js";
import { ApiError } from "../../shared/errors/api-error.js";
import { assertOwner } from "./writer-read.service.js";

export const writerWriteRepository={
  async actor(tx,actorId){
    await setActorContext(tx,actorId);
    const rows=await tx.$queryRaw`SELECT user_id,role FROM public.users WHERE user_id=${actorId} FOR UPDATE`;
    if(!rows[0])throw new ApiError(401,"UNAUTHORIZED","Bạn cần đăng nhập để thực hiện thao tác này.");
    return {id:rows[0].user_id,role:rows[0].role};
  },
  async lockNovel(tx,actor,novelId){
    // Read ownership BEFORE lock: foreign UPDATE RLS can hide SELECT FOR UPDATE.
    const rows=await tx.$queryRaw`SELECT novel_id,author_id,title,cover_url FROM public.novels WHERE novel_id=${novelId}`;
    assertOwner(actor,rows[0]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(505,${novelId}::integer)::text AS locked`;
    const locked=await tx.$queryRaw`SELECT novel_id,author_id,title,cover_url FROM public.novels WHERE novel_id=${novelId} FOR UPDATE`;
    return assertOwner(actor,locked[0]);
  },
  async checkGenres(tx,ids){
    const rows=await tx.$queryRaw`SELECT genre_id FROM public.genres WHERE genre_id=ANY(${ids}::bigint[])`;
    if(rows.length!==ids.length)throw new ApiError(400,"BAD_GENRE","Thể loại không hợp lệ.");
  },
  async slug(tx,base,except=null){
    const rows=await tx.$queryRaw`SELECT slug FROM public.novels WHERE slug LIKE ${base+"%"} AND (${except}::int IS NULL OR novel_id<>${except})`;
    const taken=new Set(rows.map(r=>r.slug));if(!taken.has(base))return base;
    for(let i=2;;i++)if(!taken.has(`${base}-${i}`))return `${base}-${i}`;
  },
  async createNovel(tx,input,slug,cover){
    const [row]=await tx.$queryRaw`SELECT public.novely_be04_create_novel(${input.title}::text,${slug}::text,${input.description}::text,${input.status}::text,${cover}::text) AS novel_id`;
    return row.novel_id;
  },
  async updateNovel(tx,id,input,slug,cover){
    await tx.$executeRaw`UPDATE public.novels SET title=${input.title},slug=${slug},description=${input.description},status=${input.status},cover_url=${cover},updated_at=now() WHERE novel_id=${id}`;
  },
  async genres(tx,id,ids){
    await tx.$executeRaw`DELETE FROM public.novel_genres WHERE novel_id=${id}`;
    await tx.$executeRaw`INSERT INTO public.novel_genres(novel_id,genre_id) SELECT ${id},unnest(${ids}::smallint[])`;
  },
  async lockChapter(tx,novelId,chapterId){
    const rows=await tx.$queryRaw`SELECT chapter_id,published_at FROM public.chapters
      WHERE novel_id=${novelId} AND chapter_id=${chapterId} FOR UPDATE`;
    if(!rows[0])throw new ApiError(404,"NOT_FOUND","Không tìm thấy chương");
    return rows[0];
  },
  async nextNumber(tx,novelId){
    const [row]=await tx.$queryRaw`SELECT COALESCE(max(chapter_number),0)+1 AS next FROM public.chapters WHERE novel_id=${novelId}`;
    return row.next;
  },
  async createChapter(tx,novelId,chapterNumber,input,publishedAt){
    const [row]=await tx.$queryRaw`INSERT INTO public.chapters(novel_id,chapter_number,title,content,word_count,status,published_at)
      VALUES(${novelId},${chapterNumber},${input.title},${input.content},${input.wordCount},${input.status},${publishedAt}) RETURNING chapter_id`;
    return row.chapter_id;
  },
  async updateChapter(tx,chapterId,input,publishedAt){
    await tx.$executeRaw`UPDATE public.chapters SET title=${input.title},content=${input.content},word_count=${input.wordCount},status=${input.status},published_at=${publishedAt},updated_at=now() WHERE chapter_id=${chapterId}`;
  },
  async refresh(tx,novelId){
    await tx.$executeRaw`UPDATE public.novels SET
      count_chapter=(SELECT count(*)::int FROM public.chapters WHERE novel_id=${novelId} AND status='published'),
      last_chapter_at=(SELECT max(published_at) FROM public.chapters WHERE novel_id=${novelId} AND status='published'),
      published=EXISTS(SELECT FROM public.chapters WHERE novel_id=${novelId} AND status='published'),updated_at=now() WHERE novel_id=${novelId}`;
  },
  async removeChapterRows(tx,ids){
    // Static allowlisted names only. Child-first legacy FK behavior, in one tx.
    for(const table of ["comments","chapter_likes"]){
      await tx.$executeRawUnsafe(`DELETE FROM public.${table} WHERE chapter_id=ANY($1::int[])`,ids);
    }
    // Composite FK SET NULL(chapter_id) retains private progress without cross-user SELECT/UPDATE.
    await tx.$executeRaw`DELETE FROM public.chapter_contents WHERE chapter_id=ANY(${ids}::int[])`;
    await tx.$executeRaw`DELETE FROM public.chapters WHERE chapter_id=ANY(${ids}::int[])`;
  },
  async lockChapters(tx,novelId){
    return tx.$queryRaw`SELECT chapter_id FROM public.chapters WHERE novel_id=${novelId} ORDER BY chapter_id FOR UPDATE`;
  },
  async removeNovel(tx,novelId){
    // Personal rows are removed by FK CASCADE, not conditional DELETE hidden by own-only SELECT RLS.
    for(const table of ["novel_genres","novel_likes","reviews","interact_novel","interact_novel_day"]){
      await tx.$executeRawUnsafe(`DELETE FROM public.${table} WHERE novel_id=$1`,novelId);
    }
    await tx.$executeRaw`DELETE FROM public.novels WHERE novel_id=${novelId}`;
  },
};
