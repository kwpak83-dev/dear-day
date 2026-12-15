begin;

create table public.invitation_photo_admin_deletions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  job_id bigint not null,
  event_id uuid not null,
  storage_path text not null,
  prior_reason text,
  attempt integer,
  requested_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  outcome text check (outcome in ('deleted', 'unconfirmed'))
);
alter table public.invitation_photo_admin_deletions enable row level security;
revoke all on public.invitation_photo_admin_deletions from public, anon, authenticated;
grant select on public.invitation_photo_admin_deletions to service_role;

create function public.claim_admin_held_photo(p_admin uuid,p_event uuid,p_path text)
returns table(request_id uuid,storage_path text)
language plpgsql security definer set search_path=pg_catalog,public
as $claim$
declare
  a public.invitation_deletion_audit%rowtype;
  j public.invitation_storage_cleanup_jobs%rowtype;
  c record;
  previous_reason text;
  request uuid;
begin
  if auth.role() is distinct from 'service_role' or p_admin is null then
    raise exception 'Service role required' using errcode='42501';
  end if;
  -- The same deleted-event and namespace invariants as recovery, narrowed to one path.
  select * into a from public.invitation_deletion_audit
    where event_id=p_event and outcome='completed' and storage_cleanup_eligible
    order by recorded_at desc,id desc limit 1 for update;
  if not found or not public.is_expiration_photo(a.owner_id,p_event,p_path)
    or exists(select 1 from public.invitation_deletion_audit
      where event_id=p_event and outcome='completed' and owner_id is distinct from a.owner_id)
  then raise exception 'Photo deletion not permitted' using errcode='22023'; end if;
  select * into j from public.invitation_storage_cleanup_jobs q
    where (q.bucket,q.storage_path)=('invitation-photos',p_path) for update;
  if found then
    if (j.event_id,j.owner_id) is distinct from (p_event,a.owner_id) or not coalesce(
      (j.status='failed' and j.last_error like 'Preserved:%')
      or (j.status in ('pending','retry') and j.next_attempt_at<>'infinity'
        and j.last_error='Storage reference or ownership requires review')
      or (j.status='retry' and j.next_attempt_at='infinity' and exists (
        select 1 from public.invitation_photo_admin_deletions l
        where l.job_id=j.id and l.attempt=j.attempts and l.finished_at is null
          and l.requested_at < clock_timestamp()-interval '5 minutes')),false)
    then raise exception 'Photo deletion not permitted' using errcode='22023'; end if;
    previous_reason:=j.last_error;
    update public.invitation_photo_admin_deletions set finished_at=clock_timestamp(),outcome='unconfirmed'
      where job_id=j.id and finished_at is null;
    update public.invitation_storage_cleanup_jobs set
      status='pending',next_attempt_at=clock_timestamp(),expiration_path_verified=true
      where id=j.id;
  else
    if not exists(select 1 from jsonb_array_elements(coalesce(a.photo_cleanup_holds,'[]')) h
      where h->>'path'=p_path)
    then raise exception 'Photo deletion not permitted' using errcode='22023'; end if;
    insert into public.invitation_storage_cleanup_jobs
      (event_id,owner_id,bucket,storage_path,expiration_path_verified)
      values(p_event,a.owner_id,'invitation-photos',p_path,true) returning * into j;
  end if;
  -- Reuse the worker claim, including the reference fence and the ownership checks.
  select * into c from public.claim_scoped_invitation_storage_cleanup(j.id);
  if not found or exists(select 1 from public.invitation_upload_reservations r
    where (r.bucket,r.storage_path)=('invitation-photos',p_path) and r.status='reserved')
  then raise exception 'Photo deletion not permitted' using errcode='22023'; end if;
  -- Keep an interrupted manual attempt out of the normal Cron queue.
  update public.invitation_storage_cleanup_jobs set next_attempt_at='infinity',
    last_error='Storage reference or ownership requires review' where id=j.id;
  insert into public.invitation_photo_admin_deletions
    (admin_id,job_id,event_id,storage_path,prior_reason,attempt)
    values(p_admin,j.id,p_event,p_path,previous_reason,c.attempt) returning id into request;
  return query select request,c.storage_path::text;
end;
$claim$;

create function public.settle_admin_held_photo(p_admin uuid,p_request uuid,p_verified boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,public
as $settle$
declare l public.invitation_photo_admin_deletions%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_verified is null then return false; end if;
  select * into l from public.invitation_photo_admin_deletions
    where id=p_request and admin_id=p_admin and finished_at is null;
  if not found then return false; end if;
  perform 1 from public.invitation_storage_cleanup_jobs where id=l.job_id for update;
  if not exists(select 1 from public.invitation_photo_admin_deletions where id=l.id and finished_at is null)
    or (p_verified and exists(select 1 from storage.objects where bucket_id='invitation-photos' and name=l.storage_path))
    or not public.settle_scoped_invitation_storage_cleanup(l.job_id,l.attempt,p_verified)
  then return false; end if;
  if not p_verified then
    update public.invitation_storage_cleanup_jobs set status='failed',
      last_error='Preserved: manual photo deletion unconfirmed' where id=l.job_id;
  end if;
  update public.invitation_photo_admin_deletions set finished_at=clock_timestamp(),
    outcome=case when p_verified then 'deleted' else 'unconfirmed' end where id=l.id;
  return true;
end;
$settle$;

revoke all on function public.claim_admin_held_photo(uuid,uuid,text),public.settle_admin_held_photo(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_admin_held_photo(uuid,uuid,text),public.settle_admin_held_photo(uuid,uuid,boolean) to service_role;
commit;
