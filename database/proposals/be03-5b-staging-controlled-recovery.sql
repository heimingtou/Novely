-- Controlled Staging recovery. Stop application/pool first. Review before use.
-- External TLS/host/project attestation required. Default marker interlock + ROLLBACK.
BEGIN;
DO $guard$ BEGIN
 IF current_database()<>'postgres' OR current_setting('novely.reviewed_staging_target',true) IS DISTINCT FROM 'bcttdqldlvqtmepxhxwz' THEN RAISE EXCEPTION 'Staging recovery interlock'; END IF;
 IF EXISTS(SELECT FROM pg_class WHERE relowner=(SELECT oid FROM pg_roles WHERE rolname='novely_auth_staging')) THEN RAISE EXCEPTION 'Unexpected role ownership; manual review required'; END IF;
END $guard$;
ALTER ROLE novely_auth_staging NOLOGIN;
DROP POLICY "novely_auth_staging_follows_delete" ON public."follows";
DROP POLICY "novely_auth_staging_follows_insert" ON public."follows";
DROP POLICY "novely_auth_staging_follows_read" ON public."follows";
DROP POLICY "novely_auth_staging_novels_read" ON public."novels";
DROP POLICY "novely_auth_staging_profiles_insert" ON public."profiles";
DROP POLICY "novely_auth_staging_profiles_read" ON public."profiles";
DROP POLICY "novely_auth_staging_profiles_update" ON public."profiles";
DROP POLICY "novely_auth_staging_reviews_read" ON public."reviews";
DROP POLICY "novely_auth_staging_users_read" ON public."users";
DROP POLICY "novely_auth_staging_users_register" ON public."users";
DROP POLICY "novely_auth_staging_users_update" ON public."users";
REVOKE SELECT(user_id,username,email,password_hash,role,level,created_at,count_following,count_follower) ON public.users FROM novely_auth_staging;
REVOKE INSERT(username,email,password_hash) ON public.users FROM novely_auth_staging;
REVOKE UPDATE(username,email,updated_at,count_following,count_follower) ON public.users FROM novely_auth_staging;
REVOKE SELECT(user_id,avatar,bio,birthday,gender,phone_number,fb_link) ON public.profiles FROM novely_auth_staging;
REVOKE INSERT(user_id,avatar,bio,birthday,gender,phone_number,fb_link) ON public.profiles FROM novely_auth_staging;
REVOKE UPDATE(avatar,bio,birthday,gender,phone_number,fb_link) ON public.profiles FROM novely_auth_staging;
REVOKE SELECT(follower_id,follow_id,created_at) ON public.follows FROM novely_auth_staging;
REVOKE INSERT(follower_id,follow_id,created_at) ON public.follows FROM novely_auth_staging;
REVOKE DELETE ON public.follows FROM novely_auth_staging;
REVOKE SELECT(novel_id,author_id,title,slug,description,cover_url,status,count_chapter,published,updated_at,last_chapter_at) ON public.novels FROM novely_auth_staging;
REVOKE SELECT(review_id,user_id,novel_id,rating,content,created_at) ON public.reviews FROM novely_auth_staging;
REVOKE USAGE ON SCHEMA public FROM novely_auth_staging;
REVOKE CONNECT ON DATABASE postgres FROM novely_auth_staging;
DROP ROLE novely_auth_staging;
ROLLBACK;
