-- PC02.2 PROPOSAL ONLY. No cloud execution or activation approval.
-- External executor must pin TLS/CA/Session Pooler/postgres.sctbtzvlzrhrhqveceln.
-- Marker GUCs are interlocks, not project-identity proof. BEGIN/verification/ROLLBACK
-- are owned by PC02.3 executor. A separately reviewed baseline replaces the token
-- below; never substitute an unreviewed hash read from the target itself.
-- No LOGIN/password/COMMIT; new role remains NOLOGIN pending independent audit.
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='15s';
SET LOCAL timezone='UTC';
SET LOCAL search_path=pg_catalog,public,pg_temp;
DO $pc02_target$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
  OR current_setting('server_version_num')::integer<>170012
  OR current_setting('novely.pc02_3_project',true) IS DISTINCT FROM 'sctbtzvlzrhrhqveceln'
  OR (NULLIF(current_setting('supabase.project_ref',true),'') IS NOT NULL
   AND current_setting('supabase.project_ref',true)<>'sctbtzvlzrhrhqveceln') THEN
  RAISE EXCEPTION 'STOP: reviewed Production target required'; END IF;
 IF '__REVIEWED_PRESERVED_SECURITY_SHA256__' !~ '^[a-f0-9]{64}$'
  OR current_setting('novely.pc02_3_verified_baseline',true) IS DISTINCT FROM '__REVIEWED_PRESERVED_SECURITY_SHA256__' THEN
  RAISE EXCEPTION 'STOP: independently reviewed baseline and fresh preflight receipt required'; END IF;
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='novely_runtime_prod')
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='novely_backend')
  OR (SELECT count(*) FROM pg_tables WHERE schemaname='public')<>21
  OR (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace)<>8
  OR (SELECT count(*) FROM pg_policies WHERE schemaname='public')<>1
  OR NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='public' AND tablename='genres'
   AND policyname='novely_backend_genres_select' AND roles::text[]=ARRAY['novely_backend'] AND cmd='SELECT' AND qual='true')
  OR EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') AND NOT relrowsecurity)
  OR NOT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='genres'
   AND column_name='description' AND data_type='text' AND is_nullable='YES' AND column_default IS NULL)
  OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'novely_be0%') THEN
  RAISE EXCEPTION 'STOP: Production baseline drift; do not repair'; END IF;
END $pc02_target$;
CREATE ROLE novely_runtime_prod NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
 NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
GRANT CONNECT ON DATABASE postgres TO novely_runtime_prod;
GRANT USAGE ON SCHEMA public TO novely_runtime_prod;
ALTER ROLE novely_runtime_prod IN DATABASE postgres SET timezone='UTC';
ALTER ROLE novely_runtime_prod IN DATABASE postgres SET search_path=pg_catalog,public,pg_temp;
ALTER ROLE novely_runtime_prod IN DATABASE postgres SET statement_timeout='15s';
ALTER ROLE novely_runtime_prod IN DATABASE postgres SET default_transaction_read_only=off;

GRANT SELECT("novel_id","reading_status","saved_at","updated_at","user_id") ON public."bookshelves" TO novely_runtime_prod;
GRANT INSERT("novel_id","reading_status","user_id") ON public."bookshelves" TO novely_runtime_prod;
GRANT UPDATE("reading_status","updated_at") ON public."bookshelves" TO novely_runtime_prod;
GRANT INSERT("chapter_id","content") ON public."chapter_contents" TO novely_runtime_prod;
GRANT SELECT("chapter_id","content") ON public."chapter_contents" TO novely_runtime_prod;
GRANT UPDATE("content") ON public."chapter_contents" TO novely_runtime_prod;
GRANT SELECT("chapter_id") ON public."chapter_likes" TO novely_runtime_prod;
GRANT SELECT("chapter_id","chapter_number","content","count_comment","count_like","count_view","novel_id","published_at","status","title","word_count") ON public."chapters" TO novely_runtime_prod;
GRANT INSERT("chapter_number","content","novel_id","published_at","status","title","word_count") ON public."chapters" TO novely_runtime_prod;
GRANT UPDATE("content","count_comment","count_like","published_at","status","title","updated_at","word_count") ON public."chapters" TO novely_runtime_prod;
GRANT SELECT("chapter_id","created_at","deleted_at") ON public."comments" TO novely_runtime_prod;
GRANT INSERT("created_at","follow_id","follower_id") ON public."follows" TO novely_runtime_prod;
GRANT SELECT("created_at","follow_id","follower_id") ON public."follows" TO novely_runtime_prod;
GRANT SELECT("genre_id","name","slug") ON public."genres" TO novely_runtime_prod;
GRANT SELECT("age_unknown","eighteen_to_thirty_five","female","gender_other","male","novel_id","over_thirty_five","under_eighteen","view") ON public."interact_novel" TO novely_runtime_prod;
GRANT SELECT("count_like","count_view","day","novel_id") ON public."interact_novel_day" TO novely_runtime_prod;
GRANT INSERT("genre_id","novel_id") ON public."novel_genres" TO novely_runtime_prod;
GRANT SELECT("genre_id","novel_id") ON public."novel_genres" TO novely_runtime_prod;
GRANT SELECT("novel_id") ON public."novel_likes" TO novely_runtime_prod;
GRANT SELECT("author_id","count_chapter","count_like","cover_url","created_at","description","last_chapter_at","novel_id","published","slug","status","title","updated_at","upper18","vip") ON public."novels" TO novely_runtime_prod;
GRANT UPDATE("count_chapter","count_like","cover_url","description","last_chapter_at","published","slug","status","title","updated_at") ON public."novels" TO novely_runtime_prod;
GRANT INSERT("avatar","bio","birthday","fb_link","gender","phone_number","user_id") ON public."profiles" TO novely_runtime_prod;
GRANT SELECT("avatar","bio","birthday","fb_link","gender","phone_number","user_id") ON public."profiles" TO novely_runtime_prod;
GRANT UPDATE("avatar","bio","birthday","fb_link","gender","phone_number") ON public."profiles" TO novely_runtime_prod;
GRANT SELECT("chapter_id","last_read_at","novel_id","progress_percent","scroll_position","user_id") ON public."reading_progress" TO novely_runtime_prod;
GRANT UPDATE("chapter_id","last_read_at","progress_percent","scroll_position") ON public."reading_progress" TO novely_runtime_prod;
GRANT INSERT("chapter_id","last_read_at","novel_id","progress_percent","scroll_position","user_id") ON public."reading_progress" TO novely_runtime_prod;
GRANT SELECT("content","created_at","novel_id","rating","review_id","user_id") ON public."reviews" TO novely_runtime_prod;
GRANT SELECT("count_follower","count_following","created_at","email","level","password_hash","role","user_id","username") ON public."users" TO novely_runtime_prod;
GRANT UPDATE("count_follower","count_following","email","updated_at","username") ON public."users" TO novely_runtime_prod;
GRANT INSERT("email","password_hash","username") ON public."users" TO novely_runtime_prod;
GRANT DELETE ON public."bookshelves",public."chapter_contents",public."chapter_likes",public."chapters",public."comments",public."follows",public."interact_novel",public."interact_novel_day",public."novel_genres",public."novel_likes",public."novels",public."reading_progress",public."reviews" TO novely_runtime_prod;
CREATE POLICY "pc02_be05_delete" ON public."bookshelves" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_be05_insert" ON public."bookshelves" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK(((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND (EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = bookshelves.novel_id) AND n.published)))));
CREATE POLICY "pc02_be05_read" ON public."bookshelves" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_be05_update" ON public."bookshelves" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer)) WITH CHECK(((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND (EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = bookshelves.novel_id) AND n.published)))));
CREATE POLICY "pc02_be04_contents_insert" ON public."chapter_contents" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK(((pg_trigger_depth() > 0) AND (EXISTS ( SELECT
   FROM (chapters c
     JOIN novels n USING (novel_id))
  WHERE ((c.chapter_id = chapter_contents.chapter_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text))))))))));
CREATE POLICY "pc02_be04_contents_read" ON public."chapter_contents" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_contents_update" ON public."chapter_contents" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING(((pg_trigger_depth() > 0) AND (EXISTS ( SELECT
   FROM (chapters c
     JOIN novels n USING (novel_id))
  WHERE ((c.chapter_id = chapter_contents.chapter_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text))))))))));
CREATE POLICY "pc02_be04_descendant_delete" ON public."chapter_contents" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM (chapters c
     JOIN novels n USING (novel_id))
  WHERE ((c.chapter_id = chapter_contents.chapter_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_chapter_likes_read" ON public."chapter_likes" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_descendant_delete" ON public."chapter_likes" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM (chapters c
     JOIN novels n USING (novel_id))
  WHERE ((c.chapter_id = chapter_likes.chapter_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_chapters_delete" ON public."chapters" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = chapters.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_chapters_insert" ON public."chapters" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK(((count_view = 0) AND (count_like = 0) AND (count_comment = 0) AND (EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = chapters.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text))))))))));
CREATE POLICY "pc02_be04_chapters_update" ON public."chapters" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = chapters.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text))))))))) WITH CHECK(((pg_trigger_depth() > 0) OR ((count_like = ( SELECT c.count_like
   FROM chapters c
  WHERE (c.chapter_id = chapters.chapter_id))) AND (count_comment = ( SELECT c.count_comment
   FROM chapters c
  WHERE (c.chapter_id = chapters.chapter_id))))));
CREATE POLICY "pc02_be04_read" ON public."chapters" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_descendant_delete" ON public."comments" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM (chapters c
     JOIN novels n USING (novel_id))
  WHERE ((c.chapter_id = comments.chapter_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_read" ON public."comments" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_prod_follows_delete" ON public."follows" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((follower_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_prod_follows_insert" ON public."follows" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK((follower_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_prod_follows_read" ON public."follows" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_read" ON public."genres" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_descendant_delete" ON public."interact_novel" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = interact_novel.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_read" ON public."interact_novel" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_descendant_delete" ON public."interact_novel_day" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = interact_novel_day.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_read" ON public."interact_novel_day" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_genres_delete" ON public."novel_genres" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = novel_genres.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_genres_insert" ON public."novel_genres" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = novel_genres.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_read" ON public."novel_genres" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_descendant_delete" ON public."novel_likes" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = novel_likes.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_be04_novel_likes_read" ON public."novel_likes" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_be04_novels_delete" ON public."novels" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING(((author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
   FROM users u
  WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text))))));
CREATE POLICY "pc02_be04_novels_update" ON public."novels" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING(((author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
   FROM users u
  WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))) WITH CHECK(((author_id = ( SELECT n.author_id
   FROM novels n
  WHERE (n.novel_id = novels.novel_id))) AND ((pg_trigger_depth() > 0) OR (count_like = ( SELECT n.count_like
   FROM novels n
  WHERE (n.novel_id = novels.novel_id))))));
CREATE POLICY "pc02_prod_novels_read" ON public."novels" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_prod_profiles_insert" ON public."profiles" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_prod_profiles_read" ON public."profiles" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_prod_profiles_update" ON public."profiles" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer)) WITH CHECK((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_be05_delete" ON public."reading_progress" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_be05_insert" ON public."reading_progress" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK(((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND (EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = reading_progress.novel_id) AND n.published))) AND ((chapter_id IS NULL) OR (EXISTS ( SELECT
   FROM chapters c
  WHERE ((c.chapter_id = reading_progress.chapter_id) AND (c.novel_id = reading_progress.novel_id) AND ((c.status)::text = 'published'::text)))))));
CREATE POLICY "pc02_be05_read" ON public."reading_progress" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer));
CREATE POLICY "pc02_be05_update" ON public."reading_progress" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer)) WITH CHECK(((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND (EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = reading_progress.novel_id) AND n.published))) AND ((chapter_id IS NULL) OR (EXISTS ( SELECT
   FROM chapters c
  WHERE ((c.chapter_id = reading_progress.chapter_id) AND (c.novel_id = reading_progress.novel_id) AND ((c.status)::text = 'published'::text)))))));
CREATE POLICY "pc02_be04_descendant_delete" ON public."reviews" AS PERMISSIVE FOR DELETE TO novely_runtime_prod USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = reviews.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY "pc02_prod_reviews_read" ON public."reviews" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_prod_users_read" ON public."users" AS PERMISSIVE FOR SELECT TO novely_runtime_prod USING(true);
CREATE POLICY "pc02_prod_users_register" ON public."users" AS PERMISSIVE FOR INSERT TO novely_runtime_prod WITH CHECK((((role)::text = 'reader'::text) AND (level = 1) AND (email_verified = false) AND (count_following = 0) AND (count_follower = 0)));
CREATE POLICY "pc02_prod_users_update" ON public."users" AS PERMISSIVE FOR UPDATE TO novely_runtime_prod USING(((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (pg_trigger_depth() > 0))) WITH CHECK(((pg_trigger_depth() > 0) OR ((user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND (count_following = ( SELECT u.count_following
   FROM users u
  WHERE (u.user_id = users.user_id))) AND (count_follower = ( SELECT u.count_follower
   FROM users u
  WHERE (u.user_id = users.user_id))))));
-- Seven new workflows: exact reviewed BE04/BE05/BE06 source bodies.
CREATE FUNCTION public.novely_be04_create_novel(p_title text,p_slug text,p_description text,p_status text,p_cover_url text) RETURNS integer
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE actor integer:=NULLIF(current_setting('novely.actor_id',true),'')::integer; novel integer;
BEGIN
 IF actor IS NULL OR actor<=0 THEN
  RAISE EXCEPTION 'Verified actor required' USING ERRCODE='42501';
 END IF;
 PERFORM u.user_id FROM public.users u WHERE u.user_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Actor does not exist' USING ERRCODE='42501'; END IF;
 INSERT INTO public.novels(author_id,title,slug,description,status,cover_url)
  VALUES(actor,p_title,p_slug,p_description,p_status,p_cover_url) RETURNING novel_id INTO novel;
 UPDATE public.users SET role='author' WHERE user_id=actor AND role='reader';
 RETURN novel;
END;
$function$;
CREATE FUNCTION public.novely_be05_bookshelf_count(p_novel_id integer) RETURNS integer
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $function$
 SELECT count(*)::integer FROM public.bookshelves b JOIN public.novels n ON n.novel_id=b.novel_id
 WHERE n.novel_id=p_novel_id AND n.published
$function$;
CREATE FUNCTION public.novely_be05_reader_count(p_novel_id integer) RETURNS integer
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $function$
DECLARE actor integer:=NULLIF(current_setting('novely.actor_id',true),'')::integer;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT FROM public.users u JOIN public.novels n ON n.novel_id=p_novel_id
   WHERE u.user_id=actor AND (u.role='admin' OR n.author_id=u.user_id)) THEN
  RAISE EXCEPTION 'Verified novel owner required' USING ERRCODE='42501';
 END IF;
 RETURN (SELECT count(*)::integer FROM public.reading_progress p WHERE p.novel_id=p_novel_id);
END
$function$;
CREATE FUNCTION public.novely_be06_like(p_kind text,p_id integer,p_action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer:=NULLIF(current_setting('novely.actor_id',true),'')::integer;
 nid integer; visible boolean; liked boolean; n integer; changed integer;
BEGIN
 IF p_kind IS NULL OR p_action IS NULL OR p_kind NOT IN ('novel','chapter') OR p_action NOT IN ('count','own','put','delete') OR p_id IS NULL OR p_id<=0 THEN
  RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
 IF p_action<>'count' THEN
  PERFORM 1 FROM public.users WHERE user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
 END IF;
 IF p_kind='novel' THEN SELECT novel_id,published INTO nid,visible FROM public.novels WHERE novel_id=p_id;
 ELSE SELECT c.novel_id,nv.published AND c.status='published' INTO nid,visible FROM public.chapters c JOIN public.novels nv USING(novel_id) WHERE c.chapter_id=p_id; END IF;
 IF nid IS NOT NULL THEN PERFORM pg_catalog.pg_advisory_xact_lock(505,nid); END IF;
 -- Recheck after the same advisory lock used by Writer/Library.
 IF p_kind='novel' THEN SELECT published INTO visible FROM public.novels WHERE novel_id=p_id;
 ELSE SELECT nv.published AND c.status='published' INTO visible FROM public.chapters c JOIN public.novels nv USING(novel_id) WHERE c.chapter_id=p_id; END IF;
 IF p_action<>'delete' AND NOT COALESCE(visible,false) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF p_kind='novel' THEN
  IF p_action='put' THEN
   INSERT INTO public.novel_likes(user_id,novel_id) VALUES(actor,p_id) ON CONFLICT DO NOTHING;
   GET DIAGNOSTICS changed=ROW_COUNT;
   IF changed=1 THEN INSERT INTO public.interact_novel_day(novel_id,day,count_like) VALUES(p_id,(statement_timestamp() AT TIME ZONE 'UTC')::date,1)
    ON CONFLICT(novel_id,day) DO UPDATE SET count_like=public.interact_novel_day.count_like+1; END IF;
  ELSIF p_action='delete' THEN DELETE FROM public.novel_likes WHERE user_id=actor AND novel_id=p_id; END IF;
  SELECT EXISTS(SELECT FROM public.novel_likes WHERE user_id=actor AND novel_id=p_id) INTO liked;
  SELECT count_like INTO n FROM public.novels WHERE novel_id=p_id;
 ELSE
  IF p_action='put' THEN INSERT INTO public.chapter_likes(user_id,chapter_id) VALUES(actor,p_id) ON CONFLICT DO NOTHING;
  ELSIF p_action='delete' THEN DELETE FROM public.chapter_likes WHERE user_id=actor AND chapter_id=p_id; END IF;
  SELECT EXISTS(SELECT FROM public.chapter_likes WHERE user_id=actor AND chapter_id=p_id) INTO liked;
  SELECT count_like INTO n FROM public.chapters WHERE chapter_id=p_id;
 END IF;
 RETURN jsonb_build_object(CASE WHEN p_kind='novel' THEN 'novelId' ELSE 'chapterId' END,p_id)
  || CASE WHEN p_action='count' THEN jsonb_build_object('count',n)
   WHEN p_action='own' THEN jsonb_build_object('liked',liked)
   WHEN COALESCE(visible,false) THEN jsonb_build_object('liked',liked,'count',n)
   ELSE jsonb_build_object('liked',false) END;
END $fn$;
CREATE FUNCTION public.novely_be06_comments(p_action text,p_id bigint,p_content text,p_parent bigint,p_page integer,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer:=NULLIF(current_setting('novely.actor_id',true),'')::integer;
 cid integer; nid integer; uid integer; role_name text; old_deleted timestamptz; parent_parent bigint;
 result jsonb; total integer; new_id bigint;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('list','create','edit','delete') OR p_id IS NULL OR p_id<=0
  OR p_page IS NULL OR p_page<1 OR p_limit IS NULL OR p_limit<1 OR p_limit>100 THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
 IF p_action<>'list' THEN
  SELECT role INTO role_name FROM public.users WHERE user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
 END IF;
 IF p_action IN ('list','create') THEN
  IF p_id>2147483647 THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
  cid:=p_id::integer;
 ELSE SELECT chapter_id INTO cid FROM public.comments WHERE comment_id=p_id; END IF;
 SELECT novel_id INTO nid FROM public.chapters WHERE chapter_id=cid;
 IF nid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(505,nid);
 IF NOT EXISTS(SELECT FROM public.chapters c JOIN public.novels n USING(novel_id) WHERE c.chapter_id=cid AND c.status='published' AND n.published) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF p_action IN ('create','edit') AND (p_content IS NULL OR char_length(btrim(p_content)) NOT BETWEEN 1 AND 1500) THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
 IF p_action='create' AND p_parent IS NOT NULL THEN
  SELECT parent_id,deleted_at INTO parent_parent,old_deleted FROM public.comments WHERE comment_id=p_parent AND chapter_id=cid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF old_deleted IS NOT NULL THEN RAISE EXCEPTION 'PARENT_DELETED' USING ERRCODE='P0001'; END IF;
  IF parent_parent IS NOT NULL THEN RAISE EXCEPTION 'REPLY_DEPTH_UNSUPPORTED' USING ERRCODE='P0001'; END IF;
 END IF;
 IF p_action IN ('edit','delete') THEN
  SELECT user_id,deleted_at INTO uid,old_deleted FROM public.comments WHERE comment_id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF uid<>actor AND NOT(p_action='delete' AND role_name='admin') THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  IF p_action='edit' AND old_deleted IS NOT NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 END IF;
 IF p_action='create' THEN INSERT INTO public.comments(user_id,chapter_id,parent_id,content) VALUES(actor,cid,p_parent,btrim(p_content)) RETURNING comment_id INTO new_id;
 ELSIF p_action='edit' THEN UPDATE public.comments SET content=btrim(p_content) WHERE comment_id=p_id;new_id:=p_id;
 ELSIF p_action='delete' THEN
  UPDATE public.comments SET deleted_at=statement_timestamp() WHERE comment_id=p_id AND deleted_at IS NULL;
  RETURN jsonb_build_object('id',p_id::text,'deleted',true);
 END IF;
 IF p_action='list' AND p_parent IS NOT NULL AND NOT EXISTS(SELECT FROM public.comments WHERE comment_id=p_parent AND chapter_id=cid) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 SELECT count(*)::integer INTO total FROM public.comments c WHERE c.chapter_id=cid AND c.parent_id IS NOT DISTINCT FROM p_parent;
 SELECT COALESCE(jsonb_agg(x.dto ORDER BY x.created_at DESC,x.comment_id DESC),'[]'::jsonb) INTO result FROM (
  SELECT c.comment_id,c.created_at,jsonb_build_object('id',c.comment_id::text,'chapterId',c.chapter_id,'parentId',c.parent_id::text,
   'author',CASE WHEN c.deleted_at IS NULL THEN jsonb_build_object('id',u.user_id,'username',u.username,'avatar',pr.avatar) ELSE NULL END,
   'content',CASE WHEN c.deleted_at IS NULL THEN c.content ELSE NULL END,'deleted',c.deleted_at IS NOT NULL,
   'createdAt',c.created_at,'updatedAt',c.updated_at,'replyCount',(SELECT count(*) FROM public.comments r WHERE r.parent_id=c.comment_id AND r.deleted_at IS NULL)) dto
  FROM public.comments c JOIN public.users u USING(user_id) LEFT JOIN public.profiles pr USING(user_id)
  WHERE c.chapter_id=cid AND (CASE WHEN p_action='list' THEN c.parent_id IS NOT DISTINCT FROM p_parent ELSE c.comment_id=new_id END)
  ORDER BY c.created_at DESC,c.comment_id DESC LIMIT p_limit OFFSET CASE WHEN p_action='list' THEN (p_page::bigint-1)*p_limit ELSE 0 END
 ) x;
 IF p_action<>'list' THEN RETURN result->0; END IF;
 RETURN jsonb_build_object('data',result,'meta',jsonb_build_object('page',p_page,'limit',p_limit,'total',total,'totalPages',ceil(total::numeric/p_limit)));
END $fn$;
CREATE FUNCTION public.novely_be06_reviews(p_action text,p_id integer,p_rating integer,p_content text,p_page integer,p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer:=NULLIF(current_setting('novely.actor_id',true),'')::integer;
 author_id_value integer; visible boolean; result jsonb; total integer; avg_rating numeric;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('list','own','put','delete') OR p_id IS NULL OR p_id<=0 OR p_page IS NULL OR p_page<1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
 IF p_action<>'list' THEN PERFORM 1 FROM public.users WHERE user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(505,p_id);
 SELECT author_id,published INTO author_id_value,visible FROM public.novels WHERE novel_id=p_id;
 IF p_action<>'delete' AND NOT COALESCE(visible,false) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF p_action='put' THEN
  IF author_id_value=actor THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  IF p_rating IS NULL OR p_rating NOT BETWEEN 1 AND 5 OR char_length(btrim(p_content))>3000 THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
  INSERT INTO public.reviews(user_id,novel_id,rating,content) VALUES(actor,p_id,p_rating,NULLIF(btrim(p_content),''))
   ON CONFLICT(user_id,novel_id) DO UPDATE SET rating=EXCLUDED.rating,content=EXCLUDED.content;
 ELSIF p_action='delete' THEN DELETE FROM public.reviews WHERE user_id=actor AND novel_id=p_id;RETURN jsonb_build_object('deleted',true); END IF;
 SELECT count(*)::integer,round(avg(rating),1) INTO total,avg_rating FROM public.reviews WHERE novel_id=p_id;
 SELECT COALESCE(jsonb_agg(x.dto ORDER BY x.created_at DESC,x.review_id DESC),'[]'::jsonb) INTO result FROM (
  SELECT r.review_id,r.created_at,jsonb_build_object('id',r.review_id,'novelId',r.novel_id,'author',jsonb_build_object('id',u.user_id,'username',u.username,'avatar',pr.avatar),
   'rating',r.rating,'content',r.content,'createdAt',r.created_at,'updatedAt',r.updated_at) dto
  FROM public.reviews r JOIN public.users u USING(user_id) LEFT JOIN public.profiles pr USING(user_id)
  WHERE r.novel_id=p_id AND (p_action='list' OR r.user_id=actor) ORDER BY r.created_at DESC,r.review_id DESC LIMIT p_limit OFFSET CASE WHEN p_action='list' THEN (p_page::bigint-1)*p_limit ELSE 0 END
 ) x;
 IF p_action<>'list' THEN RETURN result->0; END IF;
 RETURN jsonb_build_object('data',jsonb_build_object('items',result,'summary',jsonb_build_object('count',total,'average',avg_rating)),
  'meta',jsonb_build_object('page',p_page,'limit',p_limit,'total',total,'totalPages',ceil(total::numeric/p_limit)));
END $fn$;
CREATE FUNCTION public.novely_be06_view(p_id integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE nid integer;
BEGIN
 IF p_id IS NULL OR p_id<=0 THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
 SELECT novel_id INTO nid FROM public.chapters WHERE chapter_id=p_id;
 IF nid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(505,nid);
 IF NOT EXISTS(SELECT FROM public.chapters c JOIN public.novels n USING(novel_id) WHERE c.chapter_id=p_id AND c.status='published' AND n.published) THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
 UPDATE public.chapters SET count_view=count_view+1 WHERE chapter_id=p_id;
 -- Schema has no unknown-gender bucket: leave gender and age demographics unchanged.
 INSERT INTO public.interact_novel(novel_id,view) VALUES(nid,1) ON CONFLICT(novel_id) DO UPDATE SET view=public.interact_novel.view+1;
 INSERT INTO public.interact_novel_day(novel_id,day,count_view) VALUES(nid,(statement_timestamp() AT TIME ZONE 'UTC')::date,1)
  ON CONFLICT(novel_id,day) DO UPDATE SET count_view=public.interact_novel_day.count_view+1;
 RETURN jsonb_build_object('recorded',true);
END $fn$;
-- Clear default ACL grants on these NEW functions only; existing ACLs untouched.
DO $pc02_acl$
DECLARE f record; a record;
BEGIN
 FOR f IN SELECT oid FROM pg_proc WHERE oid IN ('public.novely_be04_create_novel(text,text,text,text,text)'::regprocedure,'public.novely_be05_bookshelf_count(integer)'::regprocedure,'public.novely_be05_reader_count(integer)'::regprocedure,'public.novely_be06_comments(text,bigint,text,bigint,integer,integer)'::regprocedure,'public.novely_be06_like(text,integer,text)'::regprocedure,'public.novely_be06_reviews(text,integer,integer,text,integer,integer)'::regprocedure,'public.novely_be06_view(integer)'::regprocedure) LOOP
  EXECUTE format('ALTER FUNCTION %s OWNER TO postgres',f.oid::regprocedure);
  FOR a IN SELECT x.grantee FROM pg_proc p,LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) x
   WHERE p.oid=f.oid AND x.grantee<>p.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',f.oid::regprocedure,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END);
  END LOOP;
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO novely_runtime_prod',f.oid::regprocedure);
 END LOOP;
END $pc02_acl$;
DO $pc02_candidate$
BEGIN
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public')<>45
  OR (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace)<>15
  OR (SELECT count(*) FROM information_schema.column_privileges WHERE table_schema='public' AND grantee='novely_runtime_prod')<>156
  OR (SELECT count(*) FROM information_schema.table_privileges WHERE table_schema='public' AND grantee='novely_runtime_prod' AND privilege_type='DELETE')<>13
  OR has_schema_privilege('novely_runtime_prod','public','CREATE')
  OR has_database_privilege('novely_runtime_prod',current_database(),'CREATE')
  OR has_column_privilege('novely_runtime_prod','public.users','role','UPDATE')
  OR has_table_privilege('novely_runtime_prod','public.novels','INSERT')
  -- Supabase PG16+ gives the creating postgres administrator one management
  -- edge, granted by supabase_admin. It grants neither INHERIT nor SET.
  OR (SELECT count(*) FROM pg_auth_members WHERE roleid=(SELECT oid FROM pg_roles WHERE rolname='novely_runtime_prod'))<>1
  OR EXISTS(SELECT FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid
    JOIN pg_roles member_role ON member_role.oid=m.member JOIN pg_roles grantor ON grantor.oid=m.grantor
    WHERE (parent.rolname='novely_runtime_prod' OR member_role.rolname='novely_runtime_prod')
      AND NOT (parent.rolname='novely_runtime_prod' AND member_role.rolname='postgres'
       AND grantor.rolname='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
  OR EXISTS(SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace
   AND CASE WHEN c.relkind='S' THEN has_sequence_privilege('novely_runtime_prod',c.oid,'USAGE,SELECT,UPDATE')
    WHEN c.relkind IN ('r','p','v','m','f') THEN has_table_privilege('novely_runtime_prod',c.oid,'SELECT,INSERT,UPDATE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') ELSE false END) THEN
  RAISE EXCEPTION 'STOP: candidate privileges differ; rollback and investigate'; END IF;
END $pc02_candidate$;
-- STOP for full candidate audit, schema-trust and preservation receipt comparison.
-- Counts do not replace exact privilege/body/ACL/RLS/fingerprint verification.
-- No COMMIT or LOGIN here.
