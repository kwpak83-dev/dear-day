create table public.account_withdrawals (
 user_id uuid primary key,
 status_key uuid not null unique,
 started_at timestamptz not null default now(),
 completed_at timestamptz,
 lease_until timestamptz,
 last_error text,
 provider_revoked boolean not null default false
);
create table public.account_withdrawal_requests (
 user_id uuid primary key references auth.users(id) on delete cascade,
 state_hash text not null unique,
 expires_at timestamptz not null
);
create table public.account_withdrawal_records (
 subject uuid not null,
 kind text not null,
 record_id text not null,
 recorded_at timestamptz not null,
 purge_at timestamptz not null,
 evidence jsonb not null,
 primary key(subject,kind,record_id)
);
create table public.account_withdrawal_orders (
 product_order_id text primary key references public.smartstore_orders(product_order_id),
 subject uuid not null,
 previously_granted boolean not null,
 review_reward_granted boolean not null
);
create table public.account_withdrawal_files (
 user_id uuid not null references public.account_withdrawals(user_id),
 bucket text not null check (bucket in ('invitation-photos','invitation-bgm','inquiry-attachments','review-evidence')),
 path text not null,
 retain_until timestamptz,
 primary key(user_id,bucket,path)
);
do $$
declare t text;
begin
 foreach t in array array['account_withdrawals','account_withdrawal_requests','account_withdrawal_records','account_withdrawal_orders','account_withdrawal_files'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 end loop;
end $$;
grant select,update on public.account_withdrawals to service_role;
grant select,delete on public.account_withdrawal_files to service_role;
grant select,delete on public.account_withdrawal_records to service_role;
grant delete on public.account_withdrawal_requests to service_role;

create function public.account_withdrawal_active(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.account_withdrawals where user_id=p_user) $$;
revoke all on function public.account_withdrawal_active(uuid) from public,anon,authenticated;
grant execute on function public.account_withdrawal_active(uuid) to service_role;

create function public.account_session_active()
returns boolean language sql stable security definer set search_path=''
as $$ select auth.uid() is null or not public.account_withdrawal_active(auth.uid()) $$;

-- Restrictive policies intersect with the existing grants and policies.
do $$
declare t regclass;
begin
 for t in select oid::regclass from pg_class where relrowsecurity and relnamespace='public'::regnamespace
 loop
  execute format('create policy account_session_active on %s as restrictive for all to authenticated using (public.account_session_active()) with check (public.account_session_active())',t);
 end loop;
end $$;

create function public.reject_withdrawn_member_write()
returns trigger language plpgsql security definer set search_path=''
as $$
declare member uuid;
begin
 member := (to_jsonb(new)->>tg_argv[0])::uuid;
 if member is null then return new; end if;
 if public.account_withdrawal_active(member) then raise exception 'ACCOUNT_WITHDRAWING'; end if;
 return new;
end $$;

do $$
declare x record;
begin
 for x in select * from (values ('events','owner_id'),('invitation_upload_reservations','owner_id'),
 ('credit_grants','user_id'),('credit_ledger','user_id'),('smartstore_review_applications','user_id'),
 ('smartstore_recipient_identities','user_id'),('smartstore_recipient_history','user_id'),
 ('smartstore_purchase_intents','user_id'),('smartstore_manual_checks','user_id'),
 ('inquiries','user_id'),('user_consents','user_id'),('admin_users','user_id')) as v(t,c)
 loop
  -- Reservation settlement must remain possible for already started uploads.
  execute format('create trigger reject_withdrawn_member before %s on public.%I for each row execute function public.reject_withdrawn_member_write(%L)',
   case when x.t='invitation_upload_reservations' then 'insert' else 'insert or update' end,x.t,x.c);
 end loop;
end $$;

create function public.reject_withdrawn_auth_write()
returns trigger language plpgsql security definer set search_path=''
as $$
declare member uuid := new.user_id::uuid;
begin
 -- GoTrue may already hold token/session rows. Do not enter the app gate
 -- from a native Auth transaction or wait while holding those rows.
 if member is null then return new; end if;
 perform 1 from auth.users where id=member for key share nowait;
 if public.account_withdrawal_active(member) then raise exception 'ACCOUNT_WITHDRAWING'; end if;
 return new;
end $$;
create trigger reject_withdrawn_session before insert or update on auth.sessions
 for each row execute function public.reject_withdrawn_auth_write();
create trigger reject_withdrawn_refresh_token before insert or update on auth.refresh_tokens
 for each row execute function public.reject_withdrawn_auth_write();

create function public.reject_withdrawn_storage_write()
returns trigger language plpgsql security definer set search_path=''
as $$
declare owner_prefix text; member uuid;
begin
 if new.bucket_id not in ('invitation-photos','invitation-bgm','inquiry-attachments','review-evidence') then return new; end if;
 owner_prefix := split_part(new.name,'/',1);
 if owner_prefix !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then return new; end if;
 member := owner_prefix::uuid;
 if public.account_withdrawal_active(member) then raise exception 'ACCOUNT_WITHDRAWING'; end if;
 return new;
end $$;
create trigger reject_withdrawn_storage_write before insert or update on storage.objects
 for each row execute function public.reject_withdrawn_storage_write();

create function public.reject_withdrawn_event_write()
returns trigger language plpgsql security definer set search_path=''
as $$
declare member uuid;
begin
 select owner_id into member from public.events where id=new.event_id;
 if member is not null then
  if public.account_withdrawal_active(member) then raise exception 'ACCOUNT_WITHDRAWING'; end if;
 end if;
 return new;
end $$;

do $$
declare t text;
begin
 foreach t in array array['event_media','event_hosts','event_locations','event_sections','event_contribution_accounts','guestbook_entries','rsvps','invitation_posters','invitation_storage_object_references'] loop
  execute format('create trigger reject_withdrawn_event_write before insert or update on public.%I for each row execute function public.reject_withdrawn_event_write()',t);
 end loop;
end $$;

create function public.account_withdrawal_order_guard()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if exists(select 1 from public.account_withdrawal_orders where product_order_id=new.product_order_id) or
    (new.granted_at is null and new.user_id is null and public.account_withdrawal_active(new.candidate_user_id)) then
  new.candidate_user_id:=null;
  new.approved_user_id:=null;
  new.match_status:='unmatched';
  new.auto_review_reason:='account_withdrawn';
  new.payable:=false;
  new.recipient_key:=null;
  new.recipient_phone_key:=null;
  new.approved_recipient_key:=null;
  if tg_op='UPDATE' and old.granted_at is distinct from new.granted_at then
   raise exception 'WITHDRAWN_ORDER_GRANT';
  end if;
 end if;
 return new;
end $$;
create trigger account_withdrawal_order_guard before insert or update on public.smartstore_orders
 for each row execute function public.account_withdrawal_order_guard();

create function public.account_withdrawal_summary(p_user uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
 select jsonb_build_object(
 'protected',exists(select 1 from public.admin_users where user_id=p_user and is_active),
 'published',(select count(*) from public.events where owner_id=p_user and status='published'),
 'drafts',(select count(*) from public.events where owner_id=p_user and status in ('draft','paid')),
 'credits',(select coalesce(sum(remaining),0) from public.credit_grants where user_id=p_user and expires_at>now() and refund_lock_id is null),
 'unusedPaid',exists(select 1 from public.credit_grants where user_id=p_user and source='smartstore' and remaining=quantity and remaining>0 and expires_at>now()),
 'ordersPending',exists(select 1 from public.smartstore_orders where p_user in (user_id,candidate_user_id,approved_user_id)
   and ((granted_at is null and payable) or (refunded_at is null and claim_status in ('RETURN_REQUEST','CANCEL_REQUEST','RETURN_COLLECTING','RETURN_COLLECT_DONE','CANCELING')))),
 'reviewPending',exists(select 1 from public.smartstore_review_applications where user_id=p_user and status='pending'))
$$;

create function public.open_account_withdrawal(p_user uuid,p_hash text)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 if not exists(select 1 from auth.users where id=p_user and deleted_at is null and email like 'naver-%@accounts.dear-day.com')
 or exists(select 1 from public.admin_users where user_id=p_user and is_active)
 or public.account_withdrawal_active(p_user) then return false; end if;
 insert into public.account_withdrawal_requests(user_id,state_hash,expires_at) values(p_user,p_hash,now()+interval '10 minutes')
 on conflict(user_id) do update set state_hash=excluded.state_hash,expires_at=excluded.expires_at;
 return true;
end $$;

create function public.confirm_account_withdrawal(p_hash text,p_email text,p_protected uuid[],p_status uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare member uuid;
begin
 -- Admission must precede the request lock and every application row lock.
 -- Unrelated regular operations share the gate and keep their existing locks.
 perform pg_advisory_xact_lock(721381,4);
 select r.user_id into member from public.account_withdrawal_requests r join auth.users u on u.id=r.user_id
 where r.state_hash=p_hash and r.expires_at>clock_timestamp() and lower(u.email)=lower(p_email)
 and u.deleted_at is null for update of r;
 if not found then return null; end if;
 if public.account_withdrawal_active(member) or member=any(p_protected)
 or exists(select 1 from public.admin_users where user_id=member and is_active) then return null; end if;
 -- Native GoTrue does not participate in the app gate. Reserve the native
 -- rows without waiting before consuming the request or writing any state.
 perform 1 from auth.users where id=member and lower(email)=lower(p_email)
   and deleted_at is null for update nowait;
 if not found then return null; end if;
 perform 1 from auth.sessions where user_id=member order by id for update nowait;
 perform 1 from auth.refresh_tokens where user_id=member::text
   or session_id in (select id from auth.sessions where user_id=member) order by id for update nowait;
 if exists(select 1 from public.admin_users where user_id=member and is_active) then return null; end if;
 delete from public.account_withdrawal_requests where user_id=member;
 -- Legacy public routes already reject drafts. Keep the owning event rows for the existing cleanup RPC.
 update public.events set status='draft' where owner_id=member and status in ('paid','published','suspended');
 insert into public.account_withdrawals(user_id,status_key) values(member,p_status);
 update auth.users set banned_until='infinity',
  raw_app_meta_data=coalesce(raw_app_meta_data,'{}'::jsonb)||'{"withdrawal_started":true}'::jsonb where id=member;
 delete from auth.sessions where user_id=member;

 insert into public.account_withdrawal_orders
 select o.product_order_id,p_status,o.granted_at is not null,coalesce(a.status='granted' or a.reviewed_at is not null and a.grant_id is not null,false)
 from public.smartstore_orders o left join public.smartstore_review_applications a using(product_order_id)
 where o.user_id=member or (o.user_id is null and o.granted_at is null and
  (o.approved_user_id=member or (o.approved_user_id is null and o.candidate_user_id=member) or a.user_id=member))
 on conflict do nothing;
 insert into public.account_withdrawal_records
 select p_status,'order',o.product_order_id,coalesce(o.paid_at,now()),now()+interval '5 years',
 jsonb_build_object('order_id',o.order_id,'channel',o.channel_id,'snapshot',o.snapshot,'paid_at',o.paid_at,
 'granted_at',o.granted_at,'grant_id',o.grant_id,'dispatch',o.dispatch_status,'claim',o.claim_status,
 'refunded_at',o.refunded_at,'refund_claim',o.refund_claim_id)
 from public.smartstore_orders o join public.account_withdrawal_orders w using(product_order_id) where w.subject=p_status;
 insert into public.account_withdrawal_records
 select p_status,'credit',g.id::text,g.created_at,now()+interval '5 years',
 jsonb_build_object('source',g.source,'quantity',g.quantity,'remaining',g.remaining,'expires_at',g.expires_at,'refund_locked_at',g.refund_locked_at)
 from public.credit_grants g where g.user_id=member and g.source='smartstore';
 insert into public.account_withdrawal_records
 select p_status,'ledger',l.id::text,l.created_at,now()+interval '5 years',
 jsonb_build_object('grant_id',l.grant_id,'action',l.action,'amount',l.amount)
 from public.credit_ledger l join public.credit_grants g on g.id=l.grant_id
 where l.user_id=member and g.source='smartstore';
 insert into public.account_withdrawal_records
 select p_status,'credit_audit',a.id::text,a.created_at,now()+interval '5 years',
 jsonb_build_object('grant_id',a.grant_id,'action',a.action,'quantity',a.quantity)
 from public.credit_admin_audit a join public.credit_grants g on g.id=a.grant_id
 where a.target_user_id=member and g.source='smartstore';
 insert into public.account_withdrawal_records
 select p_status,'consent','terms',c.created_at,now()+interval '5 years',
 jsonb_build_object('terms_version',c.terms_version,'terms_at',c.terms_agreed_at,'privacy_version',c.privacy_version,'privacy_at',c.privacy_agreed_at)
 from public.user_consents c where c.user_id=member and exists(select 1 from public.account_withdrawal_orders w where w.subject=p_status);
 -- Snapshot exact server-generated paths before cascades. Path prefix alone never qualifies an object.
 insert into public.account_withdrawal_records
 select p_status,'payment_inquiry',i.id::text,i.created_at,now()+interval '3 years',
 jsonb_build_object('title',i.title,'content',i.content,'status',i.status,
 'replies',(select jsonb_agg(jsonb_build_object('at',r.created_at,'content',r.content) order by r.created_at)
  from public.inquiry_replies r where r.inquiry_id=i.id))
 from public.inquiries i where i.user_id=member and i.category='payment';

 insert into public.account_withdrawal_files(user_id,bucket,path)
 select member, f.bucket, f.path from (
  select bucket_id as bucket,name as path from storage.objects
    where bucket_id in ('invitation-photos','invitation-bgm','inquiry-attachments','review-evidence')
    and (owner=member or owner_id=member::text) and split_part(name,'/',1)=member::text
  union select bucket,storage_path from public.invitation_upload_reservations where owner_id=member
  union select bucket,storage_path from public.invitation_storage_cleanup_jobs where owner_id=member
  union select 'invitation-photos',storage_path from public.gallery_storage_cleanup where owner_id=member
  union select r.bucket,r.storage_path from public.invitation_storage_object_references r join public.events e on e.id=r.event_id where e.owner_id=member
  union select o.bucket_id,o.name from storage.objects o
    where o.bucket_id in ('invitation-photos','invitation-bgm') and split_part(o.name,'/',1)=member::text
      and exists(select 1 from public.events e where e.owner_id=member
        and (strpos(e.settings::text,o.name)>0 or strpos(e.cover_image_url,o.name)>0))
  union select 'invitation-photos',m.storage_path from public.event_media m join public.events e on e.id=m.event_id where e.owner_id=member
  union select 'invitation-photos',m.gallery_thumbnail_path from public.event_media m join public.events e on e.id=m.event_id where e.owner_id=member
  union select 'inquiry-attachments',a->>'path' from public.inquiries i cross join lateral jsonb_array_elements(coalesce(i.attachments,'[]')) a
   where i.user_id=member and a->>'path' in (member||'/'||i.id||'/image-01.webp',member||'/'||i.id||'/image-02.webp',member||'/'||i.id||'/image-03.webp')
  union select 'review-evidence',member||'/'||v.id||'.webp' from public.smartstore_review_evidence v
   join public.smartstore_review_applications a on a.id=v.application_id where a.user_id=member
 ) f where split_part(f.path,'/',1)=member::text on conflict do nothing;
 update public.account_withdrawal_files f set retain_until=now()+interval '3 years'
 where f.user_id=member and f.bucket='inquiry-attachments' and exists(
  select 1 from public.inquiries i where i.user_id=member and i.category='payment' and split_part(f.path,'/',2)=i.id::text);

 delete from public.smartstore_recipient_identities where user_id=member;
 delete from public.smartstore_recipient_history where user_id=member;
 delete from public.smartstore_purchase_intents where user_id=member;
 delete from public.smartstore_manual_checks where user_id=member;
 update public.smartstore_orders o set recipient_key=null,recipient_phone_key=null,approved_recipient_key=null
 from public.account_withdrawal_orders w where w.subject=p_status and o.product_order_id=w.product_order_id;
 return member;
end $$;

revoke all on function public.account_withdrawal_summary(uuid),public.open_account_withdrawal(uuid,text),
 public.confirm_account_withdrawal(text,text,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.account_withdrawal_summary(uuid),public.open_account_withdrawal(uuid,text),
 public.confirm_account_withdrawal(text,text,uuid[],uuid) to service_role;
create function public.account_withdrawal_file_action(p_user uuid,p_bucket text,p_path text)
returns text language plpgsql security definer set search_path=''
as $$
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 if not exists(select 1 from public.account_withdrawal_files where user_id=p_user and bucket=p_bucket and path=p_path)
  or exists(select 1 from public.events where owner_id=p_user) then return 'wait'; end if;
 if exists(select 1 from storage.objects where bucket_id=p_bucket and name=p_path
  and coalesce(owner_id,owner::text,p_user::text)<>p_user::text) then return 'shared'; end if;
 if p_bucket in ('invitation-photos','invitation-bgm') then
  -- Exclude a concurrent legacy JSON/media reference until the object fence commits.
  lock table public.events,public.event_media in share mode nowait;
  insert into public.invitation_storage_objects(bucket,storage_path) values(p_bucket,p_path) on conflict do nothing;
  perform 1 from public.invitation_storage_objects where bucket=p_bucket and storage_path=p_path for update;
  if exists(select 1 from public.invitation_upload_reservations where bucket=p_bucket and storage_path=p_path and status='reserved') then return 'wait'; end if;
  if exists(select 1 from public.invitation_storage_object_references where bucket=p_bucket and storage_path=p_path)
   or exists(select 1 from public.event_media where storage_path=p_path or gallery_thumbnail_path=p_path)
   or exists(select 1 from public.events where strpos(settings::text,p_path)>0 or strpos(cover_image_url,p_path)>0)
   or exists(select 1 from public.template_assets where storage_bucket=p_bucket and storage_path=p_path)
   or exists(select 1 from public.bgm_tracks where storage_bucket=p_bucket and storage_path=p_path)
   then return 'shared'; end if;
  update public.invitation_storage_objects set state='deleting' where bucket=p_bucket and storage_path=p_path and state<>'deleted';
 end if;
 return 'remove';
end $$;

create function public.reject_withdrawal_file_reference()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if exists(select 1 from public.account_withdrawal_files f
   join public.invitation_storage_objects o on (o.bucket,o.storage_path)=(f.bucket,f.path)
   where o.state in ('deleting','deleted') and strpos(to_jsonb(new)::text,f.path)>0)
 then raise exception 'WITHDRAWAL_FILE_FENCED'; end if;
 return new;
end $$;
create trigger reject_withdrawal_file_reference before insert or update of settings,cover_image_url on public.events
 for each row execute function public.reject_withdrawal_file_reference();
create trigger reject_withdrawal_file_reference before insert or update of storage_path,gallery_thumbnail_path on public.event_media
 for each row execute function public.reject_withdrawal_file_reference();

create function public.finish_account_withdrawal_file(p_user uuid,p_bucket text,p_path text,p_removed boolean)
returns void language plpgsql security definer set search_path=''
as $$
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 if p_removed and exists(select 1 from storage.objects where bucket_id=p_bucket and name=p_path) then raise exception 'WITHDRAWAL_OBJECT_PRESENT'; end if;
 if p_removed then
  update public.invitation_storage_objects set state='deleted' where bucket=p_bucket and storage_path=p_path and state='deleting';
 end if;
 delete from public.account_withdrawal_files where user_id=p_user and bucket=p_bucket and path=p_path;
end $$;

create function public.prepare_account_withdrawal_auth_delete(p_user uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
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
 delete from public.invitation_deletion_audit where owner_id=p_user;
 delete from public.invitation_storage_cleanup_jobs where owner_id=p_user;
 delete from public.gallery_storage_cleanup where owner_id=p_user;
 delete from public.invitation_upload_reservations where owner_id=p_user;
 update public.inquiry_replies set admin_id=null where admin_id=p_user;
 return true;
end $$;

revoke all on function public.account_withdrawal_file_action(uuid,text,text),
 public.finish_account_withdrawal_file(uuid,text,text,boolean), public.prepare_account_withdrawal_auth_delete(uuid)
 from public,anon,authenticated;
grant execute on function public.account_withdrawal_file_action(uuid,text,text),
 public.finish_account_withdrawal_file(uuid,text,text,boolean), public.prepare_account_withdrawal_auth_delete(uuid)
 to service_role;
create or replace function public.naver_login_access(p_email text)
returns jsonb language sql stable security definer set search_path=''
as $$
 select jsonb_build_object(
  'user_id',u.id,'withdrawing',public.account_withdrawal_active(u.id),
  'signup_enabled',exists(select 1 from public.naver_signup_settings where singleton and enabled))
 from (select (select id from auth.users where lower(email)=lower(p_email) and deleted_at is null) as id) u
$$;
create table public.account_withdrawal_retained_files (
 path text primary key,
 subject uuid not null,
 purge_at timestamptz not null
);
alter table public.account_withdrawal_retained_files enable row level security;
revoke all on public.account_withdrawal_retained_files from public,anon,authenticated,service_role;
grant select,insert,delete on public.account_withdrawal_retained_files to service_role;

-- Expired records no longer needed for customer support are pruned separately
-- from the product-order marker, which contains no reusable identity/recipient key.
grant delete on public.account_withdrawals to service_role;
create function public.delete_withdrawn_invitation(p_event uuid,p_owner uuid,p_expected_updated_at timestamptz)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb;
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 if not public.account_withdrawal_active(p_owner) then return null; end if;
 result := public.delete_invitation_and_queue_storage(p_event,p_owner,p_expected_updated_at);
 if result is not null then
  insert into public.account_withdrawal_files(user_id,bucket,path)
  select owner_id,bucket,storage_path from public.invitation_storage_cleanup_jobs
  where owner_id=p_owner and event_id=p_event and split_part(storage_path,'/',1)=p_owner::text
  on conflict do nothing;
 end if;
 return result;
end $$;
revoke all on function public.delete_withdrawn_invitation(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.delete_withdrawn_invitation(uuid,uuid,timestamptz) to service_role;
grant select on public.account_withdrawal_orders to service_role;
grant select on public.account_withdrawal_retained_files to service_role;
-- Preserve another member's support correspondence when its former responder leaves.
alter table public.inquiry_replies alter column admin_id drop not null;
create function public.record_withdrawn_order_refund(p_order text,p_evidence jsonb,p_checked_at timestamptz)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare o public.smartstore_orders%rowtype; w public.account_withdrawal_orders%rowtype; completed timestamptz;
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 select * into o from public.smartstore_orders where product_order_id=p_order for update;
 select * into w from public.account_withdrawal_orders where product_order_id=p_order;
 if not found or o.auto_review_reason is distinct from 'account_withdrawn' then return jsonb_build_object('status','refund_no_grant'); end if;
 if o.refunded_at is not null then return jsonb_build_object('status','already_refunded'); end if;
 if p_checked_at not between now()-interval '60 seconds' and now()+interval '5 seconds'
    or p_evidence->>'state' not in ('full_cancel','full_return')
    or p_evidence->'initialQuantity' is distinct from o.snapshot->'quantity'
    or p_evidence->'initialAmount' is distinct from o.snapshot->'paidAmount'
    or coalesce(p_evidence->>'claimId','') !~ '^[0-9]{1,24}$'
 then return jsonb_build_object('status','withdrawn_refund_pending'); end if;
 completed := (p_evidence->>'completedAt')::timestamptz;
 if completed is null or o.paid_at is null or completed not between o.paid_at and p_checked_at
 then return jsonb_build_object('status','withdrawn_refund_pending'); end if;
 update public.smartstore_orders set refunded_at=completed,refund_claim_id=p_evidence->>'claimId' where product_order_id=p_order;
 insert into public.account_withdrawal_records(subject,kind,record_id,recorded_at,purge_at,evidence)
 values(w.subject,'refund',p_order,completed,completed+interval '5 years',p_evidence) on conflict do nothing;
 return jsonb_build_object('status','withdrawn_refund_recorded');
end $$;
revoke all on function public.record_withdrawn_order_refund(text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.record_withdrawn_order_refund(text,jsonb,timestamptz) to service_role;

-- Admit an application write before it takes any row, identity, member or
-- object lock. Multiple ordinary transactions can still run concurrently.
create function public.enter_account_mutation_statement()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 perform pg_advisory_xact_lock_shared(721381,4);
 return null;
end $$;
revoke all on function public.enter_account_mutation_statement() from public,anon,authenticated,service_role;

do $$
declare relation regclass;
begin
 foreach relation in array array[
  'public.events','public.event_media','public.event_hosts','public.event_locations',
  'public.event_sections','public.event_contribution_accounts','public.guestbook_entries',
  'public.rsvps','public.invitation_posters','public.invitation_upload_reservations',
  'public.invitation_deletion_jobs','public.invitation_deletion_audit','public.invitation_storage_cleanup_jobs',
  'public.invitation_storage_objects','public.invitation_storage_object_references','public.gallery_storage_cleanup',
  'public.credit_grants','public.credit_ledger','public.credit_admin_audit',
  'public.smartstore_orders','public.smartstore_purchase_intents','public.smartstore_manual_checks',
  'public.smartstore_recipient_identities','public.smartstore_recipient_history',
  'public.smartstore_review_applications','public.smartstore_review_evidence',
  'public.inquiries','public.inquiry_replies','public.user_consents','public.admin_users',
  'storage.objects'
 ]::regclass[] loop
  execute format('create trigger enter_account_mutation before insert or update or delete on %s for each statement execute function public.enter_account_mutation_statement()',relation);
 end loop;
end $$;

-- These deployed RPCs can take locks before their first write. Preserve the
-- production definition, identity, argument names, owner, ACL and settings.
-- Reject an unexpected body instead of silently installing a partial gate.
do $$
declare entry record; definition text; adjusted text;
begin
 for entry in
  select p.oid,p.oid::regprocedure as signature
  from pg_proc p join pg_language l on l.oid=p.prolang
  where p.pronamespace='public'::regnamespace and l.lanname='plpgsql'
   and p.proname in (
    'credit_publish_invitation','credit_issue_admin','credit_revoke_admin',
    'smartstore_approve_order','smartstore_grant_order_internal','smartstore_grant_recipient_order',
    'smartstore_manage_refund','smartstore_begin_dispatch','smartstore_finish_dispatch',
    'smartstore_begin_priority','smartstore_open_purchase','smartstore_begin_discovery',
    'smartstore_observe_order','smartstore_observe_recipient_order','smartstore_reconcile_recipient',
    'smartstore_record_recipient','smartstore_reserve_review_refresh','smartstore_review_decide',
    'smartstore_review_remove_evidence','smartstore_review_submit',
    'backfill_invitation_storage_references','claim_invitation_deletion_job',
    'claim_scoped_invitation_storage_cleanup','delete_invitation_and_queue_storage',
    'delete_invitation_with_cleanup','enqueue_invitation_cleanup_object',
    'expire_invitation_deletion_leases','expire_scoped_invitation_deletion_lease',
    'finalize_invitation_deletion','finalize_scoped_invitation_deletion','finish_invitation_upload',
    'mutate_invitation_gallery','link_gallery_thumbnail','reconcile_invitation_deletion_schedule',
    'recover_deleted_invitation_photos','reserve_invitation_upload','save_invitation_poster',
    'settle_scoped_invitation_storage_cleanup','record_invitation_storage_references',
    'retry_invitation_deletion_job','queue_deleted_invitation_photos'
   )
  order by p.oid
 loop
  definition := pg_get_functiondef(entry.oid);
  adjusted := regexp_replace(definition, '(?in)^([[:blank:]]*begin)\M', '\1'||chr(10)||'  PERFORM pg_advisory_xact_lock_shared(721381,4);');
  if adjusted=definition then raise exception 'Cannot gate withdrawal mutation %',entry.signature; end if;
  execute adjusted;
 end loop;
end $$;
