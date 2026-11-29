begin;

-- Exact event namespace, including nested paths. Flat legacy paths require review.
create or replace function public.is_expiration_photo(p_owner uuid, p_event uuid, p_path text)
returns boolean language sql immutable set search_path = pg_catalog
as $scope$
  select coalesce(
    p_owner is not null and p_event is not null and length(p_path) between 1 and 1024
    and split_part(p_path, '/', 1) = p_owner::text
    and split_part(p_path, '/', 2) in ('photo','gallery','notice')
    and split_part(p_path, '/', 3) = p_event::text
    and p_path like '%/%/%/_%'
    and p_path !~ '(^|/)([.]|[.][.])(/|$)|//|/$|[[:cntrl:]]'
    and strpos(p_path, chr(92)) = 0
    and lower(p_path) !~ '%(2e|2f|5c|00)', false)
$scope$;

create index if not exists invitation_photo_cleanup_event_idx
  on public.invitation_storage_cleanup_jobs(event_id,owner_id,id) where bucket='invitation-photos';

-- Runs under the deleting transaction's event lock, or an existing completed audit lock.
-- Storage metadata provides a complete prefix inventory (no REST page ceiling).
create or replace function public.queue_deleted_invitation_photos(
  p_owner uuid,p_event uuid,p_settings jsonb,p_cover text,p_prior jsonb,p_recover boolean
) returns jsonb language plpgsql security definer set search_path = pg_catalog,public
as $queue$
declare
  v_holds jsonb;
  v_ready integer;
begin
  with inventory as materialized (
    select name,coalesce(nullif(to_jsonb(o)->>'owner_id',''),to_jsonb(o)->>'owner') storage_owner
    from storage.objects o where bucket_id='invitation-photos' and (
      starts_with(name,p_owner || '/photo/' || p_event || '/') or
      starts_with(name,p_owner || '/gallery/' || p_event || '/') or
      starts_with(name,p_owner || '/notice/' || p_event || '/'))
  ), candidates as (
    select name path from inventory
    union select r.storage_path from public.invitation_upload_reservations r
      where (r.event_id,r.owner_id,r.bucket)=(p_event,p_owner,'invitation-photos')
    union select storage_path from public.event_media where event_id=p_event
    union select gallery_thumbnail_path from public.event_media where event_id=p_event
    union select storage_path from public.invitation_storage_object_references
      where event_id=p_event and bucket='invitation-photos'
    union select storage_path from public.invitation_storage_reference_candidates(coalesce(p_settings,'{}'),p_cover)
      where bucket='invitation-photos'
    union select storage_path from public.invitation_storage_cleanup_jobs
      where (event_id,owner_id,bucket)=(p_event,p_owner,'invitation-photos')
    union select value->>'path' from jsonb_array_elements(coalesce(p_prior,'[]'))
  ), evaluated as materialized (
    select c.path,i.name is not null as in_storage,case
      when not public.is_expiration_photo(p_owner,p_event,c.path) then 'unverified_path'
      when i.storage_owner is not null and i.storage_owner<>p_owner::text then 'storage_owner_mismatch'
      when exists (select 1 from public.invitation_upload_reservations r where
        (r.bucket,r.storage_path)=('invitation-photos',c.path) and (r.event_id,r.owner_id) is distinct from (p_event,p_owner))
        then 'reservation_owner_mismatch'
      when exists (select 1 from public.invitation_storage_object_references r where
        (r.bucket,r.storage_path)=('invitation-photos',c.path) and r.event_id<>p_event)
        then 'conflicting_reference'
      when exists (select 1 from public.invitation_storage_cleanup_jobs j where
        (j.bucket,j.storage_path)=('invitation-photos',c.path) and (j.event_id,j.owner_id) is distinct from (p_event,p_owner))
        then 'queue_conflict'
    end hold
    from candidates c left join inventory i on i.name=c.path where c.path is not null
  ), queued as (
    insert into public.invitation_storage_cleanup_jobs as j
      (event_id,owner_id,bucket,storage_path,expiration_path_verified)
    select p_event,p_owner,'invitation-photos',path,true from evaluated
      where hold is null order by path
    on conflict (bucket,storage_path) do update set
      expiration_path_verified=true,
      status=case when j.status='failed' or j.status='done' then 'pending' else j.status end,
      attempts=case when j.status in ('failed','done') then 0 else j.attempts end,
      last_error=case when j.status in ('failed','done') then null else j.last_error end,
      next_attempt_at=case when j.status in ('failed','done') then clock_timestamp() else j.next_attempt_at end,
      updated_at=clock_timestamp()
      where (j.event_id,j.owner_id)=(excluded.event_id,excluded.owner_id)
        and (j.status in ('pending','retry') or (p_recover and
          (j.status='failed' or (j.status='done' and exists(select 1 from inventory where name=j.storage_path)))))
    returning storage_path,status
  ), fenced as (
    insert into public.invitation_storage_objects as o(bucket,storage_path)
    select 'invitation-photos',q.storage_path from queued q
    on conflict (bucket,storage_path) do update set state='active' where o.state='deleted'
  )
  select (select count(*) from queued),
    coalesce(jsonb_agg(jsonb_build_object('path',path,'reason',hold) order by path) filter(where hold is not null),'[]')
    into v_ready,v_holds from evaluated;
  return jsonb_build_object('queued',v_ready,'holds',v_holds);
end;
$queue$;
revoke all on function public.queue_deleted_invitation_photos(uuid,uuid,jsonb,text,jsonb,boolean) from public,anon,authenticated,service_role;

create or replace function public.guard_expiration_photo_namespace()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $guard$
declare
  v_parts text[];
  v_owner uuid;
  v_event uuid;
  v_uuid constant text := '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$';
begin
  if new.bucket_id <> 'invitation-photos' then return new; end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'last_accessed_at') = (to_jsonb(old) - 'last_accessed_at') then return new; end if;
  end if;
  v_parts := string_to_array(new.name,'/');
  if v_parts[1] ~ v_uuid and v_parts[2] in ('photo','gallery','notice') and v_parts[3] ~ v_uuid then
    v_owner := v_parts[1]::uuid;
    v_event := v_parts[3]::uuid;
    perform 1 from public.events where id=v_event and owner_id=v_owner for key share;
    if not found and exists (
      select 1 from public.invitation_deletion_audit where event_id=v_event and owner_id=v_owner
        and outcome='completed' and storage_cleanup_eligible
    ) then
      raise exception 'Expired invitation photo directory is fenced' using errcode='23514';
    end if;
  end if;
  return new;
end;
$guard$;

CREATE OR REPLACE FUNCTION public.delete_invitation_and_queue_storage(
  p_event uuid, p_owner uuid, p_expected_updated_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $delete$
DECLARE
  invitation public.events%ROWTYPE;
  photos jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING ERRCODE = '42501';
  END IF;

  -- Match automatic deletion's job-then-event lock order.
  PERFORM 1 FROM public.invitation_deletion_jobs WHERE event_id = p_event FOR UPDATE;
  SELECT * INTO invitation FROM public.events WHERE id = p_event FOR UPDATE;
  IF NOT FOUND OR invitation.owner_id IS DISTINCT FROM p_owner
     OR invitation.updated_at IS DISTINCT FROM p_expected_updated_at
     OR invitation.status NOT IN ('draft', 'paid', 'published', 'suspended') THEN
    RETURN NULL;
  END IF;


  photos := public.queue_deleted_invitation_photos(p_owner,p_event,invitation.settings,invitation.cover_image_url,null,false);
  INSERT INTO public.invitation_deletion_audit
    (event_id,owner_id,outcome,details,storage_cleanup_eligible,event_kind,source_status,photo_cleanup_holds)
  VALUES (p_event,p_owner,'completed','Owner deletion committed; photo Storage verification pending',
    true,invitation.kind::text,invitation.status::text,photos->'holds');
  DELETE FROM public.events WHERE id=p_event;
  IF NOT FOUND THEN RAISE EXCEPTION 'Locked invitation was not deleted'; END IF;
  RETURN jsonb_build_object('queued',photos->'queued','held',jsonb_array_length(photos->'holds'),'photo_only',true);
END;
$delete$;

create or replace function public.finalize_invitation_deletion(
  p_job_id uuid, p_claim_token uuid, p_files jsonb default '[]'::jsonb
) returns boolean
language plpgsql security definer set search_path = public
as $finalize$
declare
  v_job public.invitation_deletion_jobs%rowtype;
  v_event public.events%rowtype;
  v_due timestamptz;
  v_photo_holds jsonb;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files) > 1000 then
    raise exception 'Invalid file manifest' using errcode = '22023';
  end if;
  select * into v_job from public.invitation_deletion_jobs where id=p_job_id for update;
  if not found or v_job.status <> 'processing' or
     p_claim_token is null or v_job.claim_token is null or
     v_job.claim_token <> p_claim_token or
     v_job.claimed_at is null or v_job.lease_expires_at is null or
     v_job.lease_expires_at <= clock_timestamp() or
     v_job.attempts > 10 then
    return false;
  end if;
  select * into v_event from public.events where id=v_job.event_id for update;
  if not found or not v_event.retention_delete_eligible or v_event.owner_id <> v_job.owner_id then
    return false;
  end if;
  -- Revalidate under the event lock: a draft may have been saved or paid
  -- after the job was scheduled. A stale job must never delete that event.
  if v_event.status = 'draft' then
    if v_event.updated_at is null then return false; end if;
    v_due := v_event.updated_at + interval '720 hours';
  elsif v_event.status in ('published','suspended') and
        v_event.retention_v2 and v_event.starts_at is not null then
    v_due := public.event_retention_deadline_kst(v_event.starts_at);
  else
    return false;
  end if;
  if v_due > clock_timestamp() or v_due <> v_job.due_at or
     v_job.lease_expires_at <= clock_timestamp() then
    return false;
  end if;

  v_photo_holds := public.queue_deleted_invitation_photos(v_event.owner_id,v_event.id,
    v_event.settings,v_event.cover_image_url,
    (select jsonb_agg(jsonb_build_object('path',f->>'storage_path')) from jsonb_array_elements(p_files) f
      where f->>'bucket'='invitation-photos' and starts_with(f->>'storage_path',v_event.owner_id || '/')),
    false)->'holds';
  insert into public.invitation_deletion_audit(
    event_id,owner_id,outcome,details,storage_cleanup_eligible,event_kind,source_status,photo_cleanup_holds)
    values(v_event.id,v_event.owner_id,'completed',
      'Automatic 30-day DB deletion committed; photo Storage verification pending',
      true,v_event.kind::text,v_event.status::text,v_photo_holds);
  delete from public.events where id=v_event.id;
  return true;
end;
$finalize$;

-- A due photo job is claimable only after a completed deletion of its exact
-- owner/event pair. An ambiguous path is retained as review, without a remove.
create or replace function public.claim_scoped_invitation_storage_cleanup(p_job_id bigint)
returns table(bucket text, storage_path text, attempt integer)
language plpgsql security definer set search_path = pg_catalog,public
as $claim$
declare
  j public.invitation_storage_cleanup_jobs%rowtype;
  eligible boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  select * into j from public.invitation_storage_cleanup_jobs q
    where q.id=p_job_id and q.bucket='invitation-photos' for update;
  if not found or j.status not in ('pending','retry') or j.next_attempt_at>clock_timestamp() then return; end if;
  if j.attempts>=10 then
    update public.invitation_storage_cleanup_jobs q set status='failed',
      last_error='Storage cleanup attempt limit reached',updated_at=clock_timestamp() where q.id=j.id;
    return;
  end if;
  eligible := public.is_expiration_photo(j.owner_id,j.event_id,j.storage_path)
    and not exists(select 1 from public.events where id=j.event_id)
    and exists(select 1 from public.invitation_deletion_audit a where
      (a.event_id,a.owner_id)=(j.event_id,j.owner_id) and a.outcome='completed' and a.storage_cleanup_eligible);
  if eligible then
    insert into public.invitation_storage_objects(bucket,storage_path)
      values(j.bucket,j.storage_path) on conflict on constraint invitation_storage_objects_pkey do nothing;
    -- Reference creation uses this same lock. Check references only after
    -- acquiring it so a concurrent attachment cannot escape the fence.
    perform 1 from public.invitation_storage_objects o where (o.bucket,o.storage_path)=(j.bucket,j.storage_path) for update;
  end if;
  if not eligible
    or exists(select 1 from storage.objects o where (o.bucket_id,o.name)=(j.bucket,j.storage_path)
      and coalesce(nullif(to_jsonb(o)->>'owner_id',''),to_jsonb(o)->>'owner')<>j.owner_id::text)
    or exists(select 1 from public.invitation_upload_reservations r where (r.bucket,r.storage_path)=(j.bucket,j.storage_path)
      and (r.owner_id,r.event_id) is distinct from (j.owner_id,j.event_id))
    or exists(select 1 from public.invitation_storage_object_references r where (r.bucket,r.storage_path)=(j.bucket,j.storage_path))
  then
    update public.invitation_storage_cleanup_jobs q set status='failed',
      last_error='Preserved: photo ownership requires review',updated_at=clock_timestamp() where q.id=j.id;
    return;
  end if;
  update public.invitation_storage_objects o set state='deleting' where (o.bucket,o.storage_path)=(j.bucket,j.storage_path);
  return query update public.invitation_storage_cleanup_jobs q set status='retry',attempts=q.attempts+1,
    next_attempt_at=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp()
    where q.id=j.id returning q.bucket,q.storage_path,q.attempts;
end;
$claim$;

-- Recovery is explicitly event-scoped. Dry-run neither mutates state nor
-- invokes Storage; bytes and presence come from the Storage catalog snapshot.
create or replace function public.recover_deleted_invitation_photos(p_event uuid,p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public
as $recover$
declare
  a public.invitation_deletion_audit%rowtype;
  result jsonb;
  inventory jsonb;
  prior_holds jsonb;
  legacy_label constant text := E'\nPreserved photo references: ';
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_event is null or p_apply is null then raise exception 'Explicit event and mode required' using errcode='22023'; end if;
  select * into a from public.invitation_deletion_audit x
    where x.event_id=p_event and x.outcome='completed' and x.storage_cleanup_eligible
    order by x.recorded_at desc,x.id desc limit 1;
  if not found or exists(select 1 from public.events where id=p_event)
    or exists(select 1 from public.invitation_deletion_audit x where x.event_id=p_event
      and x.outcome='completed' and x.owner_id is distinct from a.owner_id)
  then raise exception 'Unambiguous completed deletion required' using errcode='22023'; end if;
  if p_apply then
    select * into a from public.invitation_deletion_audit where id=a.id for update;
  end if;
  prior_holds:=a.photo_cleanup_holds;
  if prior_holds is null and strpos(coalesce(a.details,''),legacy_label)>0 then
    prior_holds:=substr(a.details,strpos(a.details,legacy_label)+length(legacy_label))::jsonb;
  end if;
  if p_apply then
    result:=public.queue_deleted_invitation_photos(a.owner_id,p_event,null,null,prior_holds,true);
    update public.invitation_deletion_audit set photo_cleanup_holds=result->'holds' where id=a.id;
    -- The operator receives aggregate counts, never paths from the holds.
    return jsonb_build_object('mode','queue','events',1,'queued',result->'queued','excluded',jsonb_array_length(result->'holds'));
  end if;
  with jobs as (
    select * from public.invitation_storage_cleanup_jobs j
    where (j.event_id,j.owner_id,j.bucket)=(p_event,a.owner_id,'invitation-photos')
  ), objects as materialized (
    select o.name,o.metadata,case
      when not public.is_expiration_photo(a.owner_id,p_event,o.name) then 'unverified_path'
      when coalesce(nullif(to_jsonb(o)->>'owner_id',''),to_jsonb(o)->>'owner')<>a.owner_id::text then 'storage_owner_mismatch'
      when exists(select 1 from public.invitation_upload_reservations r where (r.bucket,r.storage_path)=(o.bucket_id,o.name)
        and (r.owner_id,r.event_id) is distinct from (a.owner_id,p_event)) then 'reservation_owner_mismatch'
      when exists(select 1 from public.invitation_storage_object_references r where (r.bucket,r.storage_path)=(o.bucket_id,o.name))
        then 'conflicting_reference'
      when exists(select 1 from public.invitation_storage_cleanup_jobs j where (j.bucket,j.storage_path)=(o.bucket_id,o.name)
        and (j.event_id,j.owner_id) is distinct from (p_event,a.owner_id)) then 'queue_conflict'
      end hold
    from storage.objects o where o.bucket_id='invitation-photos' and (
      starts_with(o.name,a.owner_id || '/photo/' || p_event || '/') or
      starts_with(o.name,a.owner_id || '/gallery/' || p_event || '/') or
      starts_with(o.name,a.owner_id || '/notice/' || p_event || '/'))
  ), excluded as (
    select name,hold from objects where hold is not null
    union select storage_path,'unverified_path' from jobs where not public.is_expiration_photo(a.owner_id,p_event,storage_path)
    union select value->>'path','unverified_path' from jsonb_array_elements(coalesce(prior_holds,'[]'))
      where not public.is_expiration_photo(a.owner_id,p_event,value->>'path')
  )
  select jsonb_build_object('mode','dry-run','events',1,
    'jobStatuses',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from jobs group by status) g),'{}'),
    'previousFailures',coalesce((select jsonb_object_agg(reason,n) from
      (select coalesce(last_error,'unknown') reason,count(*) n from jobs where status='failed' group by 1) g),'{}'),
    'storageRemaining',count(*),'eligible',count(*) filter(where hold is null),
    'excluded',coalesce((select jsonb_object_agg(hold,n) from (select hold,count(*) n from excluded group by hold) g),'{}'),
    'alreadyAbsent',(select count(*) from jobs where public.is_expiration_photo(a.owner_id,p_event,storage_path)
      and not exists(select 1 from objects where name=storage_path)),
    'estimatedBytes',coalesce(sum(case when hold is null and metadata->>'size' ~ '^[0-9]{1,18}$' then (metadata->>'size')::bigint end),0))
  into inventory from objects;
  return inventory;
end;
$recover$;
revoke all on function public.recover_deleted_invitation_photos(uuid,boolean) from public,anon,authenticated;
grant execute on function public.recover_deleted_invitation_photos(uuid,boolean) to service_role;

-- Count holds that have no review-classified queue row. The caller already
-- counts those rows separately, with its own job updated-at window.
create or replace function public.count_unqueued_invitation_photo_holds(p_since timestamptz,p_event uuid)
returns bigint language sql stable security invoker set search_path=pg_catalog,public
as $holds$
  with latest as (
    select distinct on (event_id,owner_id) event_id,owner_id,photo_cleanup_holds,recorded_at
    from public.invitation_deletion_audit
    where outcome='completed' and storage_cleanup_eligible and (p_event is null or event_id=p_event)
    order by event_id,owner_id,recorded_at desc,id desc
  )
  select count(*) from latest a cross join lateral jsonb_array_elements(coalesce(a.photo_cleanup_holds,'[]')) h
  where (p_since is null or a.recorded_at>=p_since)
    and not exists(select 1 from public.invitation_storage_cleanup_jobs j
      where (j.event_id,j.owner_id,j.bucket,j.storage_path)=(a.event_id,a.owner_id,'invitation-photos',h->>'path')
      and (p_since is null or j.updated_at>=p_since)
      and ((j.status='failed' and j.last_error like 'Preserved:%') or
           (j.status in ('pending','retry') and j.last_error='Storage reference or ownership requires review')))
$holds$;
revoke all on function public.count_unqueued_invitation_photo_holds(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.count_unqueued_invitation_photo_holds(timestamptz,uuid) to service_role;
commit;
