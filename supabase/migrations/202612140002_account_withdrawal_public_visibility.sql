-- Preserve the event publication lifecycle. A committed withdrawal, not a
-- publication status change, is the visibility boundary.
do $migration$
declare
  original text := pg_get_functiondef('public.confirm_account_withdrawal(text,text,uuid[],uuid)'::regprocedure);
  reset_event constant text := 'update public.events set status=''draft'' where owner_id=member and status in (''paid'',''published'',''suspended'');';
begin
  if strpos(original, reset_event) = 0 then
    raise exception 'Unexpected confirm_account_withdrawal definition';
  end if;
  execute replace(original, reset_event, '');
end
$migration$;

-- The view keeps the owner check inside the same snapshot as the event read.
-- Public handlers use service_role, which bypasses table RLS.
create view public.public_invitation_events with (security_invoker = true) as
select e.*
from public.events e
where not public.account_withdrawal_active(e.owner_id);

revoke all on public.public_invitation_events from public, anon, authenticated, service_role;
grant select on public.public_invitation_events to service_role;

create or replace function public.is_published_event(target_event_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.public_invitation_events e where e.id = target_event_id
      and public.invitation_public_at(e.status::text,e.retention_v2,e.starts_at,e.service_expires_at,now())
  );
$$;

create policy "withdrawn invitations are hidden" on public.events
  as restrictive for select to anon, authenticated
  using (owner_id = (select auth.uid()) or public.is_published_event(id));
