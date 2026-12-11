create function public.smartstore_begin_manual_sync(p_lease uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.smartstore_sync_state%rowtype;
begin
 update public.smartstore_sync_state
 set lease_id=p_lease,lease_until=clock_timestamp()+interval '3 minutes',last_started_at=clock_timestamp()
 where singleton and (lease_until is null or lease_until<clock_timestamp())
 returning * into s;
 if not found then return null; end if;
 return jsonb_build_object('cursor',s.cursor_at,'startedAt',s.last_started_at);
end $$;

revoke all on function public.smartstore_begin_manual_sync(uuid) from public, anon, authenticated;
grant execute on function public.smartstore_begin_manual_sync(uuid) to service_role;
