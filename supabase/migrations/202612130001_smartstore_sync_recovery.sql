alter table public.smartstore_purchase_intents drop constraint smartstore_purchase_intents_attempts_check;
alter table public.smartstore_purchase_intents add constraint smartstore_purchase_intents_attempts_check check (attempts between 0 and 3);
alter table public.smartstore_purchase_intents add column priority_v2_ticket uuid;

create function public.smartstore_begin_priority_internal(p_lease uuid,p_user uuid,p_ticket uuid,p_v2 boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.smartstore_sync_state%rowtype; i public.smartstore_purchase_intents%rowtype;
 n timestamptz; late boolean; gap interval;
begin
 -- The withdrawal migration takes this same gate in exclusive mode before writing.
 perform pg_advisory_xact_lock_shared(721381,4);
 select * into s from public.smartstore_sync_state where singleton for update;
 select * into i from public.smartstore_purchase_intents where user_id=p_user and ticket=p_ticket for update;
 if not found then return jsonb_build_object('status','expired'); end if;
 n := clock_timestamp();
 if i.opened_at<n-interval '7 days' then return jsonb_build_object('status','expired'); end if;
 late := i.opened_at<n-interval '30 minutes';
 if (late and i.follow_up_at is not null) or (not late and i.attempts>=case when p_v2 then 3 else 2 end) then
  return jsonb_build_object('status','exhausted');
 end if;
 -- A legacy request cannot shorten the interval after DEV has leased this ticket.
 gap := case when p_v2 or i.priority_v2_ticket=i.ticket
  then case when i.attempts>=2 then interval '60 seconds' else interval '30 seconds' end
  else interval '25 seconds' end;
 if s.lease_until>n or s.last_priority_at>n-interval '15 seconds' or
    i.last_attempt_at>n-gap or
    (not late and i.attempts=0 and i.last_priority_at>n-interval '5 minutes') then
  return jsonb_build_object('status','waiting');
 end if;
 update public.smartstore_sync_state set lease_id=p_lease,lease_until=n+interval '3 minutes',last_priority_at=n where singleton;
 update public.smartstore_purchase_intents set attempts=case when late then attempts else attempts+1 end,
  last_attempt_at=n,last_priority_at=n,follow_up_at=case when late then n else follow_up_at end,
  priority_v2_ticket=case when p_v2 then i.ticket else i.priority_v2_ticket end where user_id=p_user;
 return jsonb_build_object('status','leased','from',i.opened_at-interval '2 minutes',
  'windowEnd',case when late then i.opened_at+interval '1 hour' else n end,'startedAt',n);
end $$;
revoke all on function public.smartstore_begin_priority_internal(uuid,uuid,uuid,boolean) from public, anon, authenticated, service_role;

create or replace function public.smartstore_begin_priority(p_lease uuid,p_user uuid,p_ticket uuid)
returns jsonb language sql security definer set search_path = '' as $$
 select public.smartstore_begin_priority_internal(p_lease,p_user,p_ticket,false)
$$;

create function public.smartstore_begin_priority_v2(p_lease uuid,p_user uuid,p_ticket uuid)
returns jsonb language sql security definer set search_path = '' as $$
 select public.smartstore_begin_priority_internal(p_lease,p_user,p_ticket,true)
$$;
revoke all on function public.smartstore_begin_priority_v2(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.smartstore_begin_priority_v2(uuid,uuid,uuid) to service_role;
