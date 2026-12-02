-- SECURITY CANDIDATE ONLY: reviewed executor owns BEGIN/audit/COMMIT or ROLLBACK.
-- Never run directly against cloud. __NOVELY_BE04_ROLE__ must be an audited,
-- quoted runtime identifier (Local tests replace it with their disposable role).
-- Existing business tables, FK, counter/content/timestamp triggers stay unchanged.
-- Existing BE03 grants and policies are prerequisites; no UPDATE(users.role).

GRANT UPDATE(title,slug,description,status,cover_url,updated_at,count_chapter,last_chapter_at,published,count_like),DELETE
 ON public.novels TO __NOVELY_BE04_ROLE__;
GRANT INSERT(novel_id,genre_id),DELETE ON public.novel_genres TO __NOVELY_BE04_ROLE__;
GRANT INSERT(novel_id,chapter_number,title,content,word_count,status,published_at),
 UPDATE(title,content,word_count,status,published_at,updated_at,count_comment,count_like),DELETE
 ON public.chapters TO __NOVELY_BE04_ROLE__;
GRANT SELECT(chapter_id,content),INSERT(chapter_id,content),UPDATE(content),DELETE ON public.chapter_contents TO __NOVELY_BE04_ROLE__;
GRANT SELECT(chapter_id),DELETE ON public.chapter_likes TO __NOVELY_BE04_ROLE__;
GRANT DELETE ON public.comments,public.novel_likes,public.bookshelves,public.reviews,
 public.reading_progress,public.interact_novel,public.interact_novel_day TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id),DELETE ON public.novel_likes TO __NOVELY_BE04_ROLE__;
GRANT SELECT(chapter_id),UPDATE(chapter_id) ON public.reading_progress TO __NOVELY_BE04_ROLE__;

-- Shared backend is trusted to read rows, but writes require transaction actor.
-- Child policies use the parent's SELECT policy, avoiding recursive write policy lookup.
CREATE POLICY be04_novels_update ON public.novels FOR UPDATE TO __NOVELY_BE04_ROLE__
 USING(author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS
  (SELECT FROM public.users u WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))
 WITH CHECK(author_id=(SELECT n.author_id FROM public.novels n WHERE n.novel_id=novels.novel_id)
  AND (pg_trigger_depth()>0 OR count_like=(SELECT n.count_like FROM public.novels n WHERE n.novel_id=novels.novel_id)));
CREATE POLICY be04_novels_delete ON public.novels FOR DELETE TO __NOVELY_BE04_ROLE__
 USING(author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS
  (SELECT FROM public.users u WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'));

CREATE POLICY be04_genres_insert ON public.novel_genres FOR INSERT TO __NOVELY_BE04_ROLE__
 WITH CHECK(EXISTS(SELECT FROM public.novels n WHERE n.novel_id=novel_genres.novel_id AND
  (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS(SELECT FROM public.users u
   WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))));
CREATE POLICY be04_genres_delete ON public.novel_genres FOR DELETE TO __NOVELY_BE04_ROLE__
 USING(EXISTS(SELECT FROM public.novels n WHERE n.novel_id=novel_genres.novel_id AND
  (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS(SELECT FROM public.users u
   WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))));

CREATE POLICY be04_chapters_insert ON public.chapters FOR INSERT TO __NOVELY_BE04_ROLE__
 WITH CHECK(count_view=0 AND count_like=0 AND count_comment=0 AND EXISTS(SELECT FROM public.novels n WHERE n.novel_id=chapters.novel_id AND
  (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS(SELECT FROM public.users u
   WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))));
CREATE POLICY be04_chapters_update ON public.chapters FOR UPDATE TO __NOVELY_BE04_ROLE__
 USING(EXISTS(SELECT FROM public.novels n WHERE n.novel_id=chapters.novel_id AND
  (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS(SELECT FROM public.users u
   WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))))
 WITH CHECK(pg_trigger_depth()>0 OR
  (count_like=(SELECT c.count_like FROM public.chapters c WHERE c.chapter_id=chapters.chapter_id)
   AND count_comment=(SELECT c.count_comment FROM public.chapters c WHERE c.chapter_id=chapters.chapter_id)));
CREATE POLICY be04_chapters_delete ON public.chapters FOR DELETE TO __NOVELY_BE04_ROLE__
 USING(EXISTS(SELECT FROM public.novels n WHERE n.novel_id=chapters.novel_id AND
  (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS(SELECT FROM public.users u
   WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))));

CREATE POLICY be04_contents_read ON public.chapter_contents FOR SELECT TO __NOVELY_BE04_ROLE__ USING(true);
CREATE POLICY be04_contents_insert ON public.chapter_contents FOR INSERT TO __NOVELY_BE04_ROLE__
 WITH CHECK(pg_trigger_depth()>0 AND EXISTS(SELECT FROM public.chapters c JOIN public.novels n USING(novel_id)
  WHERE c.chapter_id=chapter_contents.chapter_id AND (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS
   (SELECT FROM public.users u WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))));
CREATE POLICY be04_contents_update ON public.chapter_contents FOR UPDATE TO __NOVELY_BE04_ROLE__
 USING(pg_trigger_depth()>0 AND EXISTS(SELECT FROM public.chapters c JOIN public.novels n USING(novel_id)
  WHERE c.chapter_id=chapter_contents.chapter_id AND (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS
   (SELECT FROM public.users u WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))));

-- Delete/NULL policies cover descendants even when readers own the child row.
-- This grants no API to edit those readers' business content.
DO $policies$
DECLARE item record; predicate text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('chapter_contents',true),('chapter_likes',true),('comments',true),
  ('novel_likes',false),('bookshelves',false),('reviews',false),('reading_progress',false),
  ('interact_novel',false),('interact_novel_day',false)) AS x(tab,via_chapter)
 LOOP
  predicate:=CASE WHEN item.via_chapter THEN format(
   'EXISTS(SELECT FROM public.chapters c JOIN public.novels n USING(novel_id) WHERE c.chapter_id=%I.chapter_id AND (n.author_id=NULLIF(current_setting(''novely.actor_id'',true),'''')::integer OR EXISTS(SELECT FROM public.users u WHERE u.user_id=NULLIF(current_setting(''novely.actor_id'',true),'''')::integer AND u.role=''admin'')))',item.tab)
  ELSE format('EXISTS(SELECT FROM public.novels n WHERE n.novel_id=%I.novel_id AND (n.author_id=NULLIF(current_setting(''novely.actor_id'',true),'''')::integer OR EXISTS(SELECT FROM public.users u WHERE u.user_id=NULLIF(current_setting(''novely.actor_id'',true),'''')::integer AND u.role=''admin'')))',item.tab) END;
  EXECUTE format('CREATE POLICY be04_descendant_delete ON public.%I FOR DELETE TO __NOVELY_BE04_ROLE__ USING(%s)',item.tab,predicate);
 END LOOP;
END;
$policies$;
CREATE POLICY be04_chapter_likes_read ON public.chapter_likes FOR SELECT TO __NOVELY_BE04_ROLE__ USING(true);
CREATE POLICY be04_novel_likes_read ON public.novel_likes FOR SELECT TO __NOVELY_BE04_ROLE__ USING(true);
CREATE POLICY be04_progress_null ON public.reading_progress FOR UPDATE TO __NOVELY_BE04_ROLE__
 USING(EXISTS(SELECT FROM public.novels n WHERE n.novel_id=reading_progress.novel_id AND
  (n.author_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR EXISTS(SELECT FROM public.users u
   WHERE u.user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer AND u.role='admin'))))
 WITH CHECK(chapter_id IS NULL);

-- Narrow definer: INSERT and promotion in the SAME call, no existing novel ID,
-- actor/role/password argument. xmin alone cannot distinguish UPDATE from INSERT.
-- Runtime has no direct novel INSERT and no UPDATE(users.role).
-- PUBLIC EXECUTE is revoked in the same apply transaction. Owner must be audited.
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
REVOKE ALL ON FUNCTION public.novely_be04_create_novel(text,text,text,text,text) FROM PUBLIC;
-- Supabase DEFAULT ACL can also name anon/authenticated/service_role. Harden this
-- NEW object only, without changing their existing objects or global defaults.
DO $function_acl$
DECLARE grantee record;
BEGIN
 FOR grantee IN SELECT DISTINCT a.grantee FROM pg_proc p,
  LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.oid='public.novely_be04_create_novel(text,text,text,text,text)'::regprocedure
   AND a.grantee<>p.proowner
 LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION public.novely_be04_create_novel(text,text,text,text,text) FROM %s',
   CASE WHEN grantee.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(grantee.grantee)) END);
 END LOOP;
END;
$function_acl$;
GRANT EXECUTE ON FUNCTION public.novely_be04_create_novel(text,text,text,text,text) TO __NOVELY_BE04_ROLE__;
