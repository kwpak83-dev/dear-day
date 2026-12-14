alter table public.smartstore_purchase_intents
 add column lookup_v3 boolean not null default false,
 add column returned_at timestamptz,
 add column return_auto_at timestamptz,
 add column manual_attempts integer not null default 0 check (manual_attempts >= 0);

create function public.smartstore_open_purchase_v3(p_user uuid,p_channel text)
returns uuid language plpgsql security definer set search_path='' as $$
declare t uuid := gen_random_uuid(); n timestamptz;
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 perform 1 from public.smartstore_sync_state where singleton for update;
 if not exists(select 1 from public.smartstore_products where channel_id=p_channel and active) then
  raise exception 'PRODUCT_NOT_ACTIVE';
 end if;
 n := clock_timestamp();
 insert into public.smartstore_purchase_intents as i(user_id,ticket,channel_id,opened_at,lookup_v3)
 values(p_user,t,p_channel,n,true)
 on conflict(user_id) do update set
  ticket=t,channel_id=p_channel,lookup_v3=true,attempts=0,manual_attempts=0,
  returned_at=null,return_auto_at=null,follow_up_at=null,
  opened_at=case when i.channel_id=p_channel and i.opened_at>n-interval '30 minutes'
   and not exists(select 1 from public.smartstore_orders o where o.user_id=p_user and o.channel_id=i.channel_id
    and o.granted_at is not null and o.paid_at>=i.opened_at)
   then i.opened_at else n end;
 -- last_attempt_at is deliberately shared across checkout tickets.
 return t;
end $$;

create function public.smartstore_begin_customer_lookup(p_lease uuid,p_user uuid,p_ticket uuid,p_automatic boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.smartstore_sync_state%rowtype; i public.smartstore_purchase_intents%rowtype; n timestamptz;
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 select * into s from public.smartstore_sync_state where singleton for update;
 select * into i from public.smartstore_purchase_intents where user_id=p_user and ticket=p_ticket for update;
 n := clock_timestamp();
 if not found or i.opened_at<n-interval '7 days' then return jsonb_build_object('status','expired'); end if;
 if p_automatic then
  if i.return_auto_at is not null or (not i.lookup_v3 and (i.attempts>0 or i.follow_up_at is not null)) then
   return jsonb_build_object('status','exhausted');
  end if;
  update public.smartstore_purchase_intents set returned_at=coalesce(returned_at,n) where user_id=p_user;
 elsif i.returned_at is null and (i.lookup_v3 or (i.attempts=0 and i.follow_up_at is null)) then
  return jsonb_build_object('status','not_returned');
 end if;
 if s.lease_until>n or s.last_priority_at>n-interval '15 seconds' or i.last_attempt_at>n-interval '30 seconds' then
  return jsonb_build_object('status','waiting');
 end if;
 update public.smartstore_sync_state set lease_id=p_lease,lease_until=n+interval '3 minutes',last_priority_at=n where singleton;
 update public.smartstore_purchase_intents set last_attempt_at=n,last_priority_at=n,
  return_auto_at=case when p_automatic then n else return_auto_at end,
  manual_attempts=manual_attempts+case when p_automatic then 0 else 1 end
 where user_id=p_user;
 return jsonb_build_object('status','leased','from',i.opened_at-interval '2 minutes',
  'windowEnd',case when i.opened_at<n-interval '30 minutes' then i.opened_at+interval '1 hour' else n end,'startedAt',n);
end $$;

revoke all on function public.smartstore_open_purchase_v3(uuid,text),
 public.smartstore_begin_customer_lookup(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.smartstore_open_purchase_v3(uuid,text),
 public.smartstore_begin_customer_lookup(uuid,uuid,uuid,boolean) to service_role;

-- Old MAIN keeps its RPC contract and can finish a v3 return once.
do $migration$
declare
 definition text := pg_get_functiondef('public.smartstore_begin_priority_internal(uuid,uuid,uuid,boolean)'::regprocedure);
 open_definition text := pg_get_functiondef('public.smartstore_open_purchase(uuid,text)'::regprocedure);
 old_reset constant text := 'attempts=0,last_attempt_at=null,follow_up_at=null';
 adjusted text;
begin
 adjusted := replace(definition,
  'if i.opened_at<n-interval ''7 days'' then',
  'if i.lookup_v3 then return public.smartstore_begin_customer_lookup(p_lease,p_user,p_ticket,true); end if;' || chr(10)
   || ' if i.opened_at<n-interval ''7 days'' then');
 if adjusted=definition or strpos(open_definition,old_reset)=0 then
  raise exception 'Unexpected legacy purchase functions';
 end if;
 execute adjusted;
 execute replace(open_definition,old_reset,
  'attempts=0,follow_up_at=null,lookup_v3=false,returned_at=null,return_auto_at=null,manual_attempts=0');
end
$migration$;
