-- Candidate controlled recovery BE05 -> exact BE04 personal ACL/policies. Executor owns transaction.
DROP POLICY be05_read ON public.bookshelves;
DROP POLICY be05_insert ON public.bookshelves;
DROP POLICY be05_update ON public.bookshelves;
DROP POLICY be05_delete ON public.bookshelves;
DROP POLICY be05_read ON public.reading_progress;
DROP POLICY be05_insert ON public.reading_progress;
DROP POLICY be05_update ON public.reading_progress;
DROP POLICY be05_delete ON public.reading_progress;
REVOKE SELECT(user_id,saved_at,reading_status,updated_at),INSERT(user_id,novel_id,reading_status),UPDATE(reading_status,updated_at) ON public.bookshelves FROM __NOVELY_BE05_ROLE__;
REVOKE SELECT(user_id,progress_percent,scroll_position,last_read_at),INSERT(user_id,novel_id,chapter_id,progress_percent,scroll_position,last_read_at),UPDATE(progress_percent,scroll_position,last_read_at) ON public.reading_progress FROM __NOVELY_BE05_ROLE__;
CREATE POLICY be04_descendant_delete ON public.bookshelves AS PERMISSIVE FOR DELETE TO __NOVELY_BE05_ROLE__ USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = bookshelves.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY be04_read ON public.bookshelves AS PERMISSIVE FOR SELECT TO __NOVELY_BE05_ROLE__ USING(true);
CREATE POLICY be04_descendant_delete ON public.reading_progress AS PERMISSIVE FOR DELETE TO __NOVELY_BE05_ROLE__ USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = reading_progress.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text)))))))));
CREATE POLICY be04_progress_null ON public.reading_progress AS PERMISSIVE FOR UPDATE TO __NOVELY_BE05_ROLE__ USING((EXISTS ( SELECT
   FROM novels n
  WHERE ((n.novel_id = reading_progress.novel_id) AND ((n.author_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) OR (EXISTS ( SELECT
           FROM users u
          WHERE ((u.user_id = (NULLIF(current_setting('novely.actor_id'::text, true), ''::text))::integer) AND ((u.role)::text = 'admin'::text))))))))) WITH CHECK((chapter_id IS NULL));
CREATE POLICY be04_read ON public.reading_progress AS PERMISSIVE FOR SELECT TO __NOVELY_BE05_ROLE__ USING(true);
DROP FUNCTION public.novely_be05_bookshelf_count(integer);
DROP FUNCTION public.novely_be05_reader_count(integer);
