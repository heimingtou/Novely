-- Exact net-new objects only; executor first stops Social traffic and audits receipts.
DROP FUNCTION public.novely_be06_view(integer);
DROP FUNCTION public.novely_be06_reviews(text,integer,integer,text,integer,integer);
DROP FUNCTION public.novely_be06_comments(text,bigint,text,bigint,integer,integer);
DROP FUNCTION public.novely_be06_like(text,integer,text);
-- No data rollback, DROP OWNED, CASCADE, broad REVOKE or policy changes.
