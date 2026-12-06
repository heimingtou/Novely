-- Recovery script: remove only BE06.7 notification functions without dropping table data.

DROP FUNCTION IF EXISTS public.novely_be06_notifications_create(integer, text, text, text, text);
DROP FUNCTION IF EXISTS public.novely_be06_notifications_read(text, bigint);
DROP FUNCTION IF EXISTS public.novely_be06_notifications_list(boolean, integer, integer);
