-- A permanent tombstone fences both stale references and recreation of a UUID.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table public.hero_decoration_deletions (
  id uuid primary key,
  completed_at timestamptz
);
alter table public.hero_decoration_deletions enable row level security;
revoke all on public.hero_decoration_deletions from public, anon, authenticated, service_role;

create function public.hero_decoration_uuid_tokens(document jsonb)
returns table(id uuid) language sql immutable set search_path = '' as $$
  select distinct matches[1]::uuid
  from pg_catalog.regexp_matches(coalesce(document::text, ''),
    '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'gi') as matches
$$;

create function public.hero_decoration_reference_ids(document jsonb)
returns table(id uuid) language sql immutable set search_path = '' as $$
  select distinct matches[1]::uuid
  from pg_catalog.regexp_matches(coalesce(document::text, ''),
    '(?:"(?:assetId|sampleAssetId)"[[:space:]]*:[[:space:]]*"|hero-decoration-library(?:/|%2f))([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'gi') as matches
$$;

create function public.lock_hero_decoration_references()
returns void language plpgsql set search_path = '' as $$
begin
  -- Volatile trigger/RPC reads must see the preceding lock holder's commit.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'HERO decoration changes require READ COMMITTED';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(20261203, 1);
end
$$;

create function public.hero_decoration_files(p_id uuid)
returns table(path text) language sql stable security definer set search_path = '' set row_security = off as $$
  select o.name from storage.objects o
  where o.bucket_id = 'template-assets' and starts_with(o.name, 'hero-decoration-library/') and lower(o.name) in (
    'hero-decoration-library/' || p_id || '.jpg',
    'hero-decoration-library/' || p_id || '.png',
    'hero-decoration-library/' || p_id || '.webp',
    'hero-decoration-library/' || p_id || '-mobile.webp'
  )
$$;

create view public.hero_decoration_reference_documents as
  select 'hero'::text as kind, id::text as id, name::text as name, config::jsonb as document from public.hero_presets
  union all select 'template_version', id::text, null, config::jsonb from public.template_versions
  union all select 'invitation', id::text, null, jsonb_build_array(settings,cover_image_url) from public.events
  union all select 'completed_template', id::text, name::text, to_jsonb(t) from public.completed_templates t
  union all select 'shared_sample', id::text, null, sample_content::jsonb from public.completed_template_sample_defaults
  union all select 'template_asset', id::text, null, to_jsonb(storage_path) from public.template_assets where storage_bucket = 'template-assets'
  union all select 'hero_asset', id::text, null, to_jsonb(storage_path) from public.hero_preset_assets where storage_bucket = 'template-assets';
revoke all on public.hero_decoration_reference_documents from public, anon, authenticated, service_role;

create function public.guard_hero_decoration_references()
returns trigger language plpgsql security definer set search_path = '' set row_security = off as $$
declare
  current_doc jsonb;
  old_doc jsonb := '{}';
  added uuid[];
begin
  case tg_table_name
    when 'events' then
      if tg_op = 'UPDATE' and new.settings::jsonb is not distinct from old.settings::jsonb
        and new.cover_image_url is not distinct from old.cover_image_url then return null; end if;
      current_doc := jsonb_build_array(new.settings,new.cover_image_url);
      if tg_op = 'UPDATE' then old_doc := jsonb_build_array(old.settings,old.cover_image_url); end if;
    when 'hero_presets', 'template_versions' then
      current_doc := new.config;
      if tg_op = 'UPDATE' then old_doc := old.config; end if;
    when 'completed_template_sample_defaults' then
      current_doc := new.sample_content;
      if tg_op = 'UPDATE' then old_doc := old.sample_content; end if;
    when 'template_assets', 'hero_preset_assets' then
      if new.storage_bucket is distinct from 'template-assets' then return null; end if;
      current_doc := to_jsonb(new.storage_path);
      if tg_op = 'UPDATE' and old.storage_bucket = 'template-assets' then old_doc := to_jsonb(old.storage_path); end if;
    else
      current_doc := to_jsonb(new);
      if tg_op = 'UPDATE' then old_doc := to_jsonb(old); end if;
  end case;
  if current_doc is not distinct from old_doc then return null; end if;
  select array(
    select id from public.hero_decoration_reference_ids(current_doc)
    except select id from public.hero_decoration_reference_ids(old_doc)
  ) into added;
  if cardinality(added) = 0 then return null; end if;

  perform public.lock_hero_decoration_references();
  if exists (select 1 from public.hero_decoration_deletions d where d.id = any(added)) then
    raise exception using errcode = 'DD001', message = 'Hero decoration is being deleted or has been deleted';
  end if;

  -- HERO preset decor and photo-slot sample IDs are library IDs. Legacy
  -- references already present in the old row may be edited or removed.
  if tg_table_name = 'hero_presets' and exists (
    select 1 from public.hero_decoration_uuid_tokens(jsonb_build_array(
      jsonb_path_query_array(current_doc, '$.decorLayers[*].assetId'),
      jsonb_path_query_array(current_doc, '$.photoLayers[*].sampleAssetId')
    )) r
    where r.id = any(added) and not exists (
      select 1 from public.hero_decoration_files(r.id) f where lower(f.path) not like '%-mobile.webp'
    )
  ) then
    raise exception using errcode = 'DD001', message = 'Hero decoration file is missing';
  end if;
  return null;
end
$$;

do $$
declare relation text;
begin
  foreach relation in array array['hero_presets','template_versions','events','completed_templates','completed_template_sample_defaults','template_assets','hero_preset_assets'] loop
    execute format('create trigger guard_hero_decoration_references after insert or update on public.%I for each row execute function public.guard_hero_decoration_references()', relation);
  end loop;
end
$$;

create function public.guard_hero_decoration_storage()
returns trigger language plpgsql security definer set search_path = '' set row_security = off as $$
declare asset_id uuid;
begin
  if new.bucket_id <> 'template-assets' or not starts_with(new.name, 'hero-decoration-library/')
    or new.name !~* '^hero-decoration-library/[0-9a-f-]{36}(\.(jpg|png|webp)|-mobile\.webp)$' then
    return null;
  end if;
  select id into asset_id from public.hero_decoration_uuid_tokens(to_jsonb(new.name));
  if asset_id is null then return null; end if;
  perform public.lock_hero_decoration_references();
  if exists (select 1 from public.hero_decoration_deletions where id = asset_id) then
    raise exception using errcode = 'DD001', message = 'Hero decoration UUID cannot be reused';
  end if;
  return null;
end
$$;
create trigger guard_hero_decoration_storage after insert or update on storage.objects
for each row execute function public.guard_hero_decoration_storage();

create function public.hero_decoration_usage(p_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' set row_security = off as $$
  with matches as (
    select distinct token.id, ref.kind, ref.id as source_id, ref.name
    from public.hero_decoration_reference_documents ref
    cross join lateral public.hero_decoration_reference_ids(ref.document) token
    where cardinality(p_ids) > 0 and token.id = any(p_ids)
  ), grouped as (
    select id, jsonb_agg(jsonb_build_object('kind',kind,'id',source_id,'name',name) order by kind,name,source_id) as used
    from matches group by id
  )
  select jsonb_build_object(
    'usage', coalesce((select jsonb_object_agg(id,used) from grouped), '{}'::jsonb),
    'pending', coalesce((select jsonb_agg(id) from public.hero_decoration_deletions where completed_at is null), '[]'::jsonb)
  )
$$;

create function public.begin_hero_decoration_deletion(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' set row_security = off as $$
declare
  used jsonb;
  paths jsonb;
begin
  perform public.lock_hero_decoration_references();
  used := coalesce(public.hero_decoration_usage(array[p_id])->'usage'->p_id::text, '[]'::jsonb);
  if jsonb_array_length(used) > 0 then
    return jsonb_build_object('status','used','usedBy',used);
  end if;
  select coalesce(jsonb_agg(path order by path), '[]'::jsonb) into paths from public.hero_decoration_files(p_id);
  if jsonb_array_length(paths) = 0 and not exists(select 1 from public.hero_decoration_deletions where id = p_id) then
    return jsonb_build_object('status','missing');
  end if;
  insert into public.hero_decoration_deletions(id) values (p_id) on conflict (id) do nothing;
  return jsonb_build_object('status','fenced','paths',paths);
end
$$;

create function public.finish_hero_decoration_deletion(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' set row_security = off as $$
begin
  perform public.lock_hero_decoration_references();
  if exists(select 1 from public.hero_decoration_files(p_id)) then return false; end if;
  update public.hero_decoration_deletions set completed_at = coalesce(completed_at, clock_timestamp()) where id = p_id;
  return found;
end
$$;

revoke execute on function public.hero_decoration_uuid_tokens(jsonb), public.hero_decoration_reference_ids(jsonb), public.lock_hero_decoration_references(),
  public.hero_decoration_files(uuid), public.guard_hero_decoration_references(), public.guard_hero_decoration_storage(),
  public.hero_decoration_usage(uuid[]), public.begin_hero_decoration_deletion(uuid), public.finish_hero_decoration_deletion(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.hero_decoration_usage(uuid[]), public.begin_hero_decoration_deletion(uuid),
  public.finish_hero_decoration_deletion(uuid) to service_role;

-- Custom Supabase default privileges can grant other roles on new objects.
-- Reject unexpected ACLs atomically rather than exposing these definer RPCs.
do $$
declare
  allowed_rpc oid[] := array['public.hero_decoration_usage(uuid[])'::regprocedure::oid,
    'public.begin_hero_decoration_deletion(uuid)'::regprocedure::oid,'public.finish_hero_decoration_deletion(uuid)'::regprocedure::oid];
  routines oid[] := allowed_rpc || array['public.hero_decoration_uuid_tokens(jsonb)'::regprocedure::oid,
    'public.hero_decoration_reference_ids(jsonb)'::regprocedure::oid,'public.lock_hero_decoration_references()'::regprocedure::oid,
    'public.hero_decoration_files(uuid)'::regprocedure::oid,'public.guard_hero_decoration_references()'::regprocedure::oid,
    'public.guard_hero_decoration_storage()'::regprocedure::oid];
begin
  if exists (
    select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where p.oid = any(routines) and a.grantee <> p.proowner
      and not (p.oid = any(allowed_rpc) and a.grantee = 'service_role'::regrole::oid and a.privilege_type = 'EXECUTE')
  ) or exists (
    select 1 from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    where c.oid in ('public.hero_decoration_deletions'::regclass,'public.hero_decoration_reference_documents'::regclass)
      and a.grantee <> c.relowner
  ) or exists (
    select 1 from unnest(routines) f(oid)
    where has_function_privilege('anon',f.oid,'EXECUTE') or has_function_privilege('authenticated',f.oid,'EXECUTE')
  ) then
    raise exception 'Unexpected HERO decoration privileges; review default ACLs and role inheritance';
  end if;
end
$$;
commit;

