-- Candidate only; executor owns transaction, target audit and approval.
-- Identifiers must be reviewed/quoted; no table/column/trigger changes.
DROP POLICY be04_read ON public.bookshelves;
DROP POLICY be04_descendant_delete ON public.bookshelves;
DROP POLICY be04_read ON public.reading_progress;
DROP POLICY be04_descendant_delete ON public.reading_progress;
DROP POLICY be04_progress_null ON public.reading_progress;
GRANT SELECT(user_id,saved_at,reading_status,updated_at),INSERT(user_id,novel_id,reading_status),UPDATE(reading_status,updated_at)
 ON public.bookshelves TO __NOVELY_BE05_ROLE__;
GRANT SELECT(user_id,progress_percent,scroll_position,last_read_at),
 INSERT(user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at),
 UPDATE(progress_percent,scroll_position,last_read_at) ON public.reading_progress TO __NOVELY_BE05_ROLE__;
CREATE POLICY be05_read ON public.bookshelves FOR SELECT TO __NOVELY_BE05_ROLE__
 USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
CREATE POLICY be05_insert ON public.bookshelves FOR INSERT TO __NOVELY_BE05_ROLE__
 WITH CHECK(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer
 AND EXISTS(SELECT FROM public.novels n WHERE n.novel_id=bookshelves.novel_id AND n.published));
CREATE POLICY be05_update ON public.bookshelves FOR UPDATE TO __NOVELY_BE05_ROLE__
 USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer)
 WITH CHECK(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer
 AND EXISTS(SELECT FROM public.novels n WHERE n.novel_id=bookshelves.novel_id AND n.published));
CREATE POLICY be05_delete ON public.bookshelves FOR DELETE TO __NOVELY_BE05_ROLE__
 USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
CREATE POLICY be05_read ON public.reading_progress FOR SELECT TO __NOVELY_BE05_ROLE__
 USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
CREATE POLICY be05_insert ON public.reading_progress FOR INSERT TO __NOVELY_BE05_ROLE__
 WITH CHECK(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer
 AND EXISTS(SELECT FROM public.novels n WHERE n.novel_id=reading_progress.novel_id AND n.published)
 AND (chapter_id IS NULL OR EXISTS(SELECT FROM public.chapters c WHERE c.chapter_id=reading_progress.chapter_id AND c.novel_id=reading_progress.novel_id AND c.status='published')));
CREATE POLICY be05_update ON public.reading_progress FOR UPDATE TO __NOVELY_BE05_ROLE__
 USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer)
 WITH CHECK(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer
 AND EXISTS(SELECT FROM public.novels n WHERE n.novel_id=reading_progress.novel_id AND n.published)
 AND (chapter_id IS NULL OR EXISTS(SELECT FROM public.chapters c WHERE c.chapter_id=reading_progress.chapter_id AND c.novel_id=reading_progress.novel_id AND c.status='published')));
CREATE POLICY be05_delete ON public.reading_progress FOR DELETE TO __NOVELY_BE05_ROLE__
 USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);

CREATE FUNCTION public.novely_be05_bookshelf_count(p_novel_id integer) RETURNS integer
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $function$
 SELECT count(*)::integer FROM public.bookshelves b JOIN public.novels n ON n.novel_id=b.novel_id
 WHERE n.novel_id=p_novel_id AND n.published
$function$;
ALTER FUNCTION public.novely_be05_bookshelf_count(integer) OWNER TO __NOVELY_BE05_OWNER__;
REVOKE ALL ON FUNCTION public.novely_be05_bookshelf_count(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.novely_be05_bookshelf_count(integer) TO __NOVELY_BE05_ROLE__;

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
ALTER FUNCTION public.novely_be05_reader_count(integer) OWNER TO __NOVELY_BE05_OWNER__;
REVOKE ALL ON FUNCTION public.novely_be05_reader_count(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.novely_be05_reader_count(integer) TO __NOVELY_BE05_ROLE__;

-- Remove any default-ACL execution grants on these two NEW objects only.
DO $acl$
DECLARE item record;
BEGIN
 FOR item IN SELECT p.oid::regprocedure AS signature,a.grantee,p.proowner FROM pg_proc p,
 LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.oid IN ('public.novely_be05_bookshelf_count(integer)'::regprocedure,'public.novely_be05_reader_count(integer)'::regprocedure)
 AND a.grantee<>p.proowner LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',item.signature,
   CASE WHEN item.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(item.grantee)) END);
 END LOOP;
END
$acl$;
GRANT EXECUTE ON FUNCTION public.novely_be05_bookshelf_count(integer),public.novely_be05_reader_count(integer) TO __NOVELY_BE05_ROLE__;
