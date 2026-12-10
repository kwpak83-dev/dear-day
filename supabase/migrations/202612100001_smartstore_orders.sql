-- Apply only to a disposable database until explicitly approved.
create table public.smartstore_products (
 channel_id text primary key check (channel_id ~ '^[0-9]{1,24}$'),
 origin_id text not null check (origin_id ~ '^[0-9]{1,24}$'),
 seller_code text not null check (length(seller_code) between 1 and 100),
 name text not null check (length(name) between 1 and 200),
 event_kind public.event_kind not null,
 purchase_url text not null,
 credits_per_unit integer not null check (credits_per_unit between 1 and 1000),
 sale_price integer not null check (sale_price >= 0),
 active boolean not null default false,
 updated_at timestamptz not null default now()
);

-- Provider data is recorded by the server OAuth callback; no editable profile fields.
create table public.smartstore_recipient_identities (
 user_id uuid primary key references auth.users(id) on delete cascade,
 recipient_key text not null check (recipient_key ~ '^[a-f0-9]{64}$'),
 observed_at timestamptz not null default now()
);
create index smartstore_recipient_key_idx on public.smartstore_recipient_identities(recipient_key);

create table public.smartstore_orders (
 product_order_id text primary key check (product_order_id ~ '^[0-9]{1,24}$'),
 order_id text not null check (order_id ~ '^[0-9]{1,24}$'),
 channel_id text not null references public.smartstore_products(channel_id),
 snapshot jsonb not null,
 order_status text not null,
 claim_seen boolean not null,
 claim_type text,
 claim_status text,
 payable boolean not null,
 paid_at timestamptz,
 confirmed_at timestamptz,
 checked_at timestamptz not null,
 recipient_key text,
 match_status text not null default 'unmatched',
 candidate_user_id uuid references auth.users(id) on delete set null,
 user_id uuid references auth.users(id) on delete set null,
 approved_user_id uuid references auth.users(id) on delete set null,
 approved_recipient_key text,
 verified_by uuid references auth.users(id) on delete set null,
 verified_at timestamptz,
 grant_id uuid unique references public.credit_grants(id) on delete set null,
 granted_at timestamptz,
 updated_at timestamptz not null default now()
);
create index smartstore_orders_user_idx on public.smartstore_orders(user_id, paid_at desc);
create index smartstore_orders_candidate_idx on public.smartstore_orders(candidate_user_id, paid_at desc);
create index smartstore_orders_recipient_idx on public.smartstore_orders(recipient_key) where granted_at is null;
create index smartstore_orders_updated_idx on public.smartstore_orders(updated_at desc);

create table public.smartstore_sync_state (
 singleton boolean primary key default true check (singleton),
 cursor_at timestamptz,
 lease_id uuid,
 lease_until timestamptz,
 last_started_at timestamptz,
 last_success_at timestamptz
);
insert into public.smartstore_sync_state(singleton) values (true);

alter table public.smartstore_products enable row level security;
alter table public.smartstore_recipient_identities enable row level security;
alter table public.smartstore_orders enable row level security;
alter table public.smartstore_sync_state enable row level security;
revoke all on public.smartstore_products,public.smartstore_recipient_identities,public.smartstore_orders,public.smartstore_sync_state from public,anon,authenticated;
grant select,insert,update,delete on public.smartstore_recipient_identities to service_role;
grant select,insert,update on public.smartstore_products,public.smartstore_orders,public.smartstore_sync_state to service_role;

create function public.smartstore_begin_sync(p_lease uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.smartstore_sync_state%rowtype;
begin
 update public.smartstore_sync_state set lease_id=p_lease,lease_until=clock_timestamp()+interval '3 minutes',last_started_at=clock_timestamp()
 where singleton and (lease_until is null or lease_until<clock_timestamp())
   and (last_started_at is null or last_started_at<clock_timestamp()-interval '10 minutes')
 returning * into s;
 if not found then return null; end if;
 return jsonb_build_object('cursor',s.cursor_at,'startedAt',s.last_started_at);
end $$;

create function public.smartstore_finish_sync(p_lease uuid,p_cursor timestamptz)
returns void language sql security definer set search_path = '' as $$
 update public.smartstore_sync_state set lease_id=null,lease_until=null,
 cursor_at=case when p_cursor is null then cursor_at else p_cursor end,
 last_success_at=case when p_cursor is null then last_success_at else clock_timestamp() end
 where singleton and lease_id=p_lease and lease_until>clock_timestamp();
$$;

create function public.smartstore_observe_order(p_order jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 insert into public.smartstore_orders(product_order_id,order_id,channel_id,snapshot,order_status,claim_seen,claim_type,claim_status,payable,
   paid_at,confirmed_at,checked_at,recipient_key,match_status,candidate_user_id)
 values(p_order->>'id',p_order->>'orderId',p_order->>'channel',p_order->'snapshot',p_order->>'status',
   (p_order->>'claimSeen')::boolean,p_order->>'claimType',p_order->>'claimStatus',(p_order->>'payable')::boolean,(p_order->>'paidAt')::timestamptz,
   (p_order->>'confirmedAt')::timestamptz,(p_order->>'checkedAt')::timestamptz,p_order->>'recipientKey',
   p_order->>'matchStatus',(p_order->>'candidateUserId')::uuid)
 on conflict(product_order_id) do update set
   order_status=excluded.order_status, claim_seen=smartstore_orders.claim_seen or excluded.claim_seen,
   claim_type=coalesce(excluded.claim_type,smartstore_orders.claim_type),
   claim_status=coalesce(excluded.claim_status,smartstore_orders.claim_status),
   payable=excluded.payable and (smartstore_orders.paid_at is null or
     (smartstore_orders.snapshot->'quantity' = excluded.snapshot->'quantity' and
      smartstore_orders.snapshot->'paidAmount' = excluded.snapshot->'paidAmount')),
   snapshot=case when smartstore_orders.paid_at is null and excluded.paid_at is not null
     then excluded.snapshot else smartstore_orders.snapshot end,
   paid_at=coalesce(smartstore_orders.paid_at,excluded.paid_at),confirmed_at=coalesce(excluded.confirmed_at,smartstore_orders.confirmed_at),
   checked_at=excluded.checked_at,recipient_key=excluded.recipient_key,match_status=excluded.match_status,
   candidate_user_id=excluded.candidate_user_id,updated_at=clock_timestamp()
 where smartstore_orders.checked_at<excluded.checked_at
   and smartstore_orders.channel_id=excluded.channel_id and smartstore_orders.order_id=excluded.order_id;
end $$;

create function public.smartstore_reconcile_recipient(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare k text; count_matches bigint;
begin
 select recipient_key into k from public.smartstore_recipient_identities where user_id=p_user;
 if k is null then return; end if;
 select count(*) into count_matches from public.smartstore_recipient_identities where recipient_key=k;
 update public.smartstore_orders set
 match_status=case when count_matches=1 then 'candidate' else 'ambiguous' end,
 candidate_user_id=case when count_matches=1 then p_user else null end,
 updated_at=clock_timestamp()
 where recipient_key=k and granted_at is null and
 (candidate_user_id is distinct from case when count_matches=1 then p_user else null end or
  match_status is distinct from case when count_matches=1 then 'candidate' else 'ambiguous' end);
end $$;

create function public.smartstore_approve_order(p_order text,p_user uuid,p_actor uuid,p_checked_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
 update public.smartstore_orders set approved_user_id=p_user,approved_recipient_key=recipient_key,
 verified_by=p_actor,verified_at=clock_timestamp(),updated_at=clock_timestamp()
 where product_order_id=p_order and granted_at is null and not claim_seen
 and candidate_user_id=p_user and match_status='candidate' and recipient_key is not null
 and checked_at=p_checked_at and checked_at>clock_timestamp()-interval '60 seconds'
 and p_actor is not null and p_actor<>p_user
 and (approved_user_id is null or approved_user_id=p_user);
 if not found then raise exception 'OWNERSHIP_APPROVAL_REJECTED'; end if;
end $$;

create function public.smartstore_grant_order(p_order text,p_user uuid,p_checked_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.smartstore_orders%rowtype; g uuid; units integer; expiry timestamptz;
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
 -- Only an independent, recorded ownership check can authorize payment.
 if o.verified_by is null or o.approved_user_id is distinct from p_user or
    o.approved_recipient_key is distinct from o.recipient_key then raise exception 'OWNERSHIP_REVIEW_REQUIRED'; end if;
 units := (o.snapshot->>'grantQuantity')::integer;
 expiry := ((o.paid_at at time zone 'Asia/Seoul') + interval '5 years') at time zone 'Asia/Seoul';
 if units not between 1 and 10000 or expiry is null or expiry<=clock_timestamp() then raise exception 'INVALID_GRANT'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,8675309));
 insert into public.credit_grants(user_id,source,quantity,remaining,expires_at,reason,issued_by)
 values(p_user,'smartstore',units,units,expiry,'스마트스토어 구매',o.verified_by) returning id into g;
 insert into public.credit_ledger(user_id,grant_id,action,amount,actor_id,reason,idempotency_key)
 values(p_user,g,'grant',units,o.verified_by,'스마트스토어 구매','smartstore-purchase:'||p_order);
 insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
 values(o.verified_by,p_user,'grant',g,units,'스마트스토어 주문 소유 확인 후 지급');
 update public.smartstore_orders set user_id=p_user,grant_id=g,granted_at=clock_timestamp(),updated_at=clock_timestamp()
 where product_order_id=p_order;
 return jsonb_build_object('status','granted','grantId',g);
end $$;

revoke all on function public.smartstore_begin_sync(uuid),public.smartstore_finish_sync(uuid,timestamptz),
 public.smartstore_observe_order(jsonb),public.smartstore_reconcile_recipient(uuid),
 public.smartstore_approve_order(text,uuid,uuid,timestamptz),public.smartstore_grant_order(text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.smartstore_begin_sync(uuid),public.smartstore_finish_sync(uuid,timestamptz),
 public.smartstore_observe_order(jsonb),public.smartstore_reconcile_recipient(uuid),
 public.smartstore_approve_order(text,uuid,uuid,timestamptz),public.smartstore_grant_order(text,uuid,timestamptz) to service_role;

