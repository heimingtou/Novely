-- Candidate only. Apply inside an audited transaction after 20261206_01_expand_forum.sql.
-- Legacy INVOKER triggers use unqualified names: trusted public must follow
-- pg_catalog, with pg_temp explicitly LAST. Runtime must lack schema CREATE.

CREATE FUNCTION public.novely_be07_categories() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  cats jsonb;
  total_posts integer := 0;
  saved_count integer := 0;
BEGIN
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.category_id,
    'slug', c.slug,
    'name', c.name,
    'label', COALESCE(c.label, c.name),
    'icon', c.icon,
    'description', COALESCE(c.description, ''),
    'postCount', (
      SELECT count(*)::integer FROM public.forum_post p
      WHERE p.category_id = c.category_id AND p.status = 'published'
    )
  ) ORDER BY c.sort_order ASC, c.category_id ASC), '[]'::jsonb)
  INTO cats
  FROM public.forum_category c;

  SELECT count(*)::integer INTO total_posts
  FROM public.forum_post p
  WHERE p.status = 'published';

  IF actor IS NOT NULL THEN
    SELECT count(*)::integer INTO saved_count
    FROM public.forum_saved_post s
    JOIN public.forum_post p ON p.post_id = s.post_id
    WHERE s.user_id = actor AND p.status = 'published';
  END IF;

  RETURN jsonb_build_object(
    'categories', cats,
    'totalPosts', total_posts,
    'savedCount', saved_count
  );
END $fn$;

CREATE FUNCTION public.novely_be07_posts(
  p_action text,
  p_post_id bigint,
  p_category_slug text,
  p_novel_id integer,
  p_title text,
  p_content text,
  p_spoiler boolean,
  p_sort text,
  p_query text,
  p_saved boolean,
  p_page integer,
  p_limit integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text := NULL;
  cat_id integer;
  owner_id integer;
  post_status text;
  target_id bigint;
  sort_mode text := COALESCE(NULLIF(btrim(p_sort), ''), 'trending');
  cat_filter text := NULLIF(btrim(p_category_slug), '');
  clean_query text := NULLIF(btrim(p_query), '');
  escaped_query text := NULL;
  only_saved boolean := COALESCE(p_saved, false);
  total integer := 0;
  items jsonb;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('list', 'detail', 'create', 'edit', 'delete')
    OR p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF sort_mode NOT IN ('trending', 'latest') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action IN ('create', 'edit', 'delete') OR (p_action = 'list' AND only_saved) THEN
    SELECT role INTO viewer_role FROM public.users WHERE user_id = actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  ELSIF actor IS NOT NULL THEN
    SELECT role INTO viewer_role FROM public.users WHERE user_id = actor;
  END IF;

  IF p_action IN ('detail', 'edit', 'delete') AND (p_post_id IS NULL OR p_post_id <= 0) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action IN ('create', 'edit') THEN
    IF cat_filter IS NULL OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 150
      OR p_content IS NULL OR char_length(btrim(p_content)) NOT BETWEEN 1 AND 5000 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
    END IF;
    SELECT category_id INTO cat_id FROM public.forum_category WHERE slug = cat_filter;
    IF cat_id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
    END IF;
    IF p_novel_id IS NOT NULL THEN
      IF p_novel_id <= 0 THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.novels WHERE novel_id = p_novel_id AND published = true) THEN
        RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
      END IF;
    END IF;
  END IF;

  IF p_action = 'create' THEN
    INSERT INTO public.forum_post (user_id, category_id, novel_id, title, content, spoiler)
    VALUES (actor, cat_id, p_novel_id, btrim(p_title), btrim(p_content), COALESCE(p_spoiler, false))
    RETURNING post_id INTO target_id;
  ELSIF p_action = 'edit' THEN
    SELECT user_id, status INTO owner_id, post_status
    FROM public.forum_post WHERE post_id = p_post_id FOR UPDATE;
    IF NOT FOUND OR post_status <> 'published' THEN
      RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
    END IF;
    IF owner_id <> actor THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001';
    END IF;
    UPDATE public.forum_post
    SET category_id = cat_id,
        novel_id = p_novel_id,
        title = btrim(p_title),
        content = btrim(p_content),
        spoiler = COALESCE(p_spoiler, false),
        edited_at = statement_timestamp()
    WHERE post_id = p_post_id;
    target_id := p_post_id;
  ELSIF p_action = 'delete' THEN
    SELECT user_id, status INTO owner_id, post_status
    FROM public.forum_post WHERE post_id = p_post_id FOR UPDATE;
    IF NOT FOUND OR post_status = 'deleted' THEN
      RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
    END IF;
    IF owner_id <> actor AND viewer_role <> 'admin' THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001';
    END IF;
    UPDATE public.forum_post SET status = 'deleted' WHERE post_id = p_post_id;
    DELETE FROM public.forum_saved_post WHERE post_id = p_post_id;
    RETURN jsonb_build_object('id', p_post_id::text, 'deleted', true);
  ELSIF p_action = 'detail' THEN
    target_id := p_post_id;
  END IF;

  IF p_action <> 'list' THEN
    SELECT jsonb_build_object(
      'id', p.post_id::text,
      'title', p.title,
      'content', p.content,
      'spoiler', p.spoiler,
      'status', p.status,
      'createdAt', p.created_at,
      'updatedAt', p.updated_at,
      'edited', p.edited_at IS NOT NULL,
      'author', jsonb_build_object('id', u.user_id, 'username', u.username, 'avatar', pr.avatar),
      'category', jsonb_build_object('id', c.category_id, 'slug', c.slug, 'name', c.name, 'label', COALESCE(c.label, c.name), 'icon', c.icon),
      'novel', CASE WHEN nv.novel_id IS NOT NULL AND nv.published THEN jsonb_build_object('id', nv.novel_id, 'slug', nv.slug, 'title', nv.title) ELSE NULL END,
      'stats', jsonb_build_object(
        'likes', (SELECT count(*)::integer FROM public.forum_reaction fr WHERE fr.post_id = p.post_id),
        'comments', (SELECT count(*)::integer FROM public.forum_comment fc WHERE fc.post_id = p.post_id AND fc.deleted_at IS NULL),
        'views', p.view_count
      ),
      'viewer', jsonb_build_object(
        'liked', actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.forum_reaction fr WHERE fr.post_id = p.post_id AND fr.user_id = actor),
        'reactionType', CASE WHEN actor IS NULL THEN NULL ELSE (SELECT fr.reaction_type FROM public.forum_reaction fr WHERE fr.post_id = p.post_id AND fr.user_id = actor) END,
        'saved', actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.forum_saved_post s WHERE s.post_id = p.post_id AND s.user_id = actor),
        'canEdit', actor IS NOT NULL AND p.user_id = actor,
        'canDelete', actor IS NOT NULL AND (p.user_id = actor OR viewer_role = 'admin')
      )
    ) INTO items
    FROM public.forum_post p
    JOIN public.users u ON u.user_id = p.user_id
    LEFT JOIN public.profiles pr ON pr.user_id = u.user_id
    JOIN public.forum_category c ON c.category_id = p.category_id
    LEFT JOIN public.novels nv ON nv.novel_id = p.novel_id
    WHERE p.post_id = target_id AND p.status = 'published';

    IF items IS NULL THEN
      RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
    END IF;
    RETURN items;
  END IF;

  IF clean_query IS NOT NULL THEN
    IF char_length(clean_query) > 100 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
    END IF;
    escaped_query := replace(replace(replace(clean_query, '\', '\\'), '%', '\%'), '_', '\_');
  END IF;

  SELECT count(*)::integer INTO total
  FROM public.forum_post p
  JOIN public.users u ON u.user_id = p.user_id
  JOIN public.forum_category c ON c.category_id = p.category_id
  LEFT JOIN public.novels nv ON nv.novel_id = p.novel_id AND nv.published = true
  WHERE p.status = 'published'
    AND (cat_filter IS NULL OR cat_filter = 'all' OR c.slug = cat_filter)
    AND (NOT only_saved OR EXISTS (SELECT 1 FROM public.forum_saved_post s WHERE s.post_id = p.post_id AND s.user_id = actor))
    AND (escaped_query IS NULL OR (
      p.title ILIKE '%' || escaped_query || '%' ESCAPE '\'
      OR p.content ILIKE '%' || escaped_query || '%' ESCAPE '\'
      OR u.username ILIKE '%' || escaped_query || '%' ESCAPE '\'
      OR COALESCE(nv.title, '') ILIKE '%' || escaped_query || '%' ESCAPE '\'
    ));

  SELECT COALESCE(jsonb_agg(x.dto ORDER BY x.ord_score DESC, x.created_at DESC, x.post_id DESC), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      p.post_id,
      p.created_at,
      CASE WHEN sort_mode = 'trending' THEN (
        (SELECT count(*) FROM public.forum_reaction fr WHERE fr.post_id = p.post_id) * 3.0
        + (SELECT count(*) FROM public.forum_comment fc WHERE fc.post_id = p.post_id AND fc.deleted_at IS NULL) * 5.0
        + p.view_count * 0.03
      ) ELSE 0::numeric END AS ord_score,
      jsonb_build_object(
        'id', p.post_id::text,
        'title', p.title,
        'content', p.content,
        'spoiler', p.spoiler,
        'status', p.status,
        'createdAt', p.created_at,
        'updatedAt', p.updated_at,
        'edited', p.edited_at IS NOT NULL,
        'author', jsonb_build_object('id', u.user_id, 'username', u.username, 'avatar', pr.avatar),
        'category', jsonb_build_object('id', c.category_id, 'slug', c.slug, 'name', c.name, 'label', COALESCE(c.label, c.name), 'icon', c.icon),
        'novel', CASE WHEN nv.novel_id IS NOT NULL THEN jsonb_build_object('id', nv.novel_id, 'slug', nv.slug, 'title', nv.title) ELSE NULL END,
        'stats', jsonb_build_object(
          'likes', (SELECT count(*)::integer FROM public.forum_reaction fr WHERE fr.post_id = p.post_id),
          'comments', (SELECT count(*)::integer FROM public.forum_comment fc WHERE fc.post_id = p.post_id AND fc.deleted_at IS NULL),
          'views', p.view_count
        ),
        'viewer', jsonb_build_object(
          'liked', actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.forum_reaction fr WHERE fr.post_id = p.post_id AND fr.user_id = actor),
          'reactionType', CASE WHEN actor IS NULL THEN NULL ELSE (SELECT fr.reaction_type FROM public.forum_reaction fr WHERE fr.post_id = p.post_id AND fr.user_id = actor) END,
          'saved', actor IS NOT NULL AND EXISTS (SELECT 1 FROM public.forum_saved_post s WHERE s.post_id = p.post_id AND s.user_id = actor),
          'canEdit', actor IS NOT NULL AND p.user_id = actor,
          'canDelete', actor IS NOT NULL AND (p.user_id = actor OR viewer_role = 'admin')
        )
      ) AS dto
    FROM public.forum_post p
    JOIN public.users u ON u.user_id = p.user_id
    LEFT JOIN public.profiles pr ON pr.user_id = u.user_id
    JOIN public.forum_category c ON c.category_id = p.category_id
    LEFT JOIN public.novels nv ON nv.novel_id = p.novel_id AND nv.published = true
    WHERE p.status = 'published'
      AND (cat_filter IS NULL OR cat_filter = 'all' OR c.slug = cat_filter)
      AND (NOT only_saved OR EXISTS (SELECT 1 FROM public.forum_saved_post s WHERE s.post_id = p.post_id AND s.user_id = actor))
      AND (escaped_query IS NULL OR (
        p.title ILIKE '%' || escaped_query || '%' ESCAPE '\'
        OR p.content ILIKE '%' || escaped_query || '%' ESCAPE '\'
        OR u.username ILIKE '%' || escaped_query || '%' ESCAPE '\'
        OR COALESCE(nv.title, '') ILIKE '%' || escaped_query || '%' ESCAPE '\'
      ))
    ORDER BY ord_score DESC, p.created_at DESC, p.post_id DESC
    LIMIT p_limit OFFSET (p_page::bigint - 1) * p_limit
  ) x;

  RETURN jsonb_build_object(
    'data', items,
    'meta', jsonb_build_object(
      'page', p_page,
      'limit', p_limit,
      'total', total,
      'totalPages', ceil(total::numeric / p_limit)::integer
    )
  );
END $fn$;

CREATE FUNCTION public.novely_be07_comments(
  p_action text,
  p_id bigint,
  p_content text,
  p_parent bigint,
  p_spoiler boolean,
  p_page integer,
  p_limit integer
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text := NULL;
  pid bigint;
  uid integer;
  old_deleted timestamptz;
  parent_parent bigint;
  total integer := 0;
  new_id bigint;
  items jsonb;
BEGIN
  IF p_action IS NULL OR p_action NOT IN ('list', 'create', 'delete')
    OR p_id IS NULL OR p_id <= 0
    OR p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action <> 'list' THEN
    SELECT role INTO viewer_role FROM public.users WHERE user_id = actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  ELSIF actor IS NOT NULL THEN
    SELECT role INTO viewer_role FROM public.users WHERE user_id = actor;
  END IF;

  IF p_action IN ('list', 'create') THEN
    pid := p_id;
  ELSE
    SELECT post_id INTO pid FROM public.forum_comment WHERE comment_id = p_id;
    IF pid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pid);

  IF NOT EXISTS (SELECT 1 FROM public.forum_post WHERE post_id = pid AND status = 'published') THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;

  IF p_action = 'create' THEN
    IF p_content IS NULL OR char_length(btrim(p_content)) NOT BETWEEN 1 AND 2000 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
    END IF;
    IF p_parent IS NOT NULL THEN
      SELECT parent_id, deleted_at INTO parent_parent, old_deleted
      FROM public.forum_comment WHERE comment_id = p_parent AND post_id = pid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
      IF old_deleted IS NOT NULL THEN RAISE EXCEPTION 'PARENT_DELETED' USING ERRCODE='P0001'; END IF;
      IF parent_parent IS NOT NULL THEN RAISE EXCEPTION 'REPLY_DEPTH_UNSUPPORTED' USING ERRCODE='P0001'; END IF;
    END IF;
    INSERT INTO public.forum_comment (post_id, user_id, parent_id, content, spoiler)
    VALUES (pid, actor, p_parent, btrim(p_content), COALESCE(p_spoiler, false))
    RETURNING comment_id INTO new_id;
  ELSIF p_action = 'delete' THEN
    SELECT user_id, deleted_at INTO uid, old_deleted
    FROM public.forum_comment WHERE comment_id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;
    IF uid <> actor AND viewer_role <> 'admin' THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001';
    END IF;
    IF old_deleted IS NULL THEN
      UPDATE public.forum_comment SET deleted_at = statement_timestamp() WHERE comment_id = p_id;
    END IF;
    RETURN jsonb_build_object('id', p_id::text, 'deleted', true);
  END IF;

  IF p_action = 'list' AND p_parent IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.forum_comment WHERE comment_id = p_parent AND post_id = pid) THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;

  SELECT count(*)::integer INTO total
  FROM public.forum_comment c
  WHERE c.post_id = pid AND c.parent_id IS NOT DISTINCT FROM p_parent;

  SELECT COALESCE(jsonb_agg(x.dto ORDER BY x.created_at ASC, x.comment_id ASC), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      c.comment_id,
      c.created_at,
      jsonb_build_object(
        'id', c.comment_id::text,
        'postId', c.post_id::text,
        'parentId', c.parent_id::text,
        'author', CASE WHEN c.deleted_at IS NULL THEN jsonb_build_object('id', u.user_id, 'username', u.username, 'avatar', pr.avatar) ELSE NULL END,
        'content', CASE WHEN c.deleted_at IS NULL THEN c.content ELSE NULL END,
        'spoiler', CASE WHEN c.deleted_at IS NULL THEN c.spoiler ELSE false END,
        'deleted', c.deleted_at IS NOT NULL,
        'createdAt', c.created_at,
        'updatedAt', c.updated_at,
        'replyCount', (SELECT count(*)::integer FROM public.forum_comment r WHERE r.parent_id = c.comment_id AND r.deleted_at IS NULL),
        'viewer', jsonb_build_object(
          'canDelete', c.deleted_at IS NULL AND actor IS NOT NULL AND (c.user_id = actor OR viewer_role = 'admin')
        )
      ) AS dto
    FROM public.forum_comment c
    JOIN public.users u ON u.user_id = c.user_id
    LEFT JOIN public.profiles pr ON pr.user_id = u.user_id
    WHERE c.post_id = pid
      AND (CASE WHEN p_action = 'list' THEN c.parent_id IS NOT DISTINCT FROM p_parent ELSE c.comment_id = new_id END)
    ORDER BY c.created_at ASC, c.comment_id ASC
    LIMIT p_limit OFFSET CASE WHEN p_action = 'list' THEN (p_page::bigint - 1) * p_limit ELSE 0 END
  ) x;

  IF p_action <> 'list' THEN
    RETURN items->0;
  END IF;

  RETURN jsonb_build_object(
    'data', items,
    'meta', jsonb_build_object(
      'page', p_page,
      'limit', p_limit,
      'total', total,
      'totalPages', ceil(total::numeric / p_limit)::integer
    )
  );
END $fn$;

CREATE FUNCTION public.novely_be07_reaction(p_post_id bigint, p_action text, p_reaction_type text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  post_status text;
  rtype text := COALESCE(NULLIF(btrim(p_reaction_type), ''), 'like');
  active_type text;
  total integer := 0;
BEGIN
  IF p_post_id IS NULL OR p_post_id <= 0 OR p_action IS NULL OR p_action NOT IN ('put', 'delete') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action = 'put' AND rtype NOT IN ('like', 'love', 'wow') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  PERFORM 1 FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(p_post_id);
  SELECT status INTO post_status FROM public.forum_post WHERE post_id = p_post_id;
  IF p_action <> 'delete' AND post_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;

  IF p_action = 'put' THEN
    INSERT INTO public.forum_reaction (user_id, post_id, reaction_type)
    VALUES (actor, p_post_id, rtype)
    ON CONFLICT (user_id, post_id) DO UPDATE SET reaction_type = EXCLUDED.reaction_type;
  ELSE
    DELETE FROM public.forum_reaction WHERE user_id = actor AND post_id = p_post_id;
  END IF;

  SELECT reaction_type INTO active_type
  FROM public.forum_reaction WHERE user_id = actor AND post_id = p_post_id;

  SELECT count(*)::integer INTO total
  FROM public.forum_reaction WHERE post_id = p_post_id;

  RETURN jsonb_build_object(
    'postId', p_post_id::text,
    'liked', active_type IS NOT NULL,
    'reactionType', active_type,
    'count', total
  );
END $fn$;

CREATE FUNCTION public.novely_be07_save(p_post_id bigint, p_action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  post_status text;
  is_saved boolean := false;
  total_saved integer := 0;
BEGIN
  IF p_post_id IS NULL OR p_post_id <= 0 OR p_action IS NULL OR p_action NOT IN ('put', 'delete') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  PERFORM 1 FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(p_post_id);
  SELECT status INTO post_status FROM public.forum_post WHERE post_id = p_post_id;
  IF p_action <> 'delete' AND post_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;

  IF p_action = 'put' THEN
    INSERT INTO public.forum_saved_post (user_id, post_id)
    VALUES (actor, p_post_id)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.forum_saved_post WHERE user_id = actor AND post_id = p_post_id;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.forum_saved_post WHERE user_id = actor AND post_id = p_post_id)
  INTO is_saved;

  SELECT count(*)::integer INTO total_saved
  FROM public.forum_saved_post s
  JOIN public.forum_post p ON p.post_id = s.post_id
  WHERE s.user_id = actor AND p.status = 'published';

  RETURN jsonb_build_object(
    'postId', p_post_id::text,
    'saved', is_saved,
    'savedCount', total_saved
  );
END $fn$;

CREATE FUNCTION public.novely_be07_view(p_post_id bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE updated_views integer;
BEGIN
  IF p_post_id IS NULL OR p_post_id <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  UPDATE public.forum_post
  SET view_count = view_count + 1
  WHERE post_id = p_post_id AND status = 'published'
  RETURNING view_count INTO updated_views;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;

  RETURN jsonb_build_object('postId', p_post_id::text, 'views', updated_views);
END $fn$;

CREATE FUNCTION public.novely_be07_report(p_post_id bigint, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  owner_id integer;
  post_status text;
  rep record;
BEGIN
  IF p_post_id IS NULL OR p_post_id <= 0 OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  PERFORM 1 FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(p_post_id);
  SELECT user_id, status INTO owner_id, post_status FROM public.forum_post WHERE post_id = p_post_id;
  IF NOT FOUND OR post_status <> 'published' THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;
  IF owner_id = actor THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.forum_report
    WHERE user_id = actor AND post_id = p_post_id AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'ALREADY_REPORTED' USING ERRCODE='P0001';
  END IF;

  INSERT INTO public.forum_report (user_id, post_id, reason)
  VALUES (actor, p_post_id, btrim(p_reason))
  RETURNING report_id, post_id, status, created_at INTO rep;

  RETURN jsonb_build_object(
    'reportId', rep.report_id::text,
    'postId', rep.post_id::text,
    'status', rep.status,
    'createdAt', rep.created_at
  );
END $fn$;

CREATE FUNCTION public.novely_be07_user_posts(p_user_id integer, p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE lim integer := COALESCE(p_limit, 20);
  items jsonb;
BEGIN
  IF p_user_id IS NULL OR p_user_id <= 0 OR lim NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  SELECT COALESCE(jsonb_agg(x.dto ORDER BY x.created_at DESC, x.post_id DESC), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      p.post_id,
      p.created_at,
      jsonb_build_object(
        'id', p.post_id::text,
        'title', p.title,
        'content', p.content,
        'spoiler', p.spoiler,
        'createdAt', p.created_at,
        'updatedAt', p.updated_at,
        'category', jsonb_build_object('slug', c.slug, 'name', c.name, 'label', COALESCE(c.label, c.name))
      ) AS dto
    FROM public.forum_post p
    JOIN public.forum_category c ON c.category_id = p.category_id
    WHERE p.user_id = p_user_id AND p.status = 'published'
    ORDER BY p.created_at DESC, p.post_id DESC
    LIMIT lim
  ) x;

  RETURN items;
END $fn$;

-- Remove PUBLIC and named default grants from these eight Forum functions only.
DO $acl$
DECLARE f record; g record;
BEGIN
  FOR f IN
    SELECT p.oid, p.proowner
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'novely_be07_categories',
        'novely_be07_posts',
        'novely_be07_comments',
        'novely_be07_reaction',
        'novely_be07_save',
        'novely_be07_view',
        'novely_be07_report',
        'novely_be07_user_posts'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO __NOVELY_BE07_OWNER__', f.oid::regprocedure);
    FOR g IN
      SELECT DISTINCT a.grantee
      FROM pg_proc p, LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
      WHERE p.oid = f.oid AND a.grantee <> p.proowner
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %s', f.oid::regprocedure,
        CASE WHEN g.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee)) END);
    END LOOP;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO __NOVELY_BE07_ROLE__', f.oid::regprocedure);
  END LOOP;
END $acl$;
