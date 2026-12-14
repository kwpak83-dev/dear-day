create or replace function public.reject_withdrawn_member_write()
returns trigger language plpgsql security definer set search_path=''
as $$
declare member uuid;
begin
 member := (to_jsonb(new)->>tg_argv[0])::uuid;
 if member is null or not public.account_withdrawal_active(member) then return new; end if;

 -- Deleting an invitation invokes the ledger FK's ON DELETE SET NULL.
 -- Permit only that nested update, scoped to the event the worker is deleting.
 if tg_relid = 'public.credit_ledger'::regclass and tg_op = 'UPDATE' then
  if auth.role() = 'service_role'
   and pg_trigger_depth() > 1
   and old.event_id::text = current_setting('dearday.withdrawal_cleanup_event', true)
   and new.event_id is null
   and (to_jsonb(new) - 'event_id') = (to_jsonb(old) - 'event_id')
   and not exists(select 1 from public.events where id=old.event_id)
  then return new; end if;
 end if;
 raise exception 'ACCOUNT_WITHDRAWING';
end $$;

create or replace function public.delete_withdrawn_invitation(p_event uuid,p_owner uuid,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 result jsonb;
 previous_scope text;
begin
 if auth.role() is distinct from 'service_role' then
  raise exception 'Service role required' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock_shared(721381,4);
 if not exists(select 1 from public.account_withdrawals where user_id=p_owner and completed_at is null)
  or exists(select 1 from public.admin_users where user_id=p_owner and is_active)
 then return null; end if;

 previous_scope := current_setting('dearday.withdrawal_cleanup_event', true);
 perform set_config('dearday.withdrawal_cleanup_event',p_event::text,true);
 result := public.delete_invitation_and_queue_storage(p_event,p_owner,p_expected_updated_at);
 perform set_config('dearday.withdrawal_cleanup_event',coalesce(previous_scope,''),true);

 if result is not null then
  insert into public.account_withdrawal_files(user_id,bucket,path)
  select owner_id,bucket,storage_path from public.invitation_storage_cleanup_jobs
  where owner_id=p_owner and event_id=p_event and split_part(storage_path,'/',1)=p_owner::text
  on conflict do nothing;
 end if;
 return result;
end $$;
