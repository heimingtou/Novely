-- DRAFT FOR REVIEW ONLY. NOT EXECUTED ON CLOUD. No password, LOGIN activation or COMMIT.
-- External executor MUST verify TLS+CA, approved pooler hostname and username
-- postgres.bcttdqldlvqtmepxhxwz. The optional project_ref GUC is NULL on this pooler.
-- The marker below is an approval interlock, NOT proof of project identity.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

DO $preconditions$
BEGIN
  IF current_setting('novely.reviewed_staging_target',true) IS DISTINCT FROM 'bcttdqldlvqtmepxhxwz'
    OR current_database()<>'postgres' OR current_user<>'postgres'
    OR current_setting('server_version_num')::integer<>170012
    OR (NULLIF(current_setting('supabase.project_ref',true),'') IS NOT NULL
      AND current_setting('supabase.project_ref',true)<>'bcttdqldlvqtmepxhxwz') THEN
    RAISE EXCEPTION 'STOP: approval interlock or reviewed Staging identity not satisfied';
  END IF;
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='novely_auth_staging') THEN
    RAISE EXCEPTION 'STOP: role already exists; audit instead of changing it';
  END IF;
  IF (SELECT count(*) FROM pg_tables WHERE schemaname='public')<>21
    OR (SELECT count(*) FROM pg_tables WHERE schemaname='public'
      AND tablename IN ('users','profiles','follows','novels','reviews'))<>5
    OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname IN ('users','profiles','follows','novels','reviews')
        AND (NOT c.relrowsecurity OR pg_get_userbyid(c.relowner)<>'postgres'))
    OR EXISTS(SELECT FROM pg_policies WHERE schemaname='public') THEN
    RAISE EXCEPTION 'STOP: schema/RLS/owner/policy baseline changed; repeat read-only audit';
  END IF;
  IF EXISTS(SELECT FROM pg_namespace n CROSS JOIN LATERAL
      aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
      WHERE n.nspname='public' AND a.grantee=0 AND a.privilege_type='CREATE') THEN
    RAISE EXCEPTION 'STOP: inherited PUBLIC schema CREATE';
  END IF;
  IF EXISTS(SELECT FROM pg_namespace n CROSS JOIN LATERAL
      aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
      WHERE n.nspname !~ '^pg_' AND n.nspname NOT IN ('public','information_schema')
      AND a.grantee=0 AND a.privilege_type IN ('USAGE','CREATE')) THEN
    RAISE EXCEPTION 'STOP: unexpected inherited non-public schema access';
  END IF;
  IF EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
      WHERE n.nspname='public' AND p.prosecdef AND a.grantee=0 AND a.privilege_type='EXECUTE'
      AND p.oid<>'public.rls_auto_enable()'::regprocedure) THEN
    RAISE EXCEPTION 'STOP: unknown PUBLIC SECURITY DEFINER function';
  END IF;
  IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a
      WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f') AND a.grantee=0) THEN
    RAISE EXCEPTION 'STOP: unexpected PUBLIC relation grants';
  END IF;
  IF (SELECT prosecdef OR encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')<>
      '1817c4cf7752d04a046e021cea6256f27e78dd8015add28541a1400e59bc0638'
      FROM pg_proc WHERE oid='public.trg_follows_count()'::regprocedure)
    OR (SELECT prosecdef OR encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')<>
      'e010f2b6be1ca949cc7b87276cee1edd2e4e81f06a6cb4b37febfae5067bdf1c'
      FROM pg_proc WHERE oid='public.set_updated_at()'::regprocedure) THEN
    RAISE EXCEPTION 'STOP: invoker trigger code changed';
  END IF;
  IF (SELECT NOT prosecdef OR prorettype<>'event_trigger'::regtype
      OR pg_get_userbyid(proowner)<>'postgres' OR proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']
      OR encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')<>
        'b21d88816c445d14cef5032c3cd4abaebc1db2001fcb3435022ab6b496182ca4'
      FROM pg_proc WHERE oid='public.rls_auto_enable()'::regprocedure)
    OR NOT EXISTS(SELECT FROM pg_event_trigger WHERE evtname='ensure_rls'
      AND evtfoid='public.rls_auto_enable()'::regprocedure AND evtevent='ddl_command_end'
      AND evtenabled='O' AND evttags=ARRAY['CREATE TABLE','CREATE TABLE AS','SELECT INTO']) THEN
    RAISE EXCEPTION 'STOP: reviewed platform event trigger changed';
  END IF;
END;
$preconditions$;

-- Remains NOLOGIN until separately approved credential provisioning has passed
-- post-grant verification. Generate password in memory outside this SQL file.
CREATE ROLE novely_auth_staging NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5;
GRANT CONNECT ON DATABASE postgres TO novely_auth_staging;
GRANT USAGE ON SCHEMA public TO novely_auth_staging;
ALTER ROLE novely_auth_staging IN DATABASE postgres SET timezone='UTC';
ALTER ROLE novely_auth_staging IN DATABASE postgres SET search_path=pg_catalog,public,pg_temp;
ALTER ROLE novely_auth_staging IN DATABASE postgres SET statement_timeout='15s';
ALTER ROLE novely_auth_staging IN DATABASE postgres SET default_transaction_read_only=off;

GRANT SELECT(user_id,username,email,password_hash,role,level,created_at,count_following,count_follower),
  INSERT(username,email,password_hash), UPDATE(username,email,updated_at,count_following,count_follower)
  ON public.users TO novely_auth_staging;
GRANT SELECT(user_id,avatar,bio,birthday,gender,phone_number,fb_link),
  INSERT(user_id,avatar,bio,birthday,gender,phone_number,fb_link),
  UPDATE(avatar,bio,birthday,gender,phone_number,fb_link)
  ON public.profiles TO novely_auth_staging;
GRANT SELECT(follower_id,follow_id,created_at), INSERT(follower_id,follow_id,created_at), DELETE
  ON public.follows TO novely_auth_staging;
GRANT SELECT(novel_id,author_id,title,slug,description,cover_url,status,count_chapter,published,updated_at,last_chapter_at)
  ON public.novels TO novely_auth_staging;
GRANT SELECT(review_id,user_id,novel_id,rating,content,created_at)
  ON public.reviews TO novely_auth_staging;

-- Existing RLS is already ON. No FORCE/ENABLE toggle, ownership, membership,
-- global PUBLIC revoke, default ACL change, function change or sequence grant.
-- Policies name only the new backend role; existing Next/PostgREST roles unchanged.
CREATE POLICY novely_auth_staging_users_read ON public.users FOR SELECT TO novely_auth_staging USING(true);
CREATE POLICY novely_auth_staging_users_register ON public.users FOR INSERT TO novely_auth_staging
  WITH CHECK(role='reader' AND level=1 AND email_verified=false AND count_following=0 AND count_follower=0);
CREATE POLICY novely_auth_staging_users_update ON public.users FOR UPDATE TO novely_auth_staging
  USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer OR pg_trigger_depth()>0)
  WITH CHECK(pg_trigger_depth()>0 OR (user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer
    AND count_following=(SELECT u.count_following FROM public.users u WHERE u.user_id=users.user_id)
    AND count_follower=(SELECT u.count_follower FROM public.users u WHERE u.user_id=users.user_id)));
CREATE POLICY novely_auth_staging_profiles_read ON public.profiles FOR SELECT TO novely_auth_staging USING(true);
CREATE POLICY novely_auth_staging_profiles_insert ON public.profiles FOR INSERT TO novely_auth_staging
  WITH CHECK(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
CREATE POLICY novely_auth_staging_profiles_update ON public.profiles FOR UPDATE TO novely_auth_staging
  USING(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer)
  WITH CHECK(user_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
CREATE POLICY novely_auth_staging_follows_read ON public.follows FOR SELECT TO novely_auth_staging USING(true);
CREATE POLICY novely_auth_staging_follows_insert ON public.follows FOR INSERT TO novely_auth_staging
  WITH CHECK(follower_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
CREATE POLICY novely_auth_staging_follows_delete ON public.follows FOR DELETE TO novely_auth_staging
  USING(follower_id=NULLIF(current_setting('novely.actor_id',true),'')::integer);
-- The shared backend SQL role is trusted to read draft rows for owner requests.
-- Current Express queries enforce published/owner DTO and filter reviews after LIMIT.
-- These policies do NOT expose drafts/PII to anon/authenticated or browser SQL users.
CREATE POLICY novely_auth_staging_novels_read ON public.novels FOR SELECT TO novely_auth_staging USING(true);
CREATE POLICY novely_auth_staging_reviews_read ON public.reviews FOR SELECT TO novely_auth_staging USING(true);

-- After explicit approval: audit effective PUBLIC/membership/column grants, all 11
-- policy expressions, function fingerprints, denied operations and LOGIN/TLS tests
-- on PG17. Do NOT turn this ROLLBACK into COMMIT without a reviewed apply procedure.
ROLLBACK;
