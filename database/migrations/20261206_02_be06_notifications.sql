-- Additive BE06.7 migration: persistent notifications table.
-- Additive only; does not alter existing tables or BE01-BE06 / BE07 objects.

CREATE TABLE IF NOT EXISTS public.notifications (
  notification_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  user_id integer NOT NULL,
  actor_id integer,
  type character varying(40) NOT NULL,
  title character varying(160) NOT NULL,
  body text,
  href character varying(300),
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT notifications_pkey PRIMARY KEY (notification_id),
  CONSTRAINT notifications_type_check CHECK (
    type IN ('follow', 'novel_like', 'chapter_comment', 'comment_reply', 'novel_review', 'forum_comment', 'forum_reaction', 'system')
  ),
  CONSTRAINT notifications_title_check CHECK (char_length(TRIM(BOTH FROM title)) BETWEEN 1 AND 160),
  CONSTRAINT notifications_body_check CHECK (body IS NULL OR char_length(body) <= 1000),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_actor FOREIGN KEY (actor_id) REFERENCES public.users(user_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS notifications_user_read_created_idx
  ON public.notifications (user_id, is_read, created_at DESC, notification_id DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
