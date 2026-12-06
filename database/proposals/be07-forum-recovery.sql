-- Exact net-new BE07 Forum objects only; executor first stops Forum traffic and audits receipts.
DROP FUNCTION IF EXISTS public.novely_be07_user_posts(integer, integer);
DROP FUNCTION IF EXISTS public.novely_be07_report(bigint, text);
DROP FUNCTION IF EXISTS public.novely_be07_view(bigint);
DROP FUNCTION IF EXISTS public.novely_be07_save(bigint, text);
DROP FUNCTION IF EXISTS public.novely_be07_reaction(bigint, text, text);
DROP FUNCTION IF EXISTS public.novely_be07_comments(text, bigint, text, bigint, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.novely_be07_posts(text, bigint, text, integer, text, text, boolean, text, text, boolean, integer, integer);
DROP FUNCTION IF EXISTS public.novely_be07_categories();
-- No data rollback, DROP OWNED, CASCADE, broad REVOKE or policy changes.
