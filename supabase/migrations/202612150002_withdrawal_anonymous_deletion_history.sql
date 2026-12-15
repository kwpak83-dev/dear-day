begin;

create table public.anonymous_invitation_deletion_history (
  deleted_on_kst date not null,
  deletion_kind text not null check (deletion_kind in ('manual','automatic','other')),
  completed_count bigint not null,
  failed_count bigint not null,
  skipped_count bigint not null,
  photo_target_count bigint not null,
  photo_completed_count bigint not null,
  photo_unknown_count bigint not null,
  primary key (deleted_on_kst,deletion_kind)
);
alter table public.anonymous_invitation_deletion_history enable row level security;
revoke all on public.anonymous_invitation_deletion_history from public,anon,authenticated;
revoke all on public.anonymous_invitation_deletion_history from service_role;

create view public.admin_anonymous_invitation_deletion_history as
 select * from public.anonymous_invitation_deletion_history
 where completed_count+failed_count+skipped_count>=3
   and deleted_on_kst>(now() at time zone 'Asia/Seoul')::date-90;
revoke all on public.admin_anonymous_invitation_deletion_history from public,anon,authenticated;
grant select on public.admin_anonymous_invitation_deletion_history to service_role;

create function public.purge_anonymous_invitation_deletion_history()
returns void language sql security definer set search_path=''
as $purge$
 delete from public.anonymous_invitation_deletion_history
 where deleted_on_kst<=(now() at time zone 'Asia/Seoul')::date-90
$purge$;
revoke all on function public.purge_anonymous_invitation_deletion_history() from public,anon,authenticated;
grant execute on function public.purge_anonymous_invitation_deletion_history() to service_role;

create or replace function public.prepare_account_withdrawal_auth_delete(p_user uuid)
returns boolean language plpgsql security definer set search_path=''
as $prepare$
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 if not exists(select 1 from public.account_withdrawals where user_id=p_user and completed_at is null)
  or exists(select 1 from public.events where owner_id=p_user)
  or exists(select 1 from public.account_withdrawal_files where user_id=p_user)
  or exists(select 1 from public.invitation_upload_reservations where owner_id=p_user and status='reserved')
  or exists(select 1 from storage.objects where owner=p_user or owner_id=p_user::text)
  or exists(select 1 from public.admin_users where user_id=p_user and is_active)
  then return false; end if;
 delete from public.events_recovery_backup_20260925 where owner_id=p_user;
 delete from public.admin_invitation_access_logs where owner_id=p_user;

 -- Consume each original record once. A failed insert rolls back its deletion.
 with removed as (
   delete from public.invitation_deletion_audit where owner_id=p_user
   returning event_id,recorded_at,details,outcome,photo_cleanup_holds
 ), facts as (
 select (a.recorded_at at time zone 'Asia/Seoul')::date as deleted_on_kst,
   case when a.details like 'Owner deletion committed%' then 'manual'
        when a.details like 'Automatic %' then 'automatic'
        else 'other' end as deletion_kind,
   a.outcome,
   case when photos.targets>0 or jsonb_typeof(a.photo_cleanup_holds)='array' then photos.targets end as targets,
   case when photos.targets>0 or jsonb_typeof(a.photo_cleanup_holds)='array' then photos.completed end as completed
 from removed a
 cross join lateral (
   select count(*)::integer as targets,count(*) filter(where done)::integer as completed
   from (
      select candidate.path,bool_or(candidate.done) as done
      from (
        select j.storage_path as path,j.status='done' as done
        from public.invitation_storage_cleanup_jobs j
        where j.owner_id=p_user and j.event_id=a.event_id and j.bucket='invitation-photos'
        union all
        select h->>'path',false
        from jsonb_array_elements(case when jsonb_typeof(a.photo_cleanup_holds)='array'
          then a.photo_cleanup_holds else '[]'::jsonb end) h
      ) candidate
      where nullif(candidate.path,'') is not null
      group by candidate.path
   ) unique_photos
 ) photos
 where (a.recorded_at at time zone 'Asia/Seoul')::date>(now() at time zone 'Asia/Seoul')::date-90
 )
 insert into public.anonymous_invitation_deletion_history as history
   (deleted_on_kst,deletion_kind,completed_count,failed_count,skipped_count,
    photo_target_count,photo_completed_count,photo_unknown_count)
 select deleted_on_kst,deletion_kind,
   count(*) filter(where outcome='completed'),count(*) filter(where outcome='failed'),
   count(*) filter(where outcome='skipped'),coalesce(sum(targets),0),coalesce(sum(completed),0),
   count(*) filter(where targets is null)
 from facts group by deleted_on_kst,deletion_kind
 order by deleted_on_kst,deletion_kind
 on conflict (deleted_on_kst,deletion_kind) do update set
   completed_count=history.completed_count+excluded.completed_count,
   failed_count=history.failed_count+excluded.failed_count,
   skipped_count=history.skipped_count+excluded.skipped_count,
   photo_target_count=history.photo_target_count+excluded.photo_target_count,
   photo_completed_count=history.photo_completed_count+excluded.photo_completed_count,
   photo_unknown_count=history.photo_unknown_count+excluded.photo_unknown_count;

 -- The optional manual-photo journal stores the owner prefix in the path.
 if to_regclass('public.invitation_photo_admin_deletions') is not null then
   delete from public.invitation_photo_admin_deletions
     where starts_with(storage_path,p_user::text || '/');
 end if;
 delete from public.invitation_storage_cleanup_jobs where owner_id=p_user;
 delete from public.gallery_storage_cleanup where owner_id=p_user;
 delete from public.invitation_upload_reservations where owner_id=p_user;
 update public.inquiry_replies set admin_id=null where admin_id=p_user;
 return true;
end;
$prepare$;

revoke all on function public.prepare_account_withdrawal_auth_delete(uuid) from public,anon,authenticated;
grant execute on function public.prepare_account_withdrawal_auth_delete(uuid) to service_role;
commit;
