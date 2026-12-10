-- Priority checkout refresh uses the same seller-wide lease as normal refresh.
alter table public.smartstore_sync_state add column last_priority_at timestamptz;
alter table public.smartstore_sync_state add column batch_enabled boolean not null default false;
alter table public.smartstore_sync_state add column batch_interval_minutes integer not null default 360
 check (batch_interval_minutes between 10 and 1440 and batch_interval_minutes % 10 = 0);
alter table public.smartstore_sync_state add column last_batch_started_at timestamptz;

create table public.smartstore_purchase_intents (
 user_id uuid primary key references auth.users(id) on delete cascade,
 ticket uuid not null unique,
 channel_id text not null references public.smartstore_products(channel_id),
 opened_at timestamptz not null,
 last_attempt_at timestamptz,
 last_priority_at timestamptz,
 follow_up_at timestamptz,
 attempts integer not null default 0 check (attempts between 0 and 2)
);
create table public.smartstore_api_usage (
 month_start date primary key,
 calls integer not null check (calls >= 0)
);
create table public.smartstore_manual_checks (
 user_id uuid primary key references auth.users(id) on delete cascade,
 last_started_at timestamptz not null
);
alter table public.smartstore_purchase_intents enable row level security;
alter table public.smartstore_api_usage enable row level security;
alter table public.smartstore_manual_checks enable row level security;
revoke all on public.smartstore_purchase_intents,public.smartstore_api_usage,public.smartstore_manual_checks from public,anon,authenticated;
grant select on public.smartstore_api_usage,public.smartstore_purchase_intents to service_role;

create function public.smartstore_open_purchase(p_user uuid,p_channel text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
 if not exists(select 1 from public.smartstore_products where channel_id=p_channel and active) then
  raise exception 'PRODUCT_NOT_ACTIVE';
 end if;
 insert into public.smartstore_purchase_intents(user_id,ticket,channel_id,opened_at)
 values(p_user,gen_random_uuid(),p_channel,clock_timestamp())
 on conflict(user_id) do update set
  ticket=excluded.ticket,channel_id=excluded.channel_id,opened_at=excluded.opened_at,
  attempts=0,last_attempt_at=null,follow_up_at=null
 where smartstore_purchase_intents.opened_at<clock_timestamp()-interval '5 minutes'
 or exists(select 1 from public.smartstore_orders o where o.user_id=p_user
  and o.channel_id=smartstore_purchase_intents.channel_id and o.granted_at is not null
  and o.paid_at>=smartstore_purchase_intents.opened_at)
 returning ticket into t;
 if t is null then
  select ticket into t from public.smartstore_purchase_intents
   where user_id=p_user and channel_id=p_channel;
 end if;
 return t;
end $$;

create function public.smartstore_begin_priority(p_lease uuid,p_user uuid,p_ticket uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.smartstore_sync_state%rowtype; i public.smartstore_purchase_intents%rowtype;
 n timestamptz := clock_timestamp(); late boolean;
begin
 select * into s from public.smartstore_sync_state where singleton for update;
 select * into i from public.smartstore_purchase_intents where user_id=p_user and ticket=p_ticket for update;
 if not found or i.opened_at<n-interval '7 days' then return jsonb_build_object('status','expired'); end if;
 late := i.opened_at<n-interval '30 minutes';
 if (late and i.follow_up_at is not null) or (not late and i.attempts>=2) then
  return jsonb_build_object('status','exhausted');
 end if;
 if s.lease_until>n or s.last_priority_at>n-interval '15 seconds' or
    i.last_attempt_at>n-interval '25 seconds' or
    (i.attempts=0 and i.last_priority_at>n-interval '5 minutes') then
  return jsonb_build_object('status','waiting');
 end if;
 update public.smartstore_sync_state set lease_id=p_lease,lease_until=n+interval '3 minutes',last_priority_at=n where singleton;
 update public.smartstore_purchase_intents set attempts=case when late then attempts else attempts+1 end,
  last_attempt_at=n,last_priority_at=n,follow_up_at=case when late then n else follow_up_at end where user_id=p_user;
 return jsonb_build_object('status','leased','from',i.opened_at-interval '2 minutes',
  'windowEnd',case when late then i.opened_at+interval '1 hour' else n end,'startedAt',n);
end $$;

create function public.smartstore_reserve_api_call(p_limit integer,p_reserve integer,p_priority boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare cap integer; m date; used integer;
begin
 if p_limit is null or p_limit not between 1 and 100000 or p_reserve is null or p_reserve not between 0 and p_limit
  then return false; end if;
 cap := p_limit - case when p_priority then 0 else p_reserve end;
 if cap=0 then return false; end if;
 m := date_trunc('month',clock_timestamp() at time zone 'Asia/Seoul')::date;
 insert into public.smartstore_api_usage(month_start,calls) values(m,1)
 on conflict(month_start) do update set calls=smartstore_api_usage.calls+1
 where smartstore_api_usage.calls<cap returning calls into used;
 return used is not null;
end $$;

create function public.smartstore_begin_scheduled(p_lease uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.smartstore_sync_state%rowtype;
 n timestamptz := clock_timestamp();
begin
 update public.smartstore_sync_state set
  lease_id=p_lease,lease_until=n+interval '3 minutes',last_started_at=n,last_batch_started_at=n
 where singleton and batch_enabled
  and (lease_until is null or lease_until<n)
  and (last_started_at is null or last_started_at<=n-interval '10 minutes')
  and (last_batch_started_at is null or last_batch_started_at<=n-make_interval(mins=>batch_interval_minutes))
 returning * into s;
 if not found then return null; end if;
 return jsonb_build_object('cursor',s.cursor_at,'startedAt',s.last_started_at);
end $$;

create function public.smartstore_begin_discovery(p_lease uuid,p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.smartstore_sync_state%rowtype; accepted uuid;
 n timestamptz := clock_timestamp();
begin
 select * into s from public.smartstore_sync_state where singleton for update;
 if s.lease_until>n or s.last_started_at>n-interval '10 minutes' then
  return jsonb_build_object('status','waiting');
 end if;
 insert into public.smartstore_manual_checks(user_id,last_started_at) values(p_user,n)
 on conflict(user_id) do update set last_started_at=n
 where smartstore_manual_checks.last_started_at<=n-interval '1 hour' returning user_id into accepted;
 if accepted is null then return jsonb_build_object('status','waiting'); end if;
 update public.smartstore_sync_state set lease_id=p_lease,lease_until=n+interval '3 minutes',last_started_at=n where singleton;
 return jsonb_build_object('status','leased','from',n-interval '24 hours','windowEnd',n,'startedAt',n);
end $$;

revoke all on function public.smartstore_open_purchase(uuid,text),public.smartstore_begin_priority(uuid,uuid,uuid),
 public.smartstore_reserve_api_call(integer,integer,boolean),public.smartstore_begin_scheduled(uuid),
 public.smartstore_begin_discovery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.smartstore_open_purchase(uuid,text),public.smartstore_begin_priority(uuid,uuid,uuid),
 public.smartstore_reserve_api_call(integer,integer,boolean),public.smartstore_begin_scheduled(uuid),
 public.smartstore_begin_discovery(uuid,uuid) to service_role;

