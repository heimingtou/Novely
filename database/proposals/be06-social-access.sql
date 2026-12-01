-- Candidate only. Apply inside audited transaction to a disposable Local DB.
-- Legacy INVOKER triggers use unqualified names: trusted public must follow
-- pg_catalog, with pg_temp explicitly LAST. Runtime must lack schema CREATE.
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

-- Remove PUBLIC AND named default grants from these four new objects only.
DO $acl$
DECLARE f record; g record;
BEGIN
 FOR f IN SELECT p.oid,p.proowner FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
  AND p.proname IN ('novely_be06_like','novely_be06_comments','novely_be06_reviews','novely_be06_view') LOOP
  EXECUTE format('ALTER FUNCTION %s OWNER TO __NOVELY_BE06_OWNER__',f.oid::regprocedure);
  FOR g IN SELECT DISTINCT a.grantee FROM pg_proc p,LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=f.oid AND a.grantee<>p.proowner LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s',f.oid::regprocedure,CASE WHEN g.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
  END LOOP;
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO __NOVELY_BE06_ROLE__',f.oid::regprocedure);
 END LOOP;
END $acl$;
