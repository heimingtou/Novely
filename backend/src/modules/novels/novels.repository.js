import { getPrisma } from "../../database/prisma.js";

// Static SQL/allowlisted fragments only. Every caller value is a bind parameter.
// Transition's legacy count_like is intentionally absent from the Prisma model.
const fields = `n.novel_id,n.title,n.slug,n.description,n.cover_url,n.status,n.vip,n.upper18,
 n.count_chapter,n.count_like,n.last_chapter_at,n.created_at,n.updated_at,
 (SELECT jsonb_build_object('user_id',u.user_id,'username',u.username,'profile',
   (SELECT jsonb_build_object('avatar',p.avatar) FROM public.profiles p WHERE p.user_id=u.user_id))
   FROM public.users u WHERE u.user_id=n.author_id) AS author,
 (SELECT jsonb_build_object('view',s.view::text) FROM public.interact_novel s WHERE s.novel_id=n.novel_id) AS interact_novel`;
const genres = (filtered = false) => `COALESCE((SELECT jsonb_agg(jsonb_build_object('genre_id',g.genre_id,'name',g.name,'slug',g.slug) ORDER BY g.genre_id)
 FROM public.novel_genres ng JOIN public.genres g USING(genre_id) WHERE ng.novel_id=n.novel_id${filtered ? " AND ($2::text IS NULL OR g.slug=$2)" : ""}),'[]'::jsonb) AS genres`;
const filter = `n.published=true AND ($1::text IS NULL OR n.status=$1)
 AND ($2::text IS NULL OR EXISTS(SELECT FROM public.novel_genres ng JOIN public.genres g USING(genre_id) WHERE ng.novel_id=n.novel_id AND g.slug=$2))
 AND (($3::text IS NULL AND $4::text IS NULL) OR n.title ILIKE '%'||$3||'%' OR n.slug ILIKE '%'||$4||'%')
 AND ($5::int[] IS NULL OR n.author_id=ANY($5))`;
const orders = { latest: "n.last_chapter_at DESC NULLS LAST", newest: "n.created_at DESC NULLS LAST",
  popular: "n.count_like DESC NULLS LAST", title: "n.title ASC NULLS LAST" };
export const summaryFields = "chapter_id,chapter_number,title,word_count,count_view,count_like,count_comment,published_at";

export function createNovelsRepository({ getClient = getPrisma, libraryPrivacy = false } = {}) {
  return {
    async genres() { return (await getClient()).$queryRaw`SELECT genre_id,name,slug FROM public.genres ORDER BY name,genre_id`; },
    async list(input) {
      const db = await getClient();
      // Main's author fallback is limited to 20 public usernames; no private fields.
      const authors = input.authorQuery ? await db.$queryRawUnsafe(`SELECT user_id,username FROM public.users
        WHERE username ILIKE $1 ORDER BY username LIMIT 20`, '%' + input.authorQuery.split('-').filter(Boolean).join('%') + '%') : undefined;
      const args = [input.status, input.genre, input.q, input.slugQuery ?? null, authors?.map(author => author.user_id) ?? null];
      const [items, [{ total }]] = await Promise.all([
        db.$queryRawUnsafe(`SELECT ${fields},${genres(true)} FROM public.novels n WHERE ${filter}
          ORDER BY ${orders[input.sort] ?? orders.latest},n.novel_id ASC LIMIT $6 OFFSET $7`, ...args, input.limit, input.skip),
        db.$queryRawUnsafe(`SELECT count(*)::int AS total FROM public.novels n WHERE ${filter}`, ...args),
      ]);
      return { items, total, ...(authors ? { authors } : {}) };
    },
    async novel(locator) {
      const rows = await (await getClient()).$queryRawUnsafe(`SELECT ${fields},${genres()} FROM public.novels n
        WHERE n.published=true AND (($1::int IS NOT NULL AND n.novel_id=$1) OR ($2::text IS NOT NULL AND n.slug=$2))`, locator.id, locator.slug);
      return rows[0] ?? null;
    },
    async home() {
      return (await getClient()).$queryRawUnsafe(`SELECT ${fields},${genres()},
        COALESCE((SELECT jsonb_agg(jsonb_build_object('rating',r.rating) ORDER BY r.review_id) FROM public.reviews r WHERE r.novel_id=n.novel_id),'[]'::jsonb) AS reviews,
        ${libraryPrivacy ? "public.novely_be05_bookshelf_count(n.novel_id)" : "(SELECT count(*)::int FROM public.bookshelves b WHERE b.novel_id=n.novel_id)"} AS bookshelf_count
        FROM public.novels n WHERE n.published=true ORDER BY n.last_chapter_at DESC NULLS LAST,n.novel_id ASC LIMIT 300`);
    },
    async chapters(novelId) {
      return (await getClient()).$queryRawUnsafe(`SELECT ${summaryFields} FROM public.chapters WHERE novel_id=$1 AND status='published' ORDER BY chapter_number`, novelId);
    },
    async ratings(novelId) {
      return (await getClient()).$queryRaw`SELECT rating FROM public.reviews WHERE novel_id=${novelId}`;
    },
    async chapter(novelId, chapterNumber) {
      const rows = await (await getClient()).$queryRawUnsafe(`SELECT ${summaryFields},content,
        (SELECT max(chapter_number) FROM public.chapters WHERE novel_id=$1 AND status='published' AND chapter_number<$2) AS prev_chapter,
        (SELECT min(chapter_number) FROM public.chapters WHERE novel_id=$1 AND status='published' AND chapter_number>$2) AS next_chapter
        FROM public.chapters WHERE novel_id=$1 AND chapter_number=$2 AND status='published'`, novelId, chapterNumber);
      return rows[0] ?? null;
    },
  };
}
