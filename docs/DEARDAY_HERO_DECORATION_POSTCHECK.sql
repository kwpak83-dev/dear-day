-- One read-only result set. Run the full statement in SQL Editor.
-- This inspects catalogs only. A test UUID and Storage verification are separate.
with
required_roles as (
  select wanted.name,r.oid
  from (values ('anon'),('authenticated'),('service_role')) wanted(name)
  left join pg_roles r on r.rolname=wanted.name
),
expected_relations(name,kind) as (values
 ('public.hero_decoration_deletions','r'),
 ('public.hero_decoration_reference_documents','v')
),
relations as (
  select e.*,c.oid,c.relkind,c.relowner,c.relrowsecurity,c.relacl
  from expected_relations e left join pg_class c on c.oid=to_regclass(e.name)
),
expected_functions(signature,definer,rpc) as (values
 ('public.hero_decoration_uuid_tokens(jsonb)',false,false),
 ('public.hero_decoration_reference_ids(jsonb)',false,false),
 ('public.lock_hero_decoration_references()',false,false),
 ('public.hero_decoration_files(uuid)',true,false),
 ('public.guard_hero_decoration_references()',true,false),
 ('public.guard_hero_decoration_storage()',true,false),
 ('public.hero_decoration_usage(uuid[])',true,true),
 ('public.begin_hero_decoration_deletion(uuid)',true,true),
 ('public.finish_hero_decoration_deletion(uuid)',true,true)
),
functions as (
  select e.*,p.oid,p.prokind,p.prosecdef,p.proowner,p.proconfig,p.proacl,
    exists(select 1 from unnest(p.proconfig) v(setting)
           where split_part(setting,'=',1)='search_path' and trim(both '"' from split_part(setting,'=',2))='') as fixed_path,
    coalesce('row_security=off'=any(p.proconfig),false) as rls_fail_closed
  from expected_functions e left join pg_proc p on p.oid=to_regprocedure(e.signature)
),
function_acl as (
  select f.*,
    (select not bool_or(coalesce(has_function_privilege(r.oid,f.oid,'EXECUTE'),true))
     from required_roles r where r.name in ('anon','authenticated')) as public_roles_denied,
    (select has_function_privilege(r.oid,f.oid,'EXECUTE')
     from required_roles r where r.name='service_role') as service_exec,
    not exists(
      select 1 from aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) a
      where a.grantee<>f.proowner and not (
        f.rpc and a.grantee=to_regrole('service_role')::oid and a.privilege_type='EXECUTE' and not a.is_grantable
      )
    ) as expected_acl
  from functions f
),
new_targets(relation_name,trigger_name,signature) as (
  select name,'guard_hero_decoration_references','public.guard_hero_decoration_references()'
  from (values ('public.hero_presets'),('public.template_versions'),('public.events'),
    ('public.completed_templates'),('public.completed_template_sample_defaults'),
    ('public.template_assets'),('public.hero_preset_assets')) source(name)
  union all select 'storage.objects','guard_hero_decoration_storage','public.guard_hero_decoration_storage()'
),
legacy_targets(relation_name,trigger_name,signature,mask) as (values
 ('public.events','enforce_event_start_edit_lock','public.enforce_event_start_edit_lock()',23),
 ('public.template_assets','template_assets_set_updated_at','public.set_updated_at()',19),
 ('public.template_versions','template_versions_set_updated_at','public.set_updated_at()',19),
 ('storage.objects','guard_expiration_photo_namespace','public.guard_expiration_photo_namespace()',23)
),
expected_triggers as (
  select *,21 as mask,false as legacy from new_targets
  union all select *,true as legacy from legacy_targets
),
triggers as (
  select e.*,t.oid,t.tgenabled,t.tgtype,t.tgfoid,t.tgqual,t.tgisinternal,
    to_regprocedure(e.signature) as expected_func
  from expected_triggers e left join pg_trigger t
    on t.tgrelid=to_regclass(e.relation_name) and t.tgname=e.trigger_name
),
checks(seq,check_item,status,details) as (
  select 10,'Supabase 필수 역할',case when bool_and(oid is not null) then 'PASS' else 'FAIL' end,
    string_agg(name||'='||case when oid is null then 'MISSING' else 'OK' end,', ' order by name)
  from required_roles
  union all
  select 20,'신규 객체 · '||name,case when relkind::text=kind then 'PASS' else 'FAIL' end,
    format('kind=%s; owner=%s',coalesce(relkind::text,'MISSING'),pg_get_userbyid(relowner))
  from relations
  union all
  select 30,'삭제 상태 테이블 · UUID 기본키',
    case when exists(select 1 from pg_constraint p where p.conrelid=r.oid and p.contype='p'
      and pg_get_constraintdef(p.oid)='PRIMARY KEY (id)') and exists(
      select 1 from pg_attribute a where a.attrelid=r.oid and a.attname='id' and not a.attisdropped
        and a.atttypid='uuid'::regtype and a.attnotnull
    ) then 'PASS' else 'FAIL' end,
    'hero_decoration_deletions.id UUID PRIMARY KEY'
  from relations r where r.kind='r'
  union all
  select 31,'삭제 상태 테이블 · RLS',
    case when r.relrowsecurity is not true then 'FAIL'
      when exists(select 1 from pg_policy p where p.polrelid=r.oid) then 'WARNING' else 'PASS' end,
    format('RLS=%s; policies=%s',coalesce(r.relrowsecurity,false),(select count(*) from pg_policy p where p.polrelid=r.oid))
  from relations r where r.kind='r'
  union all
  select 40,r.name||' · 직접 접근 · '||role.name,
    case when r.oid is not null and role.oid is not null and not has_table_privilege(role.oid,r.oid,
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      and not has_any_column_privilege(role.oid,r.oid,'SELECT,INSERT,UPDATE,REFERENCES') then 'PASS' else 'FAIL' end,
    '대상 역할의 테이블·컬럼 직접 권한이 모두 없어야 합니다.'
  from relations r cross join required_roles role
  union all
  select 45,r.name||' · 명시 ACL',
    case when r.oid is not null and not exists(
      select 1 from aclexplode(coalesce(r.relacl,acldefault('r',r.relowner))) a where a.grantee<>r.relowner
    ) and not exists(
      select 1 from pg_attribute p cross join lateral aclexplode(p.attacl) a
      where p.attrelid=r.oid and p.attnum>0 and not p.attisdropped and a.grantee<>r.relowner
    ) then 'PASS' else 'FAIL' end,
    '테이블·뷰 및 컬럼의 명시 권한은 소유자에게만 허용됩니다.'
  from relations r
  union all
  select 50,'함수 · '||signature,
    case when oid is not null and prokind='f' and prosecdef=definer and fixed_path
      and (not definer or rls_fail_closed) then 'PASS' else 'FAIL' end,
    format('exists=%s; SECURITY DEFINER=%s (expected %s); fixed empty search_path=%s; row_security=off=%s; owner=%s',
      oid is not null,prosecdef,definer,fixed_path,rls_fail_closed,pg_get_userbyid(proowner))
  from functions
  union all
  select 60,'실행 권한 · '||signature,
    case when oid is not null and public_roles_denied and service_exec=rpc and expected_acl
      then 'PASS' else 'FAIL' end,
    format('anon/authenticated denied=%s; service_role EXECUTE=%s (expected %s); explicit ACL expected=%s',
      public_roles_denied,service_exec,rpc,expected_acl)
  from function_acl
  union all
  select case when legacy then 80 else 70 end,
    (case when legacy then '기존' else '신규' end)||' 트리거 · '||relation_name||'.'||trigger_name,
    case when oid is null or tgenabled not in ('O','A') or tgtype<>mask
      or expected_func is null or tgfoid<>expected_func or tgisinternal or tgqual is not null then 'FAIL'
      when tgenabled='A' then 'WARNING' else 'PASS' end,
    format('enabled=%s; %s',coalesce(tgenabled::text,'MISSING'),coalesce(pg_get_triggerdef(oid),'정의 없음'))
  from triggers
  union all
  select 75,'신규 트리거 · 전체 설치 개수',
    case when count(*)=8 then 'PASS' else 'FAIL' end,
    format('신규 보호 함수를 호출하는 비내부 트리거 %s개 / 기대 8개',count(*))
  from pg_trigger t where not t.tgisinternal and t.tgfoid in (
    to_regprocedure('public.guard_hero_decoration_references()'),
    to_regprocedure('public.guard_hero_decoration_storage()'))
),
report as (
  select * from checks
  union all
  select 999,'종합 판정',
    case when count(*) filter(where status='FAIL')>0 then 'FAIL'
      when count(*) filter(where status='WARNING')>0 then 'WARNING' else 'PASS' end,
    format('PASS %s / FAIL %s / WARNING %s — %s',
      count(*) filter(where status='PASS'),count(*) filter(where status='FAIL'),count(*) filter(where status='WARNING'),
      case when count(*) filter(where status='FAIL')>0 then '앱 배포 보류. 실패 항목을 확인하세요.'
        when count(*) filter(where status='WARNING')>0 then '경고 검토 후 다음 단계로 진행하세요.'
        else '카탈로그 사후 점검 통과. 실제 저장·Storage 테스트는 별도입니다.' end)
  from checks
)
select check_item,status,details from report order by seq,check_item;

