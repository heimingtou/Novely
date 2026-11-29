-- Read-only metadata audit. Caller MUST also pin the approved host, pooler username,
-- CA and TLS hostname; a nullable project_ref GUC alone is not project attestation.
BEGIN READ ONLY;
SET LOCAL statement_timeout='60s';
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
  IF current_database()<>'postgres' OR current_user<>'postgres'
    OR current_setting('server_version_num')::integer/10000<>17
    OR (NULLIF(current_setting('supabase.project_ref',true),'') IS NOT NULL
      AND current_setting('supabase.project_ref',true)<>'bcttdqldlvqtmepxhxwz') THEN
    RAISE EXCEPTION 'STOP: expected reviewed PG17 Staging audit identity';
  END IF;
END;
$guard$;

SELECT jsonb_build_object(
  'identity', (SELECT jsonb_build_object('database',current_database(),'role',current_user,
    'version',current_setting('server_version_num'),'projectRef',current_setting('supabase.project_ref',true),
    'readOnly',current_setting('transaction_read_only'),'searchPath',current_setting('search_path'),
    'databaseHopSsl',(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()))),
  'databaseAcl', (SELECT jsonb_build_object('owner',pg_get_userbyid(datdba),'acl',datacl,
    'publicTemp',EXISTS(SELECT FROM aclexplode(COALESCE(datacl,acldefault('d',datdba))) a
      WHERE a.grantee=0 AND a.privilege_type='TEMPORARY')) FROM pg_database WHERE datname=current_database()),
  'schemas', (SELECT jsonb_agg(jsonb_build_object('name',nspname,'owner',pg_get_userbyid(nspowner),'acl',nspacl) ORDER BY nspname)
    FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname<>'information_schema'),
  'tables', (SELECT jsonb_agg(jsonb_build_object('name',c.relname,'owner',pg_get_userbyid(c.relowner),
    'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,'acl',c.relacl) ORDER BY c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')),
  'columns', (SELECT jsonb_agg(jsonb_build_object('table',c.relname,'column',a.attname,
    'type',format_type(a.atttypid,a.atttypmod),'required',a.attnotnull,'identity',a.attidentity,
    'default',pg_get_expr(d.adbin,d.adrelid),'acl',a.attacl) ORDER BY c.relname,a.attnum)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relname IN ('users','profiles','follows','novels','reviews') AND a.attnum>0 AND NOT a.attisdropped),
  'policies', (SELECT COALESCE(jsonb_agg(jsonb_build_object('table',tablename,'name',policyname,
    'permissive',permissive,'roles',roles,'command',cmd,'using',qual,'check',with_check) ORDER BY tablename,policyname),'[]')
    FROM pg_policies WHERE schemaname='public'),
  'roles', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name',rolname,'login',rolcanlogin,'inherit',rolinherit,
    'superuser',rolsuper,'bypassRls',rolbypassrls,'createDb',rolcreatedb,'createRole',rolcreaterole,
    'replication',rolreplication,'config',rolconfig) ORDER BY rolname),'[]')
    FROM pg_roles WHERE rolname LIKE 'novely%' OR rolname='postgres'),
  'memberships', (SELECT COALESCE(jsonb_agg(jsonb_build_object('member',m.rolname,'role',r.rolname,
    'admin',a.admin_option,'inherit',a.inherit_option,'set',a.set_option) ORDER BY m.rolname,r.rolname),'[]')
    FROM pg_auth_members a JOIN pg_roles m ON m.oid=a.member JOIN pg_roles r ON r.oid=a.roleid WHERE m.rolname LIKE 'novely%'),
  'triggers', (SELECT jsonb_agg(jsonb_build_object('table',c.relname,'name',t.tgname,
    'enabled',t.tgenabled,'definition',pg_get_triggerdef(t.oid),'function',p.proname,'definer',p.prosecdef) ORDER BY c.relname,t.tgname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_proc p ON p.oid=t.tgfoid WHERE n.nspname='public' AND NOT t.tgisinternal),
  'functions', (SELECT jsonb_agg(jsonb_build_object('name',p.proname,'args',pg_get_function_identity_arguments(p.oid),
    'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'acl',p.proacl,'returnType',p.prorettype::regtype::text,
    'settings',p.proconfig,'bodySha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),
    'definitionSha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'),
    'definition',pg_get_functiondef(p.oid)) ORDER BY p.proname)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f'),
  'eventTriggers', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name',e.evtname,'event',e.evtevent,
    'enabled',e.evtenabled,'tags',e.evttags,'function',p.proname,'schema',n.nspname) ORDER BY e.evtname),'[]')
    FROM pg_event_trigger e JOIN pg_proc p ON p.oid=e.evtfoid JOIN pg_namespace n ON n.oid=p.pronamespace),
  'publicDefinerFunctions', (SELECT COALESCE(jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,
    'args',pg_get_function_identity_arguments(p.oid),'acl',p.proacl) ORDER BY n.nspname,p.proname),'[]')
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema' AND p.prosecdef
      AND EXISTS(SELECT FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')),
  'defaultAcls', (SELECT COALESCE(jsonb_agg(jsonb_build_object('owner',pg_get_userbyid(d.defaclrole),
    'schema',n.nspname,'type',d.defaclobjtype,'acl',d.defaclacl) ORDER BY d.oid),'[]')
    FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace),
  'counts', jsonb_build_object('users',(SELECT count(*) FROM public.users),'profiles',(SELECT count(*) FROM public.profiles),
    'follows',(SELECT count(*) FROM public.follows),'novels',(SELECT count(*) FROM public.novels),'reviews',(SELECT count(*) FROM public.reviews))
) AS audit;
ROLLBACK;
