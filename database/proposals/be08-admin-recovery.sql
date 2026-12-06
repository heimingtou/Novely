-- Recovery script: remove only BE08 admin/analytics functions cleanly.

DROP FUNCTION IF EXISTS public.novely_be08_reports(text, bigint, text, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.novely_be08_novel_moderation(integer, text);
DROP FUNCTION IF EXISTS public.novely_be08_novels_list(text, text, integer, integer);
DROP FUNCTION IF EXISTS public.novely_be08_user_role(integer, text);
DROP FUNCTION IF EXISTS public.novely_be08_users_list(text, text, integer, integer);
DROP FUNCTION IF EXISTS public.novely_be08_analytics_overview(integer);
