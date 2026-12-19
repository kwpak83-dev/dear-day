begin;

-- Keep the legacy primary kind for deployed readers and order snapshots.
alter table public.smartstore_products add column event_kinds text[];
update public.smartstore_products set event_kinds=array[event_kind::text];
alter table public.smartstore_products alter column event_kinds set not null;

create function public.smartstore_product_event_kinds_compat()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' and new.event_kinds is null then
    new.event_kinds := array[new.event_kind::text];
  elsif tg_op='UPDATE' and new.event_kinds is not distinct from old.event_kinds
        and new.event_kind is distinct from old.event_kind then
    -- Old MAIN changes the primary kind while preserving additional mappings.
    new.event_kinds := array[new.event_kind::text] ||
      array_remove(array_remove(old.event_kinds,old.event_kind::text),new.event_kind::text);
  end if;

  if new.event_kinds is null or cardinality(new.event_kinds) not between 1 and 6
     or array_ndims(new.event_kinds)<>1 or array_lower(new.event_kinds,1)<>1
     or array_position(new.event_kinds,null) is not null
     or not new.event_kinds <@ array['wedding','first_birthday','birthday','milestone_birthday','gathering','opening']
     or cardinality(new.event_kinds)<>(select count(distinct kind) from unnest(new.event_kinds) as kind) then
    raise exception 'SMARTSTORE_PRODUCT_EVENT_KINDS_INVALID' using errcode='23514';
  end if;
  new.event_kind := new.event_kinds[1]::public.event_kind;
  return new;
end $$;
revoke all on function public.smartstore_product_event_kinds_compat() from public,anon,authenticated;
create trigger smartstore_product_event_kinds_compat
before insert or update on public.smartstore_products
for each row execute function public.smartstore_product_event_kinds_compat();

alter table public.smartstore_products add constraint smartstore_product_event_kinds_valid check (
  cardinality(event_kinds) between 1 and 6 and event_kind::text=event_kinds[1]
  and event_kinds <@ array['wedding','first_birthday','birthday','milestone_birthday','gathering','opening']
);

-- Partial unique indexes enforce one active product per kind even when writes
-- arrive concurrently. Inactive products may overlap freely.
do $indexes$
declare kind text;
begin
  foreach kind in array array['wedding','first_birthday','birthday','milestone_birthday','gathering','opening'] loop
    execute format('create unique index %I on public.smartstore_products ((true)) where active and event_kinds @> array[%L]::text[]',
      'smartstore_products_active_kind_'||kind,kind);
  end loop;
end $indexes$;

commit;
