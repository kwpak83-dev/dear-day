-- Run the whole statement as the role that would apply the migration.
-- Catalog-only, read-only, and one result set. Never calls a deletion RPC.
with
session_role as (
  select oid,rolname,rolsuper,rolbypassrls from pg_roles where rolname=current_user
),
target_roles as (
  select v.role_name,r.oid
  from (values ('anon'),('authenticated'),('service_role')) v(role_name)
  left join pg_roles r on r.rolname=v.role_name
),
targets(schema_name,table_name,columns) as (values
 ('public','hero_presets',array['id','name','config']),
 ('public','template_versions',array['id','config']),
 ('public','events',array['id','settings','cover_image_url']),
 ('public','completed_templates',array['id','name','sample_content']),
 ('public','completed_template_sample_defaults',array['id','sample_content']),
 ('public','template_assets',array['id','storage_bucket','storage_path']),
 ('public','hero_preset_assets',array['id','storage_bucket','storage_path']),
 ('storage','objects',array['bucket_id','name'])
),
relations as (
  select x.*,c.oid,c.relkind,c.relowner,c.relrowsecurity,c.relforcerowsecurity,c.reltuples,
    has_table_privilege(s.oid,c.oid,'SELECT') as can_select,
    has_table_privilege(s.oid,c.oid,'TRIGGER') as can_trigger,
    (not c.relrowsecurity or s.rolsuper or s.rolbypassrls
      or (not c.relforcerowsecurity and pg_has_role(s.oid,c.relowner,'USAGE'))) as all_rows,
    has_schema_privilege(s.oid,n.oid,'USAGE') as schema_usage
  from targets x cross join session_role s
  left join pg_namespace n on n.nspname=x.schema_name
  left join pg_class c on c.relnamespace=n.oid and c.relname=x.table_name
),
column_check as (
  select r.schema_name,r.table_name,
    string_agg(f.name||'='||coalesce(format_type(a.atttypid,a.atttypmod),'MISSING'),', ' order by f.name) as types,
    bool_and(case
      when a.attnum is null then false
      when f.name in ('config','settings','sample_content') then coalesce(b.typname,t.typname) in ('json','jsonb')
      when f.name<>'id' then coalesce(b.typname,t.typname) in ('text','varchar','bpchar')
      else true
    end) as compatible
  from relations r cross join lateral unnest(r.columns) f(name)
  left join pg_attribute a on a.attrelid=r.oid and a.attname=f.name and a.attnum>0 and not a.attisdropped
  left join pg_type t on t.oid=a.atttypid
  left join pg_type b on b.oid=t.typbasetype
  group by r.schema_name,r.table_name
),
object_hits as (
  select 'relation '||c.oid::regclass::text as detail
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in
    ('hero_decoration_deletions','hero_decoration_reference_documents','hero_decoration_deletions_pkey')
  union
  select 'type public.'||t.typname from pg_type t join pg_namespace n on n.oid=t.typnamespace
  where n.nspname='public' and t.typname in ('hero_decoration_deletions','hero_decoration_reference_documents')
  union
  select 'routine '||p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in
    ('hero_decoration_uuid_tokens','hero_decoration_reference_ids','lock_hero_decoration_references',
     'hero_decoration_files','guard_hero_decoration_references','guard_hero_decoration_storage',
     'hero_decoration_usage','begin_hero_decoration_deletion','finish_hero_decoration_deletion')
  union
  select 'trigger '||t.tgrelid::regclass::text||'.'||t.tgname
  from pg_trigger t join relations r on t.tgrelid=r.oid
  where t.tgname=case when r.schema_name='storage' then 'guard_hero_decoration_storage' else 'guard_hero_decoration_references' end
),
triggers as (
  select r.schema_name,r.table_name,
    string_agg(t.tgname||' ['||t.tgenabled::text||']: '||pg_get_triggerdef(t.oid), E'\n' order by t.tgname) as definitions
  from relations r join pg_trigger t on t.tgrelid=r.oid and not t.tgisinternal
  group by r.schema_name,r.table_name
),
default_grants as (
  select d.defaclobjtype,
    case when d.defaclnamespace=0 then '(global)' else 'public' end as scope,
    case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as grantee,
    a.privilege_type,a.is_grantable
  from session_role s join pg_default_acl d on d.defaclrole=s.oid
  cross join lateral aclexplode(d.defaclacl) a
  where d.defaclnamespace in (0,coalesce(to_regnamespace('public')::oid,0))
    and d.defaclobjtype in ('r','f') and a.grantee<>s.oid
),
role_links as (
  select r.role_name,
    pg_has_role(r.oid,s.oid,'USAGE') as inherits_owner,
    pg_has_role(r.oid,s.oid,'MEMBER') as member_of_owner,
    case when r.role_name<>'service_role' then pg_has_role(r.oid,sr.oid,'USAGE') else false end as inherits_service,
    case when r.role_name<>'service_role' then pg_has_role(r.oid,sr.oid,'MEMBER') else false end as member_of_service
  from target_roles r cross join session_role s cross join target_roles sr
  where sr.role_name='service_role' and r.oid is not null
),
custom_role_links as (
  select r.rolname,r.rolcanlogin from pg_roles r cross join session_role s cross join target_roles sr
  where sr.role_name='service_role' and not r.rolsuper and r.oid<>s.oid
    and r.rolname not in ('anon','authenticated','service_role')
    and (pg_has_role(r.oid,s.oid,'MEMBER') or pg_has_role(r.oid,sr.oid,'MEMBER'))
),
lock_code as (
  select p.oid::regprocedure::text as detail
  from pg_proc p
  where (p.prosrc like '%20261203%' or coalesce(p.prosqlbody::text,'') like '%20261203%')
    and (p.prosrc ~* 'advisory' or coalesce(p.prosqlbody::text,'') like '%20261203%')
),
lock_live as (
  select pid,mode,granted from pg_locks
  where locktype='advisory' and classid=20261203 and objid=1 and objsubid=2
    and database=(select oid from pg_database where datname=current_database())
),
checks(seq,check_item,status,details) as (
  select 10,'PostgreSQL 및 실행 역할',
    case when current_setting('server_version_num')::int>=140000 then 'PASS' else 'FAIL' end,
    format('role=%s; version=%s; migration uses PostgreSQL 14+ catalog checks',current_user,current_setting('server_version'))
  union all select 20,'트랜잭션·트리거 실행 모드',
    case when current_setting('default_transaction_isolation')='read committed'
      and current_setting('session_replication_role')='origin' then 'PASS' else 'FAIL' end,
    format('default isolation=%s; session_replication_role=%s',
      current_setting('default_transaction_isolation'),current_setting('session_replication_role'))
  union all select 30,'스키마 권한',
    case when has_schema_privilege(s.oid,to_regnamespace('public')::oid,'CREATE')
      and has_schema_privilege(s.oid,to_regnamespace('public')::oid,'USAGE')
      and has_schema_privilege(s.oid,to_regnamespace('storage')::oid,'USAGE') then 'PASS' else 'FAIL' end,
    format('public CREATE=%s; public USAGE=%s; storage USAGE=%s',
      coalesce(has_schema_privilege(s.oid,to_regnamespace('public')::oid,'CREATE'),false),
      coalesce(has_schema_privilege(s.oid,to_regnamespace('public')::oid,'USAGE'),false),
      coalesce(has_schema_privilege(s.oid,to_regnamespace('storage')::oid,'USAGE'),false))
  from session_role s
  union all select 40,'Supabase 필수 역할',case when bool_and(oid is not null) then 'PASS' else 'FAIL' end,
    string_agg(role_name||'='||case when oid is null then 'MISSING' else 'OK' end,', ' order by role_name)
  from target_roles
  union all select 50,'권한 상속 · '||role_name,
    case when inherits_owner or member_of_owner or inherits_service or member_of_service then 'FAIL' else 'PASS' end,
    format('migration owner USAGE=%s MEMBER=%s; service_role USAGE=%s MEMBER=%s',
      inherits_owner,member_of_owner,inherits_service,member_of_service)
  from role_links
  union all select 55,'기타 역할의 상속',
    case when count(*)>0 then 'WARNING' else 'PASS' end,
    coalesce(string_agg(format('%s (%s)',rolname,case when rolcanlogin then 'LOGIN' else 'NOLOGIN' end),', ' order by rolname),
      '기타 역할의 실행 소유자/service_role 멤버십 없음')
  from custom_role_links
  union all select 60,r.schema_name||'.'||r.table_name||' · 관계·컬럼',
    case when r.relkind in ('r','p') and c.compatible then 'PASS' else 'FAIL' end,
    format('kind=%s; owner=%s; estimated rows=%s; %s',coalesce(r.relkind::text,'MISSING'),
      pg_get_userbyid(r.relowner),r.reltuples::bigint,c.types)
  from relations r join column_check c using(schema_name,table_name)
  union all select 70,r.schema_name||'.'||r.table_name||' · 전체 행 조회',
    case when r.schema_usage and r.can_select and r.all_rows then 'PASS' else 'FAIL' end,
    format('schema USAGE=%s; SELECT=%s; RLS=%s; FORCE RLS=%s; all-row visibility=%s',
      coalesce(r.schema_usage,false),coalesce(r.can_select,false),coalesce(r.relrowsecurity,false),
      coalesce(r.relforcerowsecurity,false),coalesce(r.all_rows,false))
  from relations r
  union all select 80,r.schema_name||'.'||r.table_name||' · 트리거 생성',
    case when r.relkind in ('r','p') and r.schema_usage and r.can_trigger then 'PASS' else 'FAIL' end,
    format('schema USAGE=%s; TRIGGER=%s',coalesce(r.schema_usage,false),coalesce(r.can_trigger,false))
  from relations r
  union all select 90,'기존 객체 이름 충돌',
    case when count(*)>0 then 'FAIL' else 'PASS' end,
    coalesce(string_agg(detail,E'\n' order by detail),'신규 테이블·뷰·타입·인덱스·함수·트리거 이름 충돌 없음')
  from object_hits
  union all select 100,r.schema_name||'.'||r.table_name||' · 기존 사용자 트리거',
    case when t.definitions is null then 'PASS' else 'WARNING' end,
    coalesce(t.definitions,'기존 사용자 트리거 없음')
  from relations r left join triggers t using(schema_name,table_name)
  union all select 110,'기본 ACL · 마이그레이션 처리 가능 여부',
    case when count(*) filter(where grantee not in ('PUBLIC','anon','authenticated','service_role'))>0
      then 'FAIL' else 'PASS' end,
    coalesce(string_agg(format('%s %s → %s %s%s',scope,defaclobjtype,grantee,privilege_type,
      case when is_grantable then ' WITH GRANT OPTION' else '' end),E'\n' order by scope,defaclobjtype,grantee,privilege_type),
      '추가 ACL 없음. 내장 PUBLIC 함수 실행 권한은 마이그레이션에서 회수합니다.')
  from default_grants
  union all select 120,'Advisory lock (20261203, 1) · 루틴 소스',
    case when count(*)>0 then 'WARNING' else 'PASS' end,
    coalesce(string_agg(detail,E'\n' order by detail),'카탈로그 루틴에서 키 후보 없음. 외부 클라이언트 및 동적 조합은 확인 범위 밖입니다.')
  from lock_code
  union all select 130,'Advisory lock (20261203, 1) · 현재 보유·대기',
    case when count(*)>0 then 'FAIL' else 'PASS' end,
    coalesce(string_agg(format('pid=%s; mode=%s; granted=%s',pid,mode,granted),E'\n' order by pid),
      '이 DB에서 해당 2개 정수 키를 보유하거나 대기 중인 세션 없음')
  from lock_live
),
report as (
  select * from checks
  union all
  select 999,'종합 판정',
    case when count(*) filter(where status='FAIL')>0 then 'FAIL'
      when count(*) filter(where status='WARNING')>0 then 'WARNING' else 'PASS' end,
    format('PASS %s / FAIL %s / WARNING %s — %s',
      count(*) filter(where status='PASS'),count(*) filter(where status='FAIL'),count(*) filter(where status='WARNING'),
      case when count(*) filter(where status='FAIL')>0 then '적용 보류. FAIL 원인을 해결한 뒤 다시 조회하세요.'
        when count(*) filter(where status='WARNING')>0 then '조건부 가능. WARNING을 검토한 뒤 적용하세요.'
        else '카탈로그 사전 점검 기준 적용 가능. 실제 적용 권한과 운영 부하는 별도로 확인하세요.' end)
  from checks
)
select check_item,status,details from report order by seq,check_item;

