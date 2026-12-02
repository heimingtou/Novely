-- READ ONLY metadata only. Exclude ONLY reviewed net-new PC02 objects/grantee.
-- Same snapshot before/after/recovery; no role passwords or application rows.
WITH net_new_policies(table_name,policy_name) AS (VALUES
 ('bookshelves','pc02_be05_delete'),
 ('bookshelves','pc02_be05_insert'),
 ('bookshelves','pc02_be05_read'),
 ('bookshelves','pc02_be05_update'),
 ('chapter_contents','pc02_be04_contents_insert'),
 ('chapter_contents','pc02_be04_contents_read'),
 ('chapter_contents','pc02_be04_contents_update'),
 ('chapter_contents','pc02_be04_descendant_delete'),
 ('chapter_likes','pc02_be04_chapter_likes_read'),
 ('chapter_likes','pc02_be04_descendant_delete'),
 ('chapters','pc02_be04_chapters_delete'),
 ('chapters','pc02_be04_chapters_insert'),
 ('chapters','pc02_be04_chapters_update'),
 ('chapters','pc02_be04_read'),
 ('comments','pc02_be04_descendant_delete'),
 ('comments','pc02_be04_read'),
 ('follows','pc02_prod_follows_delete'),
 ('follows','pc02_prod_follows_insert'),
 ('follows','pc02_prod_follows_read'),
 ('genres','pc02_be04_read'),
 ('interact_novel','pc02_be04_descendant_delete'),
 ('interact_novel','pc02_be04_read'),
 ('interact_novel_day','pc02_be04_descendant_delete'),
 ('interact_novel_day','pc02_be04_read'),
 ('novel_genres','pc02_be04_genres_delete'),
 ('novel_genres','pc02_be04_genres_insert'),
 ('novel_genres','pc02_be04_read'),
 ('novel_likes','pc02_be04_descendant_delete'),
 ('novel_likes','pc02_be04_novel_likes_read'),
 ('novels','pc02_be04_novels_delete'),
 ('novels','pc02_be04_novels_update'),
 ('novels','pc02_prod_novels_read'),
 ('profiles','pc02_prod_profiles_insert'),
 ('profiles','pc02_prod_profiles_read'),
 ('profiles','pc02_prod_profiles_update'),
 ('reading_progress','pc02_be05_delete'),
 ('reading_progress','pc02_be05_insert'),
 ('reading_progress','pc02_be05_read'),
 ('reading_progress','pc02_be05_update'),
 ('reviews','pc02_be04_descendant_delete'),
 ('reviews','pc02_prod_reviews_read'),
 ('users','pc02_prod_users_read'),
 ('users','pc02_prod_users_register'),
 ('users','pc02_prod_users_update')),
net_new_functions(signature) AS (VALUES
 ('public.novely_be04_create_novel(text,text,text,text,text)'),
 ('public.novely_be05_bookshelf_count(integer)'),
 ('public.novely_be05_reader_count(integer)'),
 ('public.novely_be06_comments(text,bigint,text,bigint,integer,integer)'),
 ('public.novely_be06_like(text,integer,text)'),
 ('public.novely_be06_reviews(text,integer,integer,text,integer,integer)'),
 ('public.novely_be06_view(integer)')),
snapshot AS (
 SELECT jsonb_build_object(
  'roles',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.rolname) FROM (
   SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,
    rolreplication,rolbypassrls,rolconnlimit,rolvaliduntil
   FROM pg_roles WHERE rolname<>'novely_runtime_prod') x),
  'memberships',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.member,x.role,x.grantor,x.admin_option,x.inherit_option,x.set_option) FROM (
   SELECT member.rolname AS member,role.rolname AS role,pg_get_userbyid(m.grantor) AS grantor,m.admin_option,m.inherit_option,m.set_option
   FROM pg_auth_members m JOIN pg_roles member ON member.oid=m.member JOIN pg_roles role ON role.oid=m.roleid
   -- Exclude only the net-new, separately audited management edge. All other
   -- incoming/outgoing memberships remain in the preservation fingerprint.
   WHERE NOT (role.rolname='novely_runtime_prod' AND member.rolname='postgres'
    AND pg_get_userbyid(m.grantor)='supabase_admin' AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option)
  ) x),
  'settings',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.role,x.database) FROM (
   -- Never return platform secret GUC values (e.g. PostgREST signing material).
   -- Pin values of reviewed SQL-security settings, and names only for other GUCs.
   SELECT r.rolname AS role,d.datname AS database,
    ARRAY(SELECT v FROM unnest(s.setconfig) v WHERE lower(split_part(v,'=',1)) IN
     ('timezone','search_path','statement_timeout','lock_timeout','default_transaction_read_only',
      'row_security','role','session_authorization','default_transaction_isolation','idle_in_transaction_session_timeout') ORDER BY v) AS security_settings,
    ARRAY(SELECT split_part(v,'=',1) FROM unnest(s.setconfig) v WHERE lower(split_part(v,'=',1)) NOT IN
     ('timezone','search_path','statement_timeout','lock_timeout','default_transaction_read_only',
      'row_security','role','session_authorization','default_transaction_isolation','idle_in_transaction_session_timeout') ORDER BY split_part(v,'=',1)) AS other_setting_names
   FROM pg_db_role_setting s LEFT JOIN pg_roles r ON r.oid=s.setrole LEFT JOIN pg_database d ON d.oid=s.setdatabase
   WHERE (r.rolname IS NULL OR r.rolname<>'novely_runtime_prod') AND (d.datname IS NULL OR d.datname=current_database())
  ) x),
  'acls',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.kind,x.name,x.grantee,x.grantor,x.privilege_type,x.is_grantable) FROM (
   SELECT c.relkind::text AS kind,n.nspname||'.'||c.relname AS name,pg_get_userbyid(c.relowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,pg_get_userbyid(a.grantor) AS grantor,a.privilege_type,a.is_grantable
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace,
    LATERAL aclexplode(COALESCE(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END,c.relowner))) a
   WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','f','S')
    AND (a.grantee=0 OR pg_get_userbyid(a.grantee)<>'novely_runtime_prod')
  ) x),
  'columnAcls',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.table_name,x.column_name,x.grantee,x.grantor,x.privilege_type,x.is_grantable) FROM (
   SELECT n.nspname||'.'||c.relname AS table_name,att.attname AS column_name,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,pg_get_userbyid(a.grantor) AS grantor,a.privilege_type,a.is_grantable
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute att ON att.attrelid=c.oid,
    LATERAL aclexplode(att.attacl) a WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
     AND att.attnum>0 AND NOT att.attisdropped AND (a.grantee=0 OR pg_get_userbyid(a.grantee)<>'novely_runtime_prod')
  ) x),
  'schemas',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.name,x.grantee,x.grantor,x.privilege_type,x.is_grantable) FROM (
   SELECT n.nspname AS name,pg_get_userbyid(n.nspowner) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,pg_get_userbyid(a.grantor) AS grantor,a.privilege_type,a.is_grantable
   FROM pg_namespace n,LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) a
   WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    AND (a.grantee=0 OR pg_get_userbyid(a.grantee)<>'novely_runtime_prod')
  ) x),
  'databaseAcl',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.grantee,x.grantor,x.privilege_type,x.is_grantable) FROM (
   SELECT pg_get_userbyid(d.datdba) AS owner,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,pg_get_userbyid(a.grantor) AS grantor,a.privilege_type,a.is_grantable
   FROM pg_database d,LATERAL aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
   WHERE d.datname=current_database() AND (a.grantee=0 OR pg_get_userbyid(a.grantee)<>'novely_runtime_prod')
  ) x),
  'defaults',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.creator,x.schema_name,x.object_type,x.grantee,x.grantor,x.privilege_type,x.is_grantable) FROM (
   SELECT pg_get_userbyid(d.defaclrole) AS creator,n.nspname AS schema_name,d.defaclobjtype AS object_type,
    CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS grantee,pg_get_userbyid(a.grantor) AS grantor,a.privilege_type,a.is_grantable
   FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace,LATERAL aclexplode(d.defaclacl) a
  ) x),
  'functions',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.signature) FROM (
   SELECT p.oid::regprocedure::text AS signature,pg_get_userbyid(p.proowner) AS owner,p.prosecdef,
    ARRAY(SELECT v FROM unnest(p.proconfig) v WHERE lower(split_part(v,'=',1)) IN ('search_path','timezone','statement_timeout','row_security') ORDER BY v) AS security_settings,
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS definition_sha256,p.proacl::text AS acl
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND NOT EXISTS(SELECT FROM net_new_functions f WHERE to_regprocedure(f.signature)=p.oid)
  ) x),
  'policies',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.tablename,x.policyname) FROM (
   SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
   WHERE schemaname='public' AND NOT EXISTS(SELECT FROM net_new_policies p WHERE p.table_name=tablename AND p.policy_name=policyname)
  ) x),
  'events',(SELECT jsonb_agg(to_jsonb(x) ORDER BY x.name) FROM (
   SELECT e.evtname AS name,e.evtenabled,e.evtevent,e.evttags,n.nspname,p.proname,
    pg_get_userbyid(p.proowner) AS owner,p.prosecdef,
    ARRAY(SELECT v FROM unnest(p.proconfig) v WHERE lower(split_part(v,'=',1)) IN ('search_path','timezone','statement_timeout','row_security') ORDER BY v) AS security_settings,
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') AS definition_sha256
   FROM pg_event_trigger e JOIN pg_proc p ON p.oid=e.evtfoid JOIN pg_namespace n ON n.oid=p.pronamespace
  ) x)
 ) AS metadata
)
SELECT metadata,encode(sha256(convert_to(metadata::text,'UTF8')),'hex') AS fingerprint FROM snapshot;
