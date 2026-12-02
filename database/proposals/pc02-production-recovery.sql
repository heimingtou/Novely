-- PC02.2 RECOVERY PROPOSAL ONLY. Executor owns transaction and target/TLS gate.
-- Stop ONLY the new runtime; preserve the existing Next/Production website.
-- REQUIRE exact candidate admission/security inventory and reviewed recovery receipt
-- BEFORE this script. If drift is unexplained, leave new traffic stopped; do not
-- broaden recovery. New role must own nothing and have no unexpected dependencies.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='15s';
SET LOCAL timezone='UTC';
SET LOCAL search_path=pg_catalog,public,pg_temp;
DO $pc02_recovery$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
  OR current_setting('server_version_num')::integer<>170012
  OR current_setting('novely.pc02_3_project',true) IS DISTINCT FROM 'sctbtzvlzrhrhqveceln'
  OR (NULLIF(current_setting('supabase.project_ref',true),'') IS NOT NULL
    AND current_setting('supabase.project_ref',true)<>'sctbtzvlzrhrhqveceln')
  OR current_setting('novely.pc02_3_recovery_reviewed',true) IS DISTINCT FROM 'exact-net-new-inverse'
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='novely_runtime_prod')
  OR (SELECT count(*) FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='novely_runtime_prod'))<>1
  OR EXISTS(SELECT FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
    JOIN pg_roles member_role ON member_role.oid=m.member JOIN pg_roles grantor ON grantor.oid=m.grantor
    WHERE (parent.rolname='novely_runtime_prod' OR member_role.rolname='novely_runtime_prod')
      AND NOT (parent.rolname='novely_runtime_prod' AND member_role.rolname='postgres'
       AND grantor.rolname='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)) THEN
  RAISE EXCEPTION 'STOP: reviewed target/candidate recovery receipt required'; END IF;
END $pc02_recovery$;
ALTER ROLE novely_runtime_prod NOLOGIN;

DROP POLICY "pc02_be05_delete" ON public."bookshelves";
DROP POLICY "pc02_be05_insert" ON public."bookshelves";
DROP POLICY "pc02_be05_read" ON public."bookshelves";
DROP POLICY "pc02_be05_update" ON public."bookshelves";
DROP POLICY "pc02_be04_contents_insert" ON public."chapter_contents";
DROP POLICY "pc02_be04_contents_read" ON public."chapter_contents";
DROP POLICY "pc02_be04_contents_update" ON public."chapter_contents";
DROP POLICY "pc02_be04_descendant_delete" ON public."chapter_contents";
DROP POLICY "pc02_be04_chapter_likes_read" ON public."chapter_likes";
DROP POLICY "pc02_be04_descendant_delete" ON public."chapter_likes";
DROP POLICY "pc02_be04_chapters_delete" ON public."chapters";
DROP POLICY "pc02_be04_chapters_insert" ON public."chapters";
DROP POLICY "pc02_be04_chapters_update" ON public."chapters";
DROP POLICY "pc02_be04_read" ON public."chapters";
DROP POLICY "pc02_be04_descendant_delete" ON public."comments";
DROP POLICY "pc02_be04_read" ON public."comments";
DROP POLICY "pc02_prod_follows_delete" ON public."follows";
DROP POLICY "pc02_prod_follows_insert" ON public."follows";
DROP POLICY "pc02_prod_follows_read" ON public."follows";
DROP POLICY "pc02_be04_read" ON public."genres";
DROP POLICY "pc02_be04_descendant_delete" ON public."interact_novel";
DROP POLICY "pc02_be04_read" ON public."interact_novel";
DROP POLICY "pc02_be04_descendant_delete" ON public."interact_novel_day";
DROP POLICY "pc02_be04_read" ON public."interact_novel_day";
DROP POLICY "pc02_be04_genres_delete" ON public."novel_genres";
DROP POLICY "pc02_be04_genres_insert" ON public."novel_genres";
DROP POLICY "pc02_be04_read" ON public."novel_genres";
DROP POLICY "pc02_be04_descendant_delete" ON public."novel_likes";
DROP POLICY "pc02_be04_novel_likes_read" ON public."novel_likes";
DROP POLICY "pc02_be04_novels_delete" ON public."novels";
DROP POLICY "pc02_be04_novels_update" ON public."novels";
DROP POLICY "pc02_prod_novels_read" ON public."novels";
DROP POLICY "pc02_prod_profiles_insert" ON public."profiles";
DROP POLICY "pc02_prod_profiles_read" ON public."profiles";
DROP POLICY "pc02_prod_profiles_update" ON public."profiles";
DROP POLICY "pc02_be05_delete" ON public."reading_progress";
DROP POLICY "pc02_be05_insert" ON public."reading_progress";
DROP POLICY "pc02_be05_read" ON public."reading_progress";
DROP POLICY "pc02_be05_update" ON public."reading_progress";
DROP POLICY "pc02_be04_descendant_delete" ON public."reviews";
DROP POLICY "pc02_prod_reviews_read" ON public."reviews";
DROP POLICY "pc02_prod_users_read" ON public."users";
DROP POLICY "pc02_prod_users_register" ON public."users";
DROP POLICY "pc02_prod_users_update" ON public."users";
DROP FUNCTION public.novely_be04_create_novel(text,text,text,text,text);
DROP FUNCTION public.novely_be05_bookshelf_count(integer);
DROP FUNCTION public.novely_be05_reader_count(integer);
DROP FUNCTION public.novely_be06_comments(text,bigint,text,bigint,integer,integer);
DROP FUNCTION public.novely_be06_like(text,integer,text);
DROP FUNCTION public.novely_be06_reviews(text,integer,integer,text,integer,integer);
DROP FUNCTION public.novely_be06_view(integer);
REVOKE SELECT("novel_id","reading_status","saved_at","updated_at","user_id") ON public."bookshelves" FROM novely_runtime_prod;
REVOKE INSERT("novel_id","reading_status","user_id") ON public."bookshelves" FROM novely_runtime_prod;
REVOKE UPDATE("reading_status","updated_at") ON public."bookshelves" FROM novely_runtime_prod;
REVOKE INSERT("chapter_id","content") ON public."chapter_contents" FROM novely_runtime_prod;
REVOKE SELECT("chapter_id","content") ON public."chapter_contents" FROM novely_runtime_prod;
REVOKE UPDATE("content") ON public."chapter_contents" FROM novely_runtime_prod;
REVOKE SELECT("chapter_id") ON public."chapter_likes" FROM novely_runtime_prod;
REVOKE SELECT("chapter_id","chapter_number","content","count_comment","count_like","count_view","novel_id","published_at","status","title","word_count") ON public."chapters" FROM novely_runtime_prod;
REVOKE INSERT("chapter_number","content","novel_id","published_at","status","title","word_count") ON public."chapters" FROM novely_runtime_prod;
REVOKE UPDATE("content","count_comment","count_like","published_at","status","title","updated_at","word_count") ON public."chapters" FROM novely_runtime_prod;
REVOKE SELECT("chapter_id","created_at","deleted_at") ON public."comments" FROM novely_runtime_prod;
REVOKE INSERT("created_at","follow_id","follower_id") ON public."follows" FROM novely_runtime_prod;
REVOKE SELECT("created_at","follow_id","follower_id") ON public."follows" FROM novely_runtime_prod;
REVOKE SELECT("genre_id","name","slug") ON public."genres" FROM novely_runtime_prod;
REVOKE SELECT("age_unknown","eighteen_to_thirty_five","female","gender_other","male","novel_id","over_thirty_five","under_eighteen","view") ON public."interact_novel" FROM novely_runtime_prod;
REVOKE SELECT("count_like","count_view","day","novel_id") ON public."interact_novel_day" FROM novely_runtime_prod;
REVOKE INSERT("genre_id","novel_id") ON public."novel_genres" FROM novely_runtime_prod;
REVOKE SELECT("genre_id","novel_id") ON public."novel_genres" FROM novely_runtime_prod;
REVOKE SELECT("novel_id") ON public."novel_likes" FROM novely_runtime_prod;
REVOKE SELECT("author_id","count_chapter","count_like","cover_url","created_at","description","last_chapter_at","novel_id","published","slug","status","title","updated_at","upper18","vip") ON public."novels" FROM novely_runtime_prod;
REVOKE UPDATE("count_chapter","count_like","cover_url","description","last_chapter_at","published","slug","status","title","updated_at") ON public."novels" FROM novely_runtime_prod;
REVOKE INSERT("avatar","bio","birthday","fb_link","gender","phone_number","user_id") ON public."profiles" FROM novely_runtime_prod;
REVOKE SELECT("avatar","bio","birthday","fb_link","gender","phone_number","user_id") ON public."profiles" FROM novely_runtime_prod;
REVOKE UPDATE("avatar","bio","birthday","fb_link","gender","phone_number") ON public."profiles" FROM novely_runtime_prod;
REVOKE SELECT("chapter_id","last_read_at","novel_id","progress_percent","scroll_position","user_id") ON public."reading_progress" FROM novely_runtime_prod;
REVOKE UPDATE("chapter_id","last_read_at","progress_percent","scroll_position") ON public."reading_progress" FROM novely_runtime_prod;
REVOKE INSERT("chapter_id","last_read_at","novel_id","progress_percent","scroll_position","user_id") ON public."reading_progress" FROM novely_runtime_prod;
REVOKE SELECT("content","created_at","novel_id","rating","review_id","user_id") ON public."reviews" FROM novely_runtime_prod;
REVOKE SELECT("count_follower","count_following","created_at","email","level","password_hash","role","user_id","username") ON public."users" FROM novely_runtime_prod;
REVOKE UPDATE("count_follower","count_following","email","updated_at","username") ON public."users" FROM novely_runtime_prod;
REVOKE INSERT("email","password_hash","username") ON public."users" FROM novely_runtime_prod;
REVOKE DELETE ON public."bookshelves",public."chapter_contents",public."chapter_likes",public."chapters",public."comments",public."follows",public."interact_novel",public."interact_novel_day",public."novel_genres",public."novel_likes",public."novels",public."reading_progress",public."reviews" FROM novely_runtime_prod;
REVOKE USAGE ON SCHEMA public FROM novely_runtime_prod;
REVOKE CONNECT ON DATABASE postgres FROM novely_runtime_prod;
ALTER ROLE novely_runtime_prod IN DATABASE postgres RESET ALL;
DROP ROLE novely_runtime_prod;
-- Verify exact baseline preservation and data receipts before executor decides COMMIT.
