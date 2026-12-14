-- Keep existing RPC names, ACLs, shared leases and the separate seven-day follow-up.
do $migration$
declare
 definition text := pg_get_functiondef('public.smartstore_begin_priority_internal(uuid,uuid,uuid,boolean)'::regprocedure);
 adjusted text;
 open_definition text := pg_get_functiondef('public.smartstore_open_purchase(uuid,text)'::regprocedure);
 renew_condition constant text := 'smartstore_purchase_intents.opened_at<clock_timestamp()-interval ''5 minutes''';
 open_insert constant text := 'insert into public.smartstore_purchase_intents(user_id,ticket,channel_id,opened_at)';
begin
 adjusted := regexp_replace(definition,
   'gap := case when p_v2 or i.priority_v2_ticket=i.ticket[[:space:]]+then case when i.attempts>=2 then interval ''60 seconds'' else interval ''30 seconds'' end[[:space:]]+else interval ''25 seconds'' end;',
   'gap := interval ''30 seconds'';');
 if adjusted=definition then raise exception 'Unexpected purchase lookup interval'; end if;
 if strpos(open_definition,renew_condition)=0 or strpos(open_definition,open_insert)=0 then
  raise exception 'Unexpected purchase ticket renewal policy';
 end if;
 execute adjusted;
 -- Reopening checkout must not reset unresolved attempts during the early window.
 -- Serialize the ticket write with discovery's check for an existing ticket.
 execute replace(replace(open_definition,renew_condition,
    'smartstore_purchase_intents.opened_at<clock_timestamp()-interval ''30 minutes'''),
    open_insert,'perform 1 from public.smartstore_sync_state where singleton for update;' || chr(10) || ' ' || open_insert);
end
$migration$;

create function public.smartstore_begin_discovery_internal(p_lease uuid,p_user uuid,p_recovery boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 s public.smartstore_sync_state%rowtype;
 purchase_opened timestamptz;
 accepted uuid;
 n timestamptz;
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 select * into s from public.smartstore_sync_state where singleton for update;
 select opened_at into purchase_opened from public.smartstore_purchase_intents where user_id=p_user for update;
 n := clock_timestamp();
 -- A tracked purchase can only use its priority ticket. Discovery may still
 -- revalidate already observed, older orders under the existing discovery quota.
 if purchase_opened is not null and (not p_recovery or not exists (
  select 1 from public.smartstore_orders where candidate_user_id=p_user
   and paid_at<purchase_opened and payable and not claim_seen and granted_at is null and auto_review_reason is null
 )) then return jsonb_build_object('status','waiting'); end if;
 if s.lease_until>n or s.last_started_at>n-interval '10 minutes' then
  return jsonb_build_object('status','waiting');
 end if;
 insert into public.smartstore_manual_checks(user_id,last_started_at) values(p_user,n)
 on conflict(user_id) do update set last_started_at=n
 where smartstore_manual_checks.last_started_at<=n-interval '1 hour' returning user_id into accepted;
 if accepted is null then return jsonb_build_object('status','waiting'); end if;
 update public.smartstore_sync_state set lease_id=p_lease,lease_until=n+interval '3 minutes',last_started_at=n where singleton;
 return jsonb_build_object(
  'status',case when purchase_opened is null then 'leased' else 'recovery' end,'from',n-interval '24 hours',
  'windowEnd',n,'startedAt',n,'recoveryBefore',purchase_opened
 );
end $$;

revoke all on function public.smartstore_begin_discovery_internal(uuid,uuid,boolean) from public, anon, authenticated, service_role;

create or replace function public.smartstore_begin_discovery(p_lease uuid,p_user uuid)
returns jsonb language sql security definer set search_path = '' as $$
 select public.smartstore_begin_discovery_internal(p_lease,p_user,false)
$$;

create function public.smartstore_begin_discovery_v2(p_lease uuid,p_user uuid)
returns jsonb language sql security definer set search_path = '' as $$
 select public.smartstore_begin_discovery_internal(p_lease,p_user,true)
$$;
revoke all on function public.smartstore_begin_discovery_v2(uuid,uuid) from public, anon, authenticated;
grant execute on function public.smartstore_begin_discovery_v2(uuid,uuid) to service_role;
