-- Candidate only. Apply inside an audited transaction on BE08 Admin/Analytics activation.
-- Strict search_path: pg_catalog, public, pg_temp. Every function enforces actor role = 'admin'.

CREATE FUNCTION public.novely_be08_analytics_overview(
  p_days integer DEFAULT 30
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text;
  days_window integer := COALESCE(p_days, 30);
  v_users integer := 0;
  v_published integer := 0;
  v_drafts integer := 0;
  v_chapters integer := 0;
  v_views bigint := 0;
  v_comments integer := 0;
  v_reviews integer := 0;
  v_forum_posts integer := 0;
  v_pending_reports integer := 0;
  v_daily jsonb;
  v_top jsonb;
  v_genres jsonb;
BEGIN
  SELECT role INTO viewer_role FROM public.users WHERE user_id = actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;
  IF days_window NOT BETWEEN 7 AND 90 THEN RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001'; END IF;

  SELECT count(*)::integer INTO v_users FROM public.users;
  SELECT count(*) FILTER (WHERE published = true)::integer,
         count(*) FILTER (WHERE published = false)::integer
  INTO v_published, v_drafts FROM public.novels;
  SELECT count(*)::integer INTO v_chapters FROM public.chapters WHERE status = 'published';
  SELECT COALESCE(sum(view), 0)::bigint INTO v_views FROM public.interact_novel;
  SELECT count(*)::integer INTO v_comments FROM public.comments WHERE deleted_at IS NULL;
  SELECT count(*)::integer INTO v_reviews FROM public.reviews;
  SELECT count(*)::integer INTO v_forum_posts FROM public.forum_post WHERE status = 'published';
  SELECT count(*)::integer INTO v_pending_reports FROM public.forum_report WHERE status = 'pending';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'day', d.day::text,
    'views', d.views,
    'likes', d.likes
  ) ORDER BY d.day ASC), '[]'::jsonb)
  INTO v_daily
  FROM (
    SELECT ind.day, COALESCE(sum(ind.count_view), 0)::bigint AS views, COALESCE(sum(ind.count_like), 0)::bigint AS likes
    FROM public.interact_novel_day ind
    WHERE ind.day >= (CURRENT_DATE - (days_window - 1))
    GROUP BY ind.day
    ORDER BY ind.day ASC
  ) d;

  SELECT COALESCE(jsonb_agg(row_json ORDER BY row_views DESC, row_id ASC), '[]'::jsonb)
  INTO v_top
  FROM (
    SELECT
      n.novel_id AS row_id,
      COALESCE(i.view, 0) AS row_views,
      jsonb_build_object(
        'novelId', n.novel_id,
        'slug', n.slug,
        'title', n.title,
        'authorName', u.username,
        'views', COALESCE(i.view, 0),
        'likes', n.count_like,
        'chapterCount', n.count_chapter
      ) AS row_json
    FROM public.novels n
    JOIN public.users u ON u.user_id = n.author_id
    LEFT JOIN public.interact_novel i ON i.novel_id = n.novel_id
    WHERE n.published = true
    ORDER BY COALESCE(i.view, 0) DESC, n.count_like DESC, n.novel_id ASC
    LIMIT 5
  ) top_sub;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'name', g.name,
    'slug', g.slug,
    'novelCount', (
      SELECT count(*)::integer FROM public.novel_genres ng
      JOIN public.novels n ON n.novel_id = ng.novel_id
      WHERE ng.genre_id = g.genre_id AND n.published = true
    )
  ) ORDER BY g.genre_id ASC), '[]'::jsonb)
  INTO v_genres
  FROM public.genres g;

  RETURN jsonb_build_object(
    'windowDays', days_window,
    'totals', jsonb_build_object(
      'users', v_users,
      'publishedNovels', v_published,
      'draftNovels', v_drafts,
      'chapters', v_chapters,
      'totalViews', v_views,
      'comments', v_comments,
      'reviews', v_reviews,
      'forumPosts', v_forum_posts,
      'pendingReports', v_pending_reports
    ),
    'dailySeries', v_daily,
    'topNovels', v_top,
    'genreDistribution', v_genres
  );
END $fn$;

CREATE FUNCTION public.novely_be08_users_list(
  p_query text DEFAULT '',
  p_role text DEFAULT 'all',
  p_page integer DEFAULT 1,
  p_limit integer DEFAULT 20
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text;
  clean_query text := NULLIF(btrim(p_query), '');
  escaped_query text := NULL;
  role_filter text := COALESCE(NULLIF(btrim(p_role), ''), 'all');
  total integer := 0;
  items jsonb;
BEGIN
  SELECT role INTO viewer_role FROM public.users WHERE user_id = actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;

  IF role_filter NOT IN ('all', 'reader', 'author', 'admin')
    OR p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF clean_query IS NOT NULL THEN
    escaped_query := replace(replace(replace(clean_query, '\', '\\'), '%', '\%'), '_', '\_');
  END IF;

  SELECT count(*)::integer INTO total
  FROM public.users u
  WHERE (role_filter = 'all' OR u.role = role_filter)
    AND (escaped_query IS NULL OR u.username ILIKE '%' || escaped_query || '%' ESCAPE '\'
      OR u.email ILIKE '%' || escaped_query || '%' ESCAPE '\');

  SELECT COALESCE(jsonb_agg(row_json ORDER BY row_id DESC), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      u.user_id AS row_id,
      jsonb_build_object(
        'id', u.user_id,
        'username', u.username,
        'email', u.email,
        'role', u.role,
        'level', u.level,
        'emailVerified', u.email_verified,
        'createdAt', u.created_at,
        'novelCount', (SELECT count(*)::integer FROM public.novels n WHERE n.author_id = u.user_id)
      ) AS row_json
    FROM public.users u
    WHERE (role_filter = 'all' OR u.role = role_filter)
      AND (escaped_query IS NULL OR u.username ILIKE '%' || escaped_query || '%' ESCAPE '\'
        OR u.email ILIKE '%' || escaped_query || '%' ESCAPE '\')
    ORDER BY u.user_id DESC
    LIMIT p_limit OFFSET (p_page - 1) * p_limit
  ) sub;

  RETURN jsonb_build_object(
    'data', items,
    'meta', jsonb_build_object(
      'page', p_page,
      'limit', p_limit,
      'total', total,
      'totalPages', CASE WHEN total = 0 THEN 0 ELSE ((total + p_limit - 1) / p_limit) END
    )
  );
END $fn$;

CREATE FUNCTION public.novely_be08_user_role(
  p_target_user_id integer,
  p_role text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text;
  updated_row record;
BEGIN
  SELECT role INTO viewer_role FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;

  IF p_target_user_id IS NULL OR p_target_user_id <= 0 OR p_role IS NULL OR p_role NOT IN ('reader', 'author', 'admin') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_target_user_id = actor AND p_role <> 'admin' THEN
    RAISE EXCEPTION 'SELF_DEMOTION_FORBIDDEN' USING ERRCODE='P0001';
  END IF;

  UPDATE public.users
  SET role = p_role, updated_at = pg_catalog.now()
  WHERE user_id = p_target_user_id
  RETURNING user_id, username, email, role, updated_at INTO updated_row;

  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;

  RETURN jsonb_build_object(
    'id', updated_row.user_id,
    'username', updated_row.username,
    'email', updated_row.email,
    'role', updated_row.role,
    'updatedAt', updated_row.updated_at
  );
END $fn$;

CREATE FUNCTION public.novely_be08_novels_list(
  p_query text DEFAULT '',
  p_published text DEFAULT 'all',
  p_page integer DEFAULT 1,
  p_limit integer DEFAULT 20
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text;
  clean_query text := NULLIF(btrim(p_query), '');
  escaped_query text := NULL;
  pub_filter text := COALESCE(NULLIF(btrim(p_published), ''), 'all');
  total integer := 0;
  items jsonb;
BEGIN
  SELECT role INTO viewer_role FROM public.users WHERE user_id = actor;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;

  IF pub_filter NOT IN ('all', 'true', 'false')
    OR p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF clean_query IS NOT NULL THEN
    escaped_query := replace(replace(replace(clean_query, '\', '\\'), '%', '\%'), '_', '\_');
  END IF;

  SELECT count(*)::integer INTO total
  FROM public.novels n
  JOIN public.users u ON u.user_id = n.author_id
  WHERE (pub_filter = 'all' OR (pub_filter = 'true' AND n.published = true) OR (pub_filter = 'false' AND n.published = false))
    AND (escaped_query IS NULL OR n.title ILIKE '%' || escaped_query || '%' ESCAPE '\'
      OR u.username ILIKE '%' || escaped_query || '%' ESCAPE '\');

  SELECT COALESCE(jsonb_agg(row_json ORDER BY row_updated DESC, row_id DESC), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      n.updated_at AS row_updated,
      n.novel_id AS row_id,
      jsonb_build_object(
        'novelId', n.novel_id,
        'slug', n.slug,
        'title', n.title,
        'status', n.status,
        'published', n.published,
        'chapterCount', n.count_chapter,
        'likes', n.count_like,
        'views', COALESCE(i.view, 0),
        'updatedAt', n.updated_at,
        'author', jsonb_build_object('id', u.user_id, 'username', u.username)
      ) AS row_json
    FROM public.novels n
    JOIN public.users u ON u.user_id = n.author_id
    LEFT JOIN public.interact_novel i ON i.novel_id = n.novel_id
    WHERE (pub_filter = 'all' OR (pub_filter = 'true' AND n.published = true) OR (pub_filter = 'false' AND n.published = false))
      AND (escaped_query IS NULL OR n.title ILIKE '%' || escaped_query || '%' ESCAPE '\'
        OR u.username ILIKE '%' || escaped_query || '%' ESCAPE '\')
    ORDER BY n.updated_at DESC, n.novel_id DESC
    LIMIT p_limit OFFSET (p_page - 1) * p_limit
  ) sub;

  RETURN jsonb_build_object(
    'data', items,
    'meta', jsonb_build_object(
      'page', p_page,
      'limit', p_limit,
      'total', total,
      'totalPages', CASE WHEN total = 0 THEN 0 ELSE ((total + p_limit - 1) / p_limit) END
    )
  );
END $fn$;

CREATE FUNCTION public.novely_be08_novel_moderation(
  p_novel_id integer,
  p_action text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text;
  next_published boolean;
  updated_row record;
BEGIN
  SELECT role INTO viewer_role FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;

  IF p_novel_id IS NULL OR p_novel_id <= 0 OR p_action IS NULL OR p_action NOT IN ('publish', 'unpublish') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  next_published := (p_action = 'publish');

  UPDATE public.novels
  SET published = next_published, updated_at = pg_catalog.now()
  WHERE novel_id = p_novel_id
  RETURNING novel_id, slug, title, published, updated_at INTO updated_row;

  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;

  RETURN jsonb_build_object(
    'novelId', updated_row.novel_id,
    'slug', updated_row.slug,
    'title', updated_row.title,
    'published', updated_row.published,
    'updatedAt', updated_row.updated_at
  );
END $fn$;

CREATE FUNCTION public.novely_be08_reports(
  p_action text,
  p_report_id bigint DEFAULT NULL,
  p_status text DEFAULT 'all',
  p_hide_post boolean DEFAULT false,
  p_page integer DEFAULT 1,
  p_limit integer DEFAULT 20
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  viewer_role text;
  status_filter text := COALESCE(NULLIF(btrim(p_status), ''), 'all');
  target_post_id bigint;
  post_hidden boolean := false;
  total integer := 0;
  items jsonb;
BEGIN
  SELECT role INTO viewer_role FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001'; END IF;
  IF viewer_role <> 'admin' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='P0001'; END IF;

  IF p_action IS NULL OR p_action NOT IN ('list', 'resolve') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action = 'list' THEN
    IF status_filter NOT IN ('all', 'pending', 'resolved', 'dismissed')
      OR p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
      RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
    END IF;

    SELECT count(*)::integer INTO total
    FROM public.forum_report r
    WHERE status_filter = 'all' OR r.status = status_filter;

    SELECT COALESCE(jsonb_agg(row_json ORDER BY row_created DESC, row_id DESC), '[]'::jsonb)
    INTO items
    FROM (
      SELECT
        r.created_at AS row_created,
        r.report_id AS row_id,
        jsonb_build_object(
          'reportId', r.report_id::text,
          'reason', r.reason,
          'status', r.status,
          'createdAt', r.created_at,
          'reporter', jsonb_build_object('id', rep.user_id, 'username', rep.username),
          'post', jsonb_build_object(
            'id', p.post_id::text,
            'title', p.title,
            'status', p.status,
            'author', jsonb_build_object('id', pa.user_id, 'username', pa.username)
          )
        ) AS row_json
      FROM public.forum_report r
      JOIN public.users rep ON rep.user_id = r.user_id
      JOIN public.forum_post p ON p.post_id = r.post_id
      JOIN public.users pa ON pa.user_id = p.user_id
      WHERE status_filter = 'all' OR r.status = status_filter
      ORDER BY r.created_at DESC, r.report_id DESC
      LIMIT p_limit OFFSET (p_page - 1) * p_limit
    ) sub;

    RETURN jsonb_build_object(
      'data', items,
      'meta', jsonb_build_object(
        'page', p_page,
        'limit', p_limit,
        'total', total,
        'totalPages', CASE WHEN total = 0 THEN 0 ELSE ((total + p_limit - 1) / p_limit) END
      )
    );
  END IF;

  IF p_report_id IS NULL OR p_report_id <= 0 OR p_status IS NULL OR p_status NOT IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  UPDATE public.forum_report
  SET status = p_status
  WHERE report_id = p_report_id
  RETURNING post_id INTO target_post_id;

  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001'; END IF;

  IF COALESCE(p_hide_post, false) AND p_status = 'resolved' THEN
    UPDATE public.forum_post
    SET status = 'hidden', updated_at = pg_catalog.now()
    WHERE post_id = target_post_id AND status = 'published';
    post_hidden := FOUND;
  END IF;

  RETURN jsonb_build_object(
    'reportId', p_report_id::text,
    'status', p_status,
    'postId', target_post_id::text,
    'postHidden', post_hidden
  );
END $fn$;

ALTER FUNCTION public.novely_be08_analytics_overview(integer) OWNER TO __NOVELY_BE08_OWNER__;
ALTER FUNCTION public.novely_be08_users_list(text, text, integer, integer) OWNER TO __NOVELY_BE08_OWNER__;
ALTER FUNCTION public.novely_be08_user_role(integer, text) OWNER TO __NOVELY_BE08_OWNER__;
ALTER FUNCTION public.novely_be08_novels_list(text, text, integer, integer) OWNER TO __NOVELY_BE08_OWNER__;
ALTER FUNCTION public.novely_be08_novel_moderation(integer, text) OWNER TO __NOVELY_BE08_OWNER__;
ALTER FUNCTION public.novely_be08_reports(text, bigint, text, boolean, integer, integer) OWNER TO __NOVELY_BE08_OWNER__;

REVOKE ALL ON FUNCTION public.novely_be08_analytics_overview(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be08_users_list(text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be08_user_role(integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be08_novels_list(text, text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be08_novel_moderation(integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be08_reports(text, bigint, text, boolean, integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.novely_be08_analytics_overview(integer) TO __NOVELY_BE08_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be08_users_list(text, text, integer, integer) TO __NOVELY_BE08_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be08_user_role(integer, text) TO __NOVELY_BE08_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be08_novels_list(text, text, integer, integer) TO __NOVELY_BE08_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be08_novel_moderation(integer, text) TO __NOVELY_BE08_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be08_reports(text, bigint, text, boolean, integer, integer) TO __NOVELY_BE08_ROLE__;
