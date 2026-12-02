-- PROPOSED READ ONLY evidence, NOT executed in PC02.2. Separate cloud approval required.
-- Approved executor must pin Production project/host/TLS/username independently.
-- Keep results outside Git; no email, username, password hash, title or content.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL timezone='UTC';
DO $target$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
  OR current_setting('server_version_num')::integer<>170012
  OR current_setting('novely.pc02_3_project',true) IS DISTINCT FROM 'sctbtzvlzrhrhqveceln'
  OR (NULLIF(current_setting('supabase.project_ref',true),'') IS NOT NULL
   AND current_setting('supabase.project_ref',true)<>'sctbtzvlzrhrhqveceln') THEN
  RAISE EXCEPTION 'STOP: separately approved READ ONLY Production audit required'; END IF;
END $target$;

-- Narrow identifiers/timestamps for the missing records only, not all novels.
-- 09:13 UTC is the reported historical minute, not a proven per-row lineage.
SELECT n.novel_id,n.created_at,n.published,n.status,
 count(c.chapter_id) AS chapters,
 count(c.chapter_id) FILTER(WHERE c.status='published') AS published_chapters,
 COALESCE(sum(c.count_view),0)::text AS chapter_views,
 (SELECT count(*) FROM public.interact_novel_day d WHERE d.novel_id=n.novel_id) AS retained_daily_rows,
 (SELECT COALESCE(sum(d.count_view),0)::text FROM public.interact_novel_day d WHERE d.novel_id=n.novel_id) AS retained_daily_views,
 min(c.created_at) AS first_chapter_created_at,
 n.created_at>=TIMESTAMPTZ '2026-11-27 09:13:00+00' AS created_since_reported_audit_minute
FROM public.novels n LEFT JOIN public.interact_novel i USING(novel_id)
 LEFT JOIN public.chapters c USING(novel_id)
WHERE i.novel_id IS NULL GROUP BY n.novel_id,n.created_at,n.published,n.status ORDER BY n.novel_id;

WITH rollup AS (
 SELECT i.novel_id,i.view,COALESCE(sum(d.count_view),0) AS daily_views,
  min(d.day) AS first_day,max(d.day) AS last_day
 FROM public.interact_novel i LEFT JOIN public.interact_novel_day d USING(novel_id)
 GROUP BY i.novel_id,i.view
)
SELECT count(*) AS statistics_rows,count(*) FILTER(WHERE view=daily_views) AS equal,
 count(*) FILTER(WHERE view>daily_views) AS lifetime_greater,
 count(*) FILTER(WHERE view<daily_views) AS daily_greater,
 min(first_day) AS first_day,max(last_day) AS last_day
FROM rollup;

-- Timestamp evidence about the retained daily series, not an assertion of retention policy.
SELECT min(day) AS first_day,max(day) AS last_day,count(DISTINCT day) AS retained_days,
 count(*) AS daily_rows,COALESCE(sum(count_view),0)::text AS total_retained_daily_views
FROM public.interact_novel_day;
ROLLBACK;
