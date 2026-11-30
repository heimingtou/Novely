-- BE04.6 controlled recovery FRAGMENT. Executor MUST re-attest Staging/TLS and
-- compare reviewed fingerprints before BEGIN. No COMMIT, DROP OWNED or role deletion.
-- Exact net-new delta over fresh BE03 receipt: 74 column privileges.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$ BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' OR current_setting('server_version_num')::integer/10000<>17
 OR NULLIF(current_setting('supabase.project_ref',true),'') IS DISTINCT FROM NULL
   AND current_setting('supabase.project_ref',true)<>'bcttdqldlvqtmepxhxwz' THEN
  RAISE EXCEPTION 'STOP: expected reviewed Staging PG17 target';
 END IF;
 IF (SELECT encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex') FROM pg_proc WHERE oid='public.novely_be04_create_novel(text,text,text,text,text)'::regprocedure) IS DISTINCT FROM '19cbade8eed5b44e451b5d6675afc4d5ad9155beedaf8cab95c140eff5c22252' THEN
  RAISE EXCEPTION 'STOP: unexpected function; do not recover another change';
 END IF;
END $guard$;
DROP POLICY "be04_descendant_delete" ON public."bookshelves";
DROP POLICY "be04_read" ON public."bookshelves";
DROP POLICY "be04_contents_insert" ON public."chapter_contents";
DROP POLICY "be04_contents_read" ON public."chapter_contents";
DROP POLICY "be04_contents_update" ON public."chapter_contents";
DROP POLICY "be04_descendant_delete" ON public."chapter_contents";
DROP POLICY "be04_chapter_likes_read" ON public."chapter_likes";
DROP POLICY "be04_descendant_delete" ON public."chapter_likes";
DROP POLICY "be04_chapters_delete" ON public."chapters";
DROP POLICY "be04_chapters_insert" ON public."chapters";
DROP POLICY "be04_chapters_update" ON public."chapters";
DROP POLICY "be04_read" ON public."chapters";
DROP POLICY "be04_descendant_delete" ON public."comments";
DROP POLICY "be04_read" ON public."comments";
DROP POLICY "be04_read" ON public."genres";
DROP POLICY "be04_descendant_delete" ON public."interact_novel";
DROP POLICY "be04_read" ON public."interact_novel";
DROP POLICY "be04_descendant_delete" ON public."interact_novel_day";
DROP POLICY "be04_read" ON public."interact_novel_day";
DROP POLICY "be04_genres_delete" ON public."novel_genres";
DROP POLICY "be04_genres_insert" ON public."novel_genres";
DROP POLICY "be04_read" ON public."novel_genres";
DROP POLICY "be04_descendant_delete" ON public."novel_likes";
DROP POLICY "be04_novel_likes_read" ON public."novel_likes";
DROP POLICY "be04_novels_delete" ON public."novels";
DROP POLICY "be04_novels_update" ON public."novels";
DROP POLICY "be04_descendant_delete" ON public."reading_progress";
DROP POLICY "be04_progress_null" ON public."reading_progress";
DROP POLICY "be04_read" ON public."reading_progress";
DROP POLICY "be04_descendant_delete" ON public."reviews";
DROP FUNCTION public.novely_be04_create_novel(text,text,text,text,text);
REVOKE SELECT("novel_id") ON public."bookshelves" FROM "novely_auth_staging";
REVOKE INSERT("chapter_id","content") ON public."chapter_contents" FROM "novely_auth_staging";
REVOKE SELECT("chapter_id","content") ON public."chapter_contents" FROM "novely_auth_staging";
REVOKE UPDATE("content") ON public."chapter_contents" FROM "novely_auth_staging";
REVOKE SELECT("chapter_id") ON public."chapter_likes" FROM "novely_auth_staging";
REVOKE SELECT("chapter_id","chapter_number","content","count_comment","count_like","count_view","novel_id","published_at","status","title","word_count") ON public."chapters" FROM "novely_auth_staging";
REVOKE INSERT("chapter_number","content","novel_id","published_at","status","title","word_count") ON public."chapters" FROM "novely_auth_staging";
REVOKE UPDATE("content","count_comment","count_like","published_at","status","title","updated_at","word_count") ON public."chapters" FROM "novely_auth_staging";
REVOKE SELECT("chapter_id","created_at","deleted_at") ON public."comments" FROM "novely_auth_staging";
REVOKE SELECT("genre_id","name","slug") ON public."genres" FROM "novely_auth_staging";
REVOKE SELECT("age_unknown","eighteen_to_thirty_five","female","gender_other","male","novel_id","over_thirty_five","under_eighteen","view") ON public."interact_novel" FROM "novely_auth_staging";
REVOKE SELECT("count_like","count_view","day","novel_id") ON public."interact_novel_day" FROM "novely_auth_staging";
REVOKE INSERT("genre_id","novel_id") ON public."novel_genres" FROM "novely_auth_staging";
REVOKE SELECT("genre_id","novel_id") ON public."novel_genres" FROM "novely_auth_staging";
REVOKE SELECT("novel_id") ON public."novel_likes" FROM "novely_auth_staging";
REVOKE UPDATE("count_chapter","count_like","cover_url","description","last_chapter_at","published","slug","status","title","updated_at") ON public."novels" FROM "novely_auth_staging";
REVOKE SELECT("count_like","created_at","upper18","vip") ON public."novels" FROM "novely_auth_staging";
REVOKE SELECT("chapter_id","novel_id") ON public."reading_progress" FROM "novely_auth_staging";
REVOKE UPDATE("chapter_id") ON public."reading_progress" FROM "novely_auth_staging";
REVOKE DELETE ON public."bookshelves" FROM "novely_auth_staging";
REVOKE DELETE ON public."chapter_contents" FROM "novely_auth_staging";
REVOKE DELETE ON public."chapter_likes" FROM "novely_auth_staging";
REVOKE DELETE ON public."chapters" FROM "novely_auth_staging";
REVOKE DELETE ON public."comments" FROM "novely_auth_staging";
REVOKE DELETE ON public."interact_novel" FROM "novely_auth_staging";
REVOKE DELETE ON public."interact_novel_day" FROM "novely_auth_staging";
REVOKE DELETE ON public."novel_genres" FROM "novely_auth_staging";
REVOKE DELETE ON public."novel_likes" FROM "novely_auth_staging";
REVOKE DELETE ON public."novels" FROM "novely_auth_staging";
REVOKE DELETE ON public."reading_progress" FROM "novely_auth_staging";
REVOKE DELETE ON public."reviews" FROM "novely_auth_staging";
