-- BE07 Forum expansion migration for PostgreSQL 17+.
-- Idempotent additive expansion over the 21-table transition schema (or 19-table target).
-- Execute inside an explicit single transaction with ON_ERROR_STOP=1 after review.
-- Do not run prisma db push or reset against cloud databases.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Extend forum_category with slug, label, icon, sort_order and seed canonical categories.
ALTER TABLE public.forum_category
  ADD COLUMN IF NOT EXISTS slug character varying,
  ADD COLUMN IF NOT EXISTS label character varying,
  ADD COLUMN IF NOT EXISTS icon character varying NOT NULL DEFAULT 'chat',
  ADD COLUMN IF NOT EXISTS sort_order smallint NOT NULL DEFAULT 0;

INSERT INTO public.forum_category (slug, name, label, icon, description, sort_order)
VALUES
  ('novel-discussion', 'Novel Discussion', 'Thảo luận truyện', 'book', 'Cùng nói về những trang sách khiến bạn nhớ mãi.', 1),
  ('theory', 'Theory', 'Giả thuyết', 'brain', 'Một chi tiết nhỏ, một cách nhìn hoàn toàn mới.', 2),
  ('writer-corner', 'Writer Corner', 'Góc tác giả', 'pen', 'Chia sẻ hành trình viết và những điều phía sau câu chữ.', 3),
  ('find-a-novel', 'Find a Novel', 'Tìm truyện', 'search', 'Tìm lại một câu chuyện, khám phá một cuốn sách mới.', 4),
  ('promote-your-novel', 'Promote Your Novel', 'Giới thiệu tác phẩm', 'megaphone', 'Giới thiệu câu chuyện bạn đã dành tâm huyết để viết.', 5),
  ('creative-corner', 'Creative Corner', 'Góc sáng tạo', 'palette', 'Những sáng tạo được khơi nguồn từ trang sách.', 6),
  ('general', 'General', 'Chuyện trò', 'chat', 'Một chỗ ngồi nhỏ cho những người thích đọc.', 7),
  ('help', 'Help', 'Hỏi đáp', 'help', 'Hỏi một câu, cùng tìm một lời giải.', 8)
ON CONFLICT (name) DO UPDATE SET
  slug = EXCLUDED.slug,
  label = EXCLUDED.label,
  icon = EXCLUDED.icon,
  description = EXCLUDED.description,
  sort_order = EXCLUDED.sort_order;

UPDATE public.forum_category
SET slug = COALESCE(
  NULLIF(trim(BOTH '-' FROM regexp_replace(lower(trim(name)), '[^a-z0-9]+', '-', 'g')), ''),
  'category-' || category_id::text
)
WHERE slug IS NULL;

UPDATE public.forum_category
SET label = name
WHERE label IS NULL;

ALTER TABLE public.forum_category
  ALTER COLUMN slug SET NOT NULL;

DO $category_constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.forum_category'::regclass AND conname = 'forum_category_slug_key'
  ) THEN
    ALTER TABLE public.forum_category ADD CONSTRAINT forum_category_slug_key UNIQUE (slug);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.forum_category'::regclass AND conname = 'forum_category_slug_check'
  ) THEN
    ALTER TABLE public.forum_category
      ADD CONSTRAINT forum_category_slug_check CHECK (slug::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text);
  END IF;
END;
$category_constraints$;

-- 2. Extend forum_post with novel_id, spoiler, view_count, edited_at.
ALTER TABLE public.forum_post
  ADD COLUMN IF NOT EXISTS novel_id integer,
  ADD COLUMN IF NOT EXISTS spoiler boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS edited_at timestamp with time zone;

DO $post_constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.forum_post'::regclass AND conname = 'fk_forum_post_novel'
  ) THEN
    ALTER TABLE public.forum_post
      ADD CONSTRAINT fk_forum_post_novel FOREIGN KEY (novel_id) REFERENCES public.novels(novel_id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.forum_post'::regclass AND conname = 'forum_post_view_count_check'
  ) THEN
    ALTER TABLE public.forum_post
      ADD CONSTRAINT forum_post_view_count_check CHECK (view_count >= 0);
  END IF;
END;
$post_constraints$;

CREATE INDEX IF NOT EXISTS forum_post_novel_idx
  ON public.forum_post (novel_id)
  WHERE novel_id IS NOT NULL;

-- Scope updated_at trigger on forum_post so view_count increments do not mark posts edited.
CREATE OR REPLACE TRIGGER trg_forum_post_updated_at
BEFORE UPDATE OF category_id, novel_id, title, content, spoiler, status ON public.forum_post
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Extend forum_comment with spoiler and soft-delete tombstone timestamp.
ALTER TABLE public.forum_comment
  ADD COLUMN IF NOT EXISTS spoiler boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamp with time zone;

-- 4. Create forum_saved_post for per-user saved posts with RLS enabled and no public grants.
CREATE TABLE IF NOT EXISTS public.forum_saved_post (
  user_id integer NOT NULL,
  post_id bigint NOT NULL,
  saved_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT forum_saved_post_pkey PRIMARY KEY (user_id, post_id),
  CONSTRAINT fk_forum_saved_post_user FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_forum_saved_post_post FOREIGN KEY (post_id) REFERENCES public.forum_post(post_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS forum_saved_post_user_saved_idx
  ON public.forum_saved_post (user_id, saved_at DESC);

CREATE INDEX IF NOT EXISTS forum_saved_post_post_idx
  ON public.forum_saved_post (post_id);

ALTER TABLE public.forum_saved_post ENABLE ROW LEVEL SECURITY;

DO $saved_post_acl$
DECLARE entry record; tbl_oid oid := 'public.forum_saved_post'::regclass; owner_oid oid;
BEGIN
  SELECT relowner INTO owner_oid FROM pg_class WHERE oid = tbl_oid;
  FOR entry IN
    SELECT DISTINCT a.grantee
    FROM pg_class c, LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
    WHERE c.oid = tbl_oid AND a.grantee <> owner_oid
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.forum_saved_post FROM %s',
      CASE WHEN entry.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(entry.grantee)) END);
  END LOOP;
  FOR entry IN
    SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.forum_saved_post FROM %I', entry.rolname);
  END LOOP;
END;
$saved_post_acl$;

NOTIFY pgrst, 'reload schema';
