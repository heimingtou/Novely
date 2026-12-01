import { getPrisma } from "../../database/prisma.js";
import { setActorContext } from "../../database/actor-context.js";

const chapterFields = "chapter_id,chapter_number,title,status,published_at,word_count,count_view,count_like,count_comment";
export function createWriterRepository({ getClient = getPrisma, libraryPrivacy = false } = {}) {
  return {
    async novel(novelId) {
      const rows = await (await getClient()).$queryRaw`SELECT novel_id,author_id,title,slug,description,cover_url,status,published,count_chapter
        FROM public.novels WHERE novel_id=${novelId}`;
      return rows[0] ?? null;
    },
    async list(actorId) {
      return (await getClient()).$queryRaw`SELECT n.novel_id,n.title,n.slug,n.cover_url,n.status,n.published,n.updated_at,n.count_like,n.count_chapter,
        (SELECT s.view FROM public.interact_novel s WHERE s.novel_id=n.novel_id) AS views,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.chapter_id,'number',c.chapter_number,'title',c.title,'status',c.status,'count_comment',c.count_comment) ORDER BY c.chapter_number)
          FROM public.chapters c WHERE c.novel_id=n.novel_id),'[]'::jsonb) AS chapters
        FROM public.novels n WHERE n.author_id=${actorId} ORDER BY n.updated_at DESC,n.novel_id`;
    },
    async chapters(novelId) {
      return (await getClient()).$queryRawUnsafe(`SELECT ${chapterFields} FROM public.chapters WHERE novel_id=$1 ORDER BY chapter_number`,novelId);
    },
    async genres(novelId) {
      return (await getClient()).$queryRaw`SELECT g.genre_id,g.name FROM public.novel_genres ng JOIN public.genres g USING(genre_id) WHERE ng.novel_id=${novelId} ORDER BY g.genre_id`;
    },
    async chapter(novelId,chapterId) {
      const rows=await (await getClient()).$queryRaw`SELECT chapter_id,chapter_number,title,status,content FROM public.chapters WHERE novel_id=${novelId} AND chapter_id=${chapterId}`;
      return rows[0]??null;
    },
    async statistics(novelId,firstDay,actorId) {
      const db=await getClient();
      const [chapters,stats,daily,[{readers}]]=await Promise.all([
        db.$queryRawUnsafe(`SELECT ${chapterFields} FROM public.chapters WHERE novel_id=$1 AND status='published' ORDER BY chapter_number LIMIT 30`,novelId),
        db.$queryRaw`SELECT view,under_eighteen,eighteen_to_thirty_five,over_thirty_five,age_unknown,male,female,gender_other FROM public.interact_novel WHERE novel_id=${novelId}`,
        db.$queryRaw`SELECT to_char(day,'YYYY-MM-DD') AS day,count_view,count_like FROM public.interact_novel_day WHERE novel_id=${novelId} AND day>=${firstDay}::date`,
        libraryPrivacy ? db.$transaction(async tx => {
          await setActorContext(tx,actorId);
          return tx.$queryRaw`SELECT public.novely_be05_reader_count(${novelId}::integer) AS readers`;
        }) : db.$queryRaw`SELECT count(*)::int AS readers FROM public.reading_progress WHERE novel_id=${novelId}`,
      ]);
      const comments=await db.$queryRaw`SELECT created_at FROM public.comments WHERE chapter_id IN
        (SELECT chapter_id FROM public.chapters WHERE novel_id=${novelId} AND status='published' ORDER BY chapter_number LIMIT 30)
        AND created_at>=${firstDay}::date AND deleted_at IS NULL`;
      return {chapters,stats:stats[0]??{},daily,readers,comments};
    },
  };
}
