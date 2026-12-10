-- Recipient-designated payment for the isolated pilot; deploy only after policy review.
alter table public.smartstore_recipient_identities
 add column phone_key text check (phone_key ~ '^[a-f0-9]{64}$'),
 add column profile_set_at timestamptz;
create index smartstore_phone_key_idx on public.smartstore_recipient_identities(phone_key);

create table public.smartstore_recipient_history (
 user_id uuid not null references auth.users(id) on delete cascade,
 recipient_key text not null,
 phone_key text not null,
 retired_at timestamptz not null,
 primary key(user_id,recipient_key,phone_key)
);
create index smartstore_recipient_history_phone_idx on public.smartstore_recipient_history(phone_key,retired_at);
create index smartstore_recipient_history_retired_idx on public.smartstore_recipient_history(retired_at);
alter table public.smartstore_recipient_history enable row level security;
revoke all on public.smartstore_recipient_history from public,anon,authenticated;
revoke insert,update,delete on public.smartstore_recipient_identities from service_role;

alter table public.smartstore_orders
 add column recipient_phone_key text check (recipient_phone_key ~ '^[a-f0-9]{64}$'),
 add column recipient_changed boolean not null default false,
 add column auto_review_reason text,
 add column grant_method text check (grant_method in ('admin','recipient'));

-- Both identity refresh and automatic attribution use the same lock. Manual
-- approval remains a distinct path for an operator resolving an exception.
create function public.smartstore_record_recipient(p_user uuid,p_key text,p_phone_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare previous public.smartstore_recipient_identities%rowtype; n timestamptz := clock_timestamp();
begin
 if (p_key is null) <> (p_phone_key is null) then raise exception 'BAD_RECIPIENT_KEYS'; end if;
 perform pg_advisory_xact_lock(721381,3);
 select * into previous from public.smartstore_recipient_identities where user_id=p_user;
 if previous.phone_key is not null and (previous.recipient_key,previous.phone_key) is distinct from (p_key,p_phone_key) then
  insert into public.smartstore_recipient_history values(p_user,previous.recipient_key,previous.phone_key,n)
  on conflict(user_id,recipient_key,phone_key) do update set retired_at=excluded.retired_at;
 end if;
 if p_key is null then
  delete from public.smartstore_recipient_identities where user_id=p_user;
 else
  insert into public.smartstore_recipient_identities(user_id,recipient_key,phone_key,profile_set_at,observed_at)
  values(p_user,p_key,p_phone_key,n,n)
  on conflict(user_id) do update set recipient_key=excluded.recipient_key,phone_key=excluded.phone_key,
   observed_at=excluded.observed_at,
   profile_set_at=case when (smartstore_recipient_identities.recipient_key,smartstore_recipient_identities.phone_key)
    is distinct from (excluded.recipient_key,excluded.phone_key) then n
    else coalesce(smartstore_recipient_identities.profile_set_at,n) end;
 end if;
 delete from public.smartstore_recipient_history
 where (user_id,recipient_key,phone_key) in (
  select user_id,recipient_key,phone_key from public.smartstore_recipient_history
  where retired_at<n-interval '90 days' order by retired_at limit 100
 );
end $$;

create or replace function public.smartstore_reconcile_recipient(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare identity public.smartstore_recipient_identities%rowtype; count_matches bigint;
begin
 select * into identity from public.smartstore_recipient_identities where user_id=p_user;
 if not found then return; end if;
 select count(*) into count_matches from public.smartstore_recipient_identities where recipient_key=identity.recipient_key;
 update public.smartstore_orders set
  match_status=case when count_matches=1 then 'candidate' else 'ambiguous' end,
  candidate_user_id=case when count_matches=1 then p_user else null end,
  auto_review_reason=case when auto_review_reason='stale_or_changed_profile' and count_matches=1
    and identity.observed_at>=clock_timestamp()-interval '30 days' and identity.profile_set_at<=paid_at
    then null else auto_review_reason end,
  updated_at=clock_timestamp()
 where recipient_key=identity.recipient_key and granted_at is null and (
  candidate_user_id is distinct from case when count_matches=1 then p_user else null end or
  match_status is distinct from case when count_matches=1 then 'candidate' else 'ambiguous' end or
  (auto_review_reason='stale_or_changed_profile' and count_matches=1 and
   identity.observed_at>=clock_timestamp()-interval '30 days' and identity.profile_set_at<=paid_at)
 );
end $$;

create function public.smartstore_track_recipient_change()
returns trigger language plpgsql set search_path = '' as $$
begin
 if old.paid_at is not null and old.checked_at<new.checked_at
  and old.recipient_key is distinct from new.recipient_key then
  new.recipient_changed := true;
 end if;
 return new;
end $$;
create trigger smartstore_track_recipient_change before update on public.smartstore_orders
 for each row execute function public.smartstore_track_recipient_change();

create function public.smartstore_observe_recipient_order(p_order jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 perform public.smartstore_observe_order(p_order);
 update public.smartstore_orders set recipient_phone_key=p_order->>'recipientPhoneKey'
 where product_order_id=p_order->>'id' and checked_at=(p_order->>'checkedAt')::timestamptz
  and recipient_key is not distinct from p_order->>'recipientKey'
  and order_id=p_order->>'orderId' and channel_id=p_order->>'channel';
end $$;

create function public.smartstore_grant_order_internal(p_order text,p_user uuid,p_checked_at timestamptz,p_auto boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.smartstore_orders%rowtype; g uuid; units integer; expiry timestamptz; actor uuid;
begin
 select * into o from public.smartstore_orders where product_order_id=p_order for update;
 if not found then raise exception 'ORDER_NOT_FOUND'; end if;
 if o.granted_at is not null then
  if o.user_id is distinct from p_user then raise exception 'ORDER_ALREADY_ASSIGNED'; end if;
  return jsonb_build_object('status','already_granted','grantId',o.grant_id);
 end if;
 if not o.payable or o.claim_seen or o.order_status not in ('PAYED','DELIVERING','DELIVERED','PURCHASE_DECIDED')
   or o.checked_at is distinct from p_checked_at
   or o.checked_at < clock_timestamp()-interval '60 seconds'
   or o.checked_at > clock_timestamp()+interval '5 seconds'
   or not exists(select 1 from public.smartstore_products where channel_id=o.channel_id and active
     and origin_id=o.snapshot->>'originId' and seller_code=o.snapshot->>'sellerCode') then raise exception 'ORDER_NOT_PAYABLE'; end if;
 if o.match_status<>'candidate' or o.candidate_user_id is distinct from p_user or o.recipient_key is null or
    not exists(select 1 from public.smartstore_recipient_identities where user_id=p_user and recipient_key=o.recipient_key) or
    (select count(*) from public.smartstore_recipient_identities where recipient_key=o.recipient_key)<>1
    then raise exception 'RECIPIENT_NOT_VERIFIED'; end if;
 -- The manual exception path still requires independent confirmation.
 if not p_auto then
  if o.verified_by is null or o.approved_user_id is distinct from p_user or
     o.approved_recipient_key is distinct from o.recipient_key then raise exception 'OWNERSHIP_REVIEW_REQUIRED'; end if;
  actor := o.verified_by;
 end if;
 units := (o.snapshot->>'grantQuantity')::integer;
 expiry := ((o.paid_at at time zone 'Asia/Seoul') + interval '5 years') at time zone 'Asia/Seoul';
 if units not between 1 and 10000 or expiry is null or expiry<=clock_timestamp() then raise exception 'INVALID_GRANT'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,8675309));
 insert into public.credit_grants(user_id,source,quantity,remaining,expires_at,reason,issued_by)
 values(p_user,'smartstore',units,units,expiry,'스마트스토어 구매',actor) returning id into g;
 insert into public.credit_ledger(user_id,grant_id,action,amount,actor_id,reason,idempotency_key)
 values(p_user,g,'grant',units,actor,'스마트스토어 구매','smartstore-purchase:'||p_order);
 insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
 values(actor,p_user,'grant',g,units,case when p_auto then '스마트스토어 지정 수신자 자동 지급' else '스마트스토어 주문 소유 확인 후 지급' end);
 update public.smartstore_orders set user_id=p_user,grant_id=g,granted_at=clock_timestamp(),updated_at=clock_timestamp(),
 grant_method=case when p_auto then 'recipient' else 'admin' end,auto_review_reason=null
 where product_order_id=p_order;
 return jsonb_build_object('status','granted','grantId',g);
end $$;

create or replace function public.smartstore_grant_order(p_order text,p_user uuid,p_checked_at timestamptz)
returns jsonb language sql security definer set search_path = '' as $$
 select public.smartstore_grant_order_internal(p_order,p_user,p_checked_at,false)
$$;

create function public.smartstore_grant_recipient_order(p_order text,p_user uuid,p_checked_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.smartstore_orders%rowtype; i public.smartstore_recipient_identities%rowtype;
 reason text; n timestamptz := clock_timestamp();
begin
 select * into o from public.smartstore_orders where product_order_id=p_order for update;
 if not found then raise exception 'ORDER_NOT_FOUND'; end if;
 if o.granted_at is not null then
  return public.smartstore_grant_order_internal(p_order,p_user,p_checked_at,true);
 end if;
 if o.checked_at is distinct from p_checked_at then raise exception 'ORDER_NOT_PAYABLE'; end if;
 perform pg_advisory_xact_lock(721381,3);
 select * into i from public.smartstore_recipient_identities where user_id=p_user;
 if o.recipient_changed or (o.approved_user_id is not null and o.approved_user_id<>p_user) then
  reason := 'recipient_changed';
 elsif o.candidate_user_id is distinct from p_user or o.recipient_key is null or
       o.recipient_key is distinct from i.recipient_key or o.recipient_phone_key is null or
       o.recipient_phone_key is distinct from i.phone_key then
  reason := 'identity_mismatch';
 elsif i.profile_set_at is null or i.observed_at<n-interval '30 days' or o.paid_at is null or
       (i.profile_set_at>o.paid_at and (i.profile_set_at>o.paid_at+interval '7 days' or
        exists(select 1 from public.smartstore_recipient_history where user_id=p_user and retired_at>=n-interval '90 days'))) then
  reason := 'stale_or_changed_profile';
 elsif exists(select 1 from public.smartstore_recipient_identities where user_id<>p_user and
        (recipient_key=i.recipient_key or phone_key=i.phone_key)) or
       exists(select 1 from public.smartstore_recipient_history where user_id<>p_user and
        phone_key=i.phone_key and retired_at>=n-interval '90 days') then
  reason := 'shared_or_reassigned_phone';
 else
  perform id from auth.users where id=p_user and deleted_at is null
   and (banned_until is null or banned_until<=n) for share;
  if not found then reason := 'inactive_member'; end if;
 end if;
 if reason is not null then
  update public.smartstore_orders set auto_review_reason=reason where product_order_id=p_order;
  return jsonb_build_object('status','held','reason',reason);
 end if;
 return public.smartstore_grant_order_internal(p_order,p_user,p_checked_at,true);
end $$;

revoke all on function public.smartstore_grant_order_internal(text,uuid,timestamptz,boolean),
 public.smartstore_track_recipient_change() from public,anon,authenticated,service_role;
revoke all on function public.smartstore_record_recipient(uuid,text,text),public.smartstore_observe_recipient_order(jsonb),
 public.smartstore_grant_recipient_order(text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.smartstore_record_recipient(uuid,text,text),public.smartstore_observe_recipient_order(jsonb),
 public.smartstore_grant_recipient_order(text,uuid,timestamptz) to service_role;

