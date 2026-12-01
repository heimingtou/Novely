// All SQL identifiers/fragments are internal constants. Caller data is always bound.
const query = (tx, sql, ...args) => tx.$queryRawUnsafe(sql, ...args);
export const versionSQL = "to_char(p.last_read_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const position = `p.chapter_id,p.progress_percent,p.scroll_position,${versionSQL} AS version,
 c.chapter_number,(c.status='published' AND n.published) AS resumable`;
const summary = `n.novel_id,n.slug,n.title,n.cover_url,n.published,n.count_chapter,
 u.user_id AS author_id,u.username AS author_name,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.genre_id,'name',g.name,'slug',g.slug) ORDER BY g.genre_id)
 FROM public.novel_genres ng JOIN public.genres g USING(genre_id) WHERE ng.novel_id=n.novel_id),'[]'::jsonb) AS genres`;
export const libraryRepository = {
  async actor(tx, id) { return (await query(tx, "SELECT user_id FROM public.users WHERE user_id=$1 FOR UPDATE", id))[0]; },
  async novel(tx, id) {
    // Reader cannot row-lock another author's novel under its UPDATE RLS.
    // Shared protocol with Writer; transaction-scoped, never session-scoped.
    await query(tx, "SELECT pg_advisory_xact_lock(505,$1)::text AS locked", id);
    return (await query(tx, "SELECT novel_id FROM public.novels WHERE novel_id=$1 AND published", id))[0];
  },
  async chapter(tx, novelId, chapterId) { return (await query(tx, "SELECT chapter_id FROM public.chapters WHERE chapter_id=$1 AND novel_id=$2 AND status='published'", chapterId, novelId))[0]; },
  async shelf(tx, actor, id) {
    return (await query(tx, `SELECT ${summary},b.reading_status,b.saved_at,b.updated_at
      FROM public.bookshelves b JOIN public.novels n USING(novel_id) JOIN public.users u ON u.user_id=n.author_id
      WHERE b.user_id=$1 AND b.novel_id=$2 AND n.published`, actor, id))[0];
  },
  async list(tx, actor, input, shelf) {
    const table = shelf ? "bookshelves" : "reading_progress", alias = shelf ? "b" : "p";
    const where = `${alias}.user_id=$1 AND n.published AND ($2='' OR n.title ILIKE '%'||$2||'%' OR u.username ILIKE '%'||$2||'%')`
      + (shelf ? " AND ($3::text IS NULL OR ($3='unknown' AND b.reading_status IS NULL) OR b.reading_status=$3)" : "");
    const args = [actor, input.q.replace(/[\\%_]/g, "\\$&"), ...(shelf ? [input.readingStatus ?? null] : [])];
    const joins = `FROM public.${table} ${alias} JOIN public.novels n USING(novel_id) JOIN public.users u ON u.user_id=n.author_id`
      + (shelf ? "" : " LEFT JOIN public.chapters c ON c.chapter_id=p.chapter_id AND c.novel_id=p.novel_id");
    const total = (await query(tx, `SELECT count(*)::int AS total ${joins} WHERE ${where}`, ...args))[0].total;
    const rows = await query(tx, `SELECT ${summary},${shelf ? "b.reading_status,b.saved_at,b.updated_at" : position}
      ${joins} WHERE ${where} ORDER BY ${alias}.${shelf ? "updated_at" : "last_read_at"} DESC,n.novel_id DESC
      LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, ...args, input.limit, (input.page - 1) * input.limit);
    return { rows, total };
  },
  async save(tx, actor, id, status) {
    await tx.$executeRawUnsafe(`INSERT INTO public.bookshelves(user_id,novel_id,reading_status) VALUES($1,$2,$3)
      ON CONFLICT(user_id,novel_id) DO UPDATE SET reading_status=CASE WHEN $4 THEN EXCLUDED.reading_status ELSE bookshelves.reading_status END,
      updated_at=clock_timestamp() WHERE $4 AND bookshelves.reading_status IS DISTINCT FROM EXCLUDED.reading_status`, actor, id, status === undefined ? "plan_to_read" : status, status !== undefined);
  },
  async status(tx, actor, id, status) { return tx.$executeRawUnsafe(`UPDATE public.bookshelves SET reading_status=$3,
    updated_at=clock_timestamp() WHERE user_id=$1 AND novel_id=$2 AND reading_status IS DISTINCT FROM $3`, actor, id, status); },
  async removeShelf(tx, actor, id) { await tx.$executeRawUnsafe("DELETE FROM public.bookshelves WHERE user_id=$1 AND novel_id=$2", actor, id); },
  async progress(tx, actor, id) {
    return (await query(tx, `SELECT n.novel_id,n.slug,${position} FROM public.reading_progress p JOIN public.novels n USING(novel_id)
      LEFT JOIN public.chapters c ON c.chapter_id=p.chapter_id AND c.novel_id=p.novel_id
      WHERE p.user_id=$1 AND p.novel_id=$2 AND n.published`, actor, id))[0];
  },
  async current(tx, actor, id) { return (await query(tx, `SELECT ${versionSQL} AS version FROM public.reading_progress p WHERE user_id=$1 AND novel_id=$2 FOR UPDATE`, actor, id))[0]; },
  async writeProgress(tx, actor, id, input, exists) {
    if (!exists) return tx.$executeRawUnsafe(`INSERT INTO public.reading_progress(user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at)
      VALUES($1,$2,$3,$4,$5,clock_timestamp())`, actor, id, input.chapterId, input.progress, input.scrollPosition);
    return tx.$executeRawUnsafe(`UPDATE public.reading_progress SET chapter_id=$3,progress_percent=$4,scroll_position=$5,
      last_read_at=GREATEST(clock_timestamp(),last_read_at+interval '1 microsecond') WHERE user_id=$1 AND novel_id=$2`, actor, id, input.chapterId, input.progress, input.scrollPosition);
  },
  async removeProgress(tx, actor, id) { return tx.$executeRawUnsafe("DELETE FROM public.reading_progress WHERE user_id=$1 AND novel_id=$2", actor, id); },
  async clear(tx, actor) { return tx.$executeRawUnsafe("DELETE FROM public.reading_progress WHERE user_id=$1", actor); },
};
