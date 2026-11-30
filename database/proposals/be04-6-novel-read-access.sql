-- Candidate DELTA over accepted BE03 Auth Staging role. Executor owns transaction.
-- Do not execute on cloud without target/TLS/baseline/admission review and approval.
-- Replace __NOVELY_BE04_ROLE__ with audited quoted identifier; no PUBLIC grants.
-- Existing novels/reviews SELECT policies remain; all existing RLS flags unchanged.
GRANT SELECT(novel_id,author_id,title,slug,description,cover_url,status,published,updated_at,created_at,last_chapter_at,count_chapter,count_like,vip,upper18) ON public.novels TO __NOVELY_BE04_ROLE__;
GRANT SELECT(genre_id,name,slug) ON public.genres TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id,genre_id) ON public.novel_genres TO __NOVELY_BE04_ROLE__;
GRANT SELECT(chapter_id,novel_id,chapter_number,title,word_count,count_view,count_like,count_comment,published_at,status,content) ON public.chapters TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id,rating,review_id) ON public.reviews TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id) ON public.bookshelves TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id,view,under_eighteen,eighteen_to_thirty_five,over_thirty_five,age_unknown,male,female,gender_other) ON public.interact_novel TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id,day,count_view,count_like) ON public.interact_novel_day TO __NOVELY_BE04_ROLE__;
GRANT SELECT(novel_id) ON public.reading_progress TO __NOVELY_BE04_ROLE__;
GRANT SELECT(chapter_id,created_at,deleted_at) ON public.comments TO __NOVELY_BE04_ROLE__;

-- Backend LOGIN reads drafts for owner/admin routes, public services filter published.
-- Column grants omit comment/review private payload beyond pre-existing BE03 rights.
DO $read_policies$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['genres','novel_genres','chapters','bookshelves','interact_novel','interact_novel_day','reading_progress','comments'] LOOP
  EXECUTE format('CREATE POLICY be04_read ON public.%I FOR SELECT TO __NOVELY_BE04_ROLE__ USING(true)',tab);
 END LOOP;
END;
$read_policies$;
