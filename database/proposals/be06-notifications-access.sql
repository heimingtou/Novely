-- Candidate only. Apply inside an audited transaction after 20261206_02_be06_notifications.sql.
-- Strict search_path: pg_catalog, public, pg_temp. Never grant table DML to runtime roles directly.

CREATE FUNCTION public.novely_be06_notifications_list(
  p_unread_only boolean DEFAULT false,
  p_page integer DEFAULT 1,
  p_limit integer DEFAULT 20
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  only_unread boolean := COALESCE(p_unread_only, false);
  total integer := 0;
  unread_count integer := 0;
  items jsonb;
BEGIN
  PERFORM 1 FROM public.users WHERE user_id = actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001';
  END IF;

  IF p_page IS NULL OR p_page < 1 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  SELECT count(*)::integer INTO unread_count
  FROM public.notifications n
  WHERE n.user_id = actor AND n.is_read = false;

  SELECT count(*)::integer INTO total
  FROM public.notifications n
  WHERE n.user_id = actor AND (NOT only_unread OR n.is_read = false);

  SELECT COALESCE(jsonb_agg(row_json ORDER BY row_created DESC, row_id DESC), '[]'::jsonb)
  INTO items
  FROM (
    SELECT
      n.created_at AS row_created,
      n.notification_id AS row_id,
      jsonb_build_object(
        'id', n.notification_id::text,
        'type', n.type,
        'title', n.title,
        'body', n.body,
        'href', n.href,
        'isRead', n.is_read,
        'createdAt', n.created_at,
        'actor', CASE WHEN a.user_id IS NULL THEN NULL ELSE jsonb_build_object(
          'id', a.user_id,
          'username', a.username,
          'avatar', ap.avatar
        ) END
      ) AS row_json
    FROM public.notifications n
    LEFT JOIN public.users a ON a.user_id = n.actor_id
    LEFT JOIN public.profiles ap ON ap.user_id = a.user_id
    WHERE n.user_id = actor AND (NOT only_unread OR n.is_read = false)
    ORDER BY n.created_at DESC, n.notification_id DESC
    LIMIT p_limit OFFSET (p_page - 1) * p_limit
  ) sub;

  RETURN jsonb_build_object(
    'data', items,
    'meta', jsonb_build_object(
      'page', p_page,
      'limit', p_limit,
      'total', total,
      'totalPages', CASE WHEN total = 0 THEN 0 ELSE ((total + p_limit - 1) / p_limit) END,
      'unreadCount', unread_count
    )
  );
END $fn$;

CREATE FUNCTION public.novely_be06_notifications_read(
  p_action text,
  p_notification_id bigint DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  updated_count integer := 0;
  unread_count integer := 0;
  target_read boolean := true;
BEGIN
  PERFORM 1 FROM public.users WHERE user_id = actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE='P0001';
  END IF;

  IF p_action IS NULL OR p_action NOT IN ('mark_one', 'mark_all', 'delete') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action IN ('mark_one', 'delete') AND (p_notification_id IS NULL OR p_notification_id <= 0) THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF p_action = 'mark_one' THEN
    UPDATE public.notifications
    SET is_read = true
    WHERE notification_id = p_notification_id AND user_id = actor
    RETURNING is_read INTO target_read;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
    END IF;
    SELECT count(*)::integer INTO unread_count FROM public.notifications WHERE user_id = actor AND is_read = false;
    RETURN jsonb_build_object(
      'id', p_notification_id::text,
      'isRead', target_read,
      'unreadCount', unread_count
    );
  ELSIF p_action = 'mark_all' THEN
    UPDATE public.notifications
    SET is_read = true
    WHERE user_id = actor AND is_read = false;
    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN jsonb_build_object(
      'updatedCount', updated_count,
      'unreadCount', 0
    );
  ELSE
    DELETE FROM public.notifications
    WHERE notification_id = p_notification_id AND user_id = actor;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
    END IF;
    SELECT count(*)::integer INTO unread_count FROM public.notifications WHERE user_id = actor AND is_read = false;
    RETURN jsonb_build_object(
      'id', p_notification_id::text,
      'deleted', true,
      'unreadCount', unread_count
    );
  END IF;
END $fn$;

CREATE FUNCTION public.novely_be06_notifications_create(
  p_recipient_id integer,
  p_type text,
  p_title text,
  p_body text DEFAULT NULL,
  p_href text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE actor integer := NULLIF(current_setting('novely.actor_id', true), '')::integer;
  clean_title text := NULLIF(btrim(p_title), '');
  clean_body text := NULLIF(btrim(p_body), '');
  clean_href text := NULLIF(btrim(p_href), '');
  created_id bigint;
BEGIN
  IF p_recipient_id IS NULL OR p_recipient_id <= 0
    OR clean_title IS NULL OR char_length(clean_title) > 160
    OR (clean_body IS NOT NULL AND char_length(clean_body) > 1000)
    OR (clean_href IS NOT NULL AND (char_length(clean_href) > 300 OR left(clean_href, 1) <> '/' OR left(clean_href, 2) = '//'))
    OR p_type IS NULL OR p_type NOT IN ('follow', 'novel_like', 'chapter_comment', 'comment_reply', 'novel_review', 'forum_comment', 'forum_reaction', 'system') THEN
    RAISE EXCEPTION 'VALIDATION_ERROR' USING ERRCODE='P0001';
  END IF;

  IF actor IS NOT NULL AND actor = p_recipient_id THEN
    RETURN jsonb_build_object('skipped', true);
  END IF;

  PERFORM 1 FROM public.users WHERE user_id = p_recipient_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE='P0001';
  END IF;

  INSERT INTO public.notifications (user_id, actor_id, type, title, body, href)
  VALUES (p_recipient_id, actor, p_type, clean_title, clean_body, clean_href)
  RETURNING notification_id INTO created_id;

  RETURN jsonb_build_object('id', created_id::text, 'created', true);
END $fn$;

ALTER FUNCTION public.novely_be06_notifications_list(boolean, integer, integer) OWNER TO __NOVELY_BE06_OWNER__;
ALTER FUNCTION public.novely_be06_notifications_read(text, bigint) OWNER TO __NOVELY_BE06_OWNER__;
ALTER FUNCTION public.novely_be06_notifications_create(integer, text, text, text, text) OWNER TO __NOVELY_BE06_OWNER__;

REVOKE ALL ON FUNCTION public.novely_be06_notifications_list(boolean, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be06_notifications_read(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.novely_be06_notifications_create(integer, text, text, text, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.novely_be06_notifications_list(boolean, integer, integer) TO __NOVELY_BE06_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be06_notifications_read(text, bigint) TO __NOVELY_BE06_ROLE__;
GRANT EXECUTE ON FUNCTION public.novely_be06_notifications_create(integer, text, text, text, text) TO __NOVELY_BE06_ROLE__;
