create table public.smartstore_review_settings (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false,
 starts_on date,
 ends_on date,
 reward_quantity integer not null default 1 check (reward_quantity between 1 and 10000),
 member_limit integer check (member_limit > 0),
 validity_days integer check (validity_days > 0),
 home_banner boolean not null default true,
 banner_text text not null default '스마트스토어 리뷰 이벤트' check (length(trim(banner_text)) between 1 and 120),
 check (ends_on >= starts_on),
 check (not enabled or (starts_on is not null and ends_on is not null and member_limit is not null
   and validity_days is not null))
);
insert into public.smartstore_review_settings default values;

create table public.smartstore_review_applications (
 id uuid primary key default gen_random_uuid(),
 product_order_id text not null unique references public.smartstore_orders(product_order_id),
 user_id uuid not null references auth.users(id) on delete cascade,
 evidence_key uuid not null,
 submitted_at timestamptz not null default clock_timestamp(),
 status text not null default 'pending' check (status in ('pending','granted','rejected')),
 reward_quantity integer not null check (reward_quantity between 1 and 10000),
 validity_days integer not null check (validity_days > 0),
 reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,
 rejection_reason text,
 grant_id uuid unique references public.credit_grants(id) on delete set null,
 revoked_at timestamptz,
 reward_review_required boolean not null default false
);
create table public.smartstore_review_evidence (
 id uuid primary key,
 application_id uuid not null references public.smartstore_review_applications(id) on delete cascade,
 created_at timestamptz not null default clock_timestamp(),
 deleted_at timestamptz,
 storage_deleted_at timestamptz,
 deleted_by uuid references auth.users(id) on delete set null
);
create index smartstore_review_evidence_application_idx on public.smartstore_review_evidence(application_id);
create index smartstore_review_member_idx on public.smartstore_review_applications(user_id,submitted_at desc);
create index smartstore_review_queue_idx on public.smartstore_review_applications(status,submitted_at desc);

alter table public.smartstore_review_evidence enable row level security;
alter table public.smartstore_review_settings enable row level security;
alter table public.smartstore_review_applications enable row level security;
revoke all on public.smartstore_review_settings,public.smartstore_review_applications,public.smartstore_review_evidence from public,anon,authenticated;
grant select,update on public.smartstore_review_settings to service_role;
grant select on public.smartstore_review_applications,public.smartstore_review_evidence to service_role;

grant update(storage_deleted_at) on public.smartstore_review_evidence to service_role;

-- Same server-only private bucket model as inquiry-attachments. Browser roles
-- receive no object policies for this bucket; the API authorizes signed URLs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('review-evidence','review-evidence',false,524288,array['image/webp']);

create function public.smartstore_review_is_open(s public.smartstore_review_settings)
returns boolean language sql stable set search_path = '' as $$
 select s.enabled and (now() at time zone 'Asia/Seoul')::date between s.starts_on and s.ends_on
$$;

create function public.smartstore_review_order_eligible(o public.smartstore_orders)
returns boolean language sql stable set search_path = '' as $$
 select o.user_id is not null and o.grant_id is not null and o.paid_at is not null and o.confirmed_at is not null
  and o.order_status='PURCHASE_DECIDED' and o.payable and not o.claim_seen and o.refunded_at is null
  and exists (select 1 from public.credit_grants g where g.id=o.grant_id and g.user_id=o.user_id
    and g.source='smartstore' and g.refund_lock_id is null)
  and exists (select 1 from public.credit_ledger l where l.grant_id=o.grant_id and l.user_id=o.user_id and l.action='spend')
$$;

create function public.smartstore_review_options(p_user uuid)
returns table(product_order_id text, snapshot jsonb, paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
 select o.product_order_id,o.snapshot,o.paid_at
 from public.smartstore_orders o
 cross join public.smartstore_review_settings s
 left join public.smartstore_review_applications a on a.product_order_id=o.product_order_id
 where o.user_id=p_user and public.smartstore_review_is_open(s) and public.smartstore_review_order_eligible(o)
   and ((a.id is null and (select count(*) from public.smartstore_review_applications where user_id=p_user)<s.member_limit)
     or (a.user_id=p_user and a.status='rejected'))
 order by o.paid_at desc limit 100
$$;

create function public.smartstore_review_submit(p_user uuid,p_order text,p_evidence uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 s public.smartstore_review_settings%rowtype;
 o public.smartstore_orders%rowtype;
 a public.smartstore_review_applications%rowtype;
 v_id uuid;
begin
 if p_user is null or p_evidence is null then return jsonb_build_object('status','ineligible'); end if;
 select * into s from public.smartstore_review_settings where singleton for share;
 if not coalesce(public.smartstore_review_is_open(s),false) then return jsonb_build_object('status','closed'); end if;

 select * into o from public.smartstore_orders where product_order_id=p_order and user_id=p_user for update;
 if not found then return jsonb_build_object('status','ineligible'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,8675309));
 if not public.smartstore_review_order_eligible(o) then return jsonb_build_object('status','ineligible'); end if;

 select * into a from public.smartstore_review_applications where product_order_id=p_order for update;
 if found then
   if a.user_id<>p_user or a.status<>'rejected' then return jsonb_build_object('status','duplicate'); end if;
   update public.smartstore_review_applications set evidence_key=p_evidence,submitted_at=clock_timestamp(),status='pending',
     reward_quantity=s.reward_quantity,validity_days=s.validity_days,reviewed_by=null,reviewed_at=null,rejection_reason=null
   where id=a.id;
   insert into public.smartstore_review_evidence(id,application_id) values(p_evidence,a.id);
   return jsonb_build_object('status','submitted','id',a.id);
 end if;
 if (select count(*) from public.smartstore_review_applications where user_id=p_user)>=s.member_limit then
   return jsonb_build_object('status','limit');
 end if;
 insert into public.smartstore_review_applications(product_order_id,user_id,evidence_key,reward_quantity,validity_days)
 values(p_order,p_user,p_evidence,s.reward_quantity,s.validity_days) returning id into v_id;
 insert into public.smartstore_review_evidence(id,application_id) values(p_evidence,v_id);
 return jsonb_build_object('status','submitted','id',v_id);
end $$;

create function public.smartstore_review_decide(
 p_id uuid,p_revision uuid,p_actor uuid,p_action text,p_reason text default null,p_checked_at timestamptz default null
) returns text language plpgsql security definer set search_path = '' as $$
declare
 o public.smartstore_orders%rowtype;
 a public.smartstore_review_applications%rowtype;
 g public.credit_grants%rowtype;
 v_grant uuid;
 v_expiry timestamptz;
begin
 if p_actor is null or p_action is null or p_action not in ('grant','reject','revoke') then return 'invalid'; end if;
 select * into a from public.smartstore_review_applications where id=p_id;
 if not found then return 'missing'; end if;
 select * into o from public.smartstore_orders where product_order_id=a.product_order_id for update;
 perform pg_advisory_xact_lock(hashtextextended(a.user_id::text,8675309));
 select * into a from public.smartstore_review_applications where id=p_id for update;
 if not found or a.evidence_key is distinct from p_revision then return 'stale'; end if;
 if a.user_id=p_actor then return 'self_review'; end if;

 if p_action='revoke' then
   if a.revoked_at is not null then return 'already_revoked'; end if;
   if a.status<>'granted' or a.grant_id is null or p_checked_at is null or
      p_checked_at<clock_timestamp()-interval '60 seconds' or p_checked_at>clock_timestamp() or
      p_checked_at<o.checked_at then return 'ineligible'; end if;
   select * into g from public.credit_grants where id=a.grant_id for update;
   if not found or g.user_id<>a.user_id or g.source<>'promotion' then return 'ineligible'; end if;
   if g.remaining<>g.quantity or g.refund_lock_id is not null or
      exists(select 1 from public.credit_ledger where grant_id=g.id and action='spend') then
     update public.smartstore_review_applications set reward_review_required=true where id=a.id;
     return 'used_reward';
   end if;
   update public.credit_grants set remaining=0 where id=g.id;
   insert into public.credit_ledger(user_id,grant_id,action,amount,actor_id,reason,idempotency_key)
   values(a.user_id,g.id,'revoke',-g.quantity,p_actor,'리뷰 이벤트 환불 회수','smartstore-review-refund:'||a.product_order_id);
   insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
   values(p_actor,a.user_id,'revoke',g.id,g.quantity,'리뷰 이벤트 환불 회수');
   update public.smartstore_review_applications set revoked_at=clock_timestamp(),reward_review_required=false where id=a.id;
   return 'revoked';
 end if;

 if a.status<>'pending' then return 'already_processed'; end if;
 if p_action='reject' then
   if length(trim(coalesce(p_reason,''))) not between 1 and 500 then return 'invalid'; end if;
   update public.smartstore_review_applications set status='rejected',rejection_reason=trim(p_reason),
     reviewed_by=p_actor,reviewed_at=clock_timestamp() where id=a.id;
   insert into public.credit_admin_audit(actor_id,target_user_id,action,quantity,reason)
   values(p_actor,a.user_id,'review_rejected',0,'리뷰 신청 '||a.id||': '||trim(p_reason));
   return 'rejected';
 end if;
 if p_checked_at is null or p_checked_at<clock_timestamp()-interval '60 seconds' or
    p_checked_at>clock_timestamp() or p_checked_at is distinct from o.checked_at or
    o.user_id is distinct from a.user_id or not public.smartstore_review_order_eligible(o) then return 'ineligible'; end if;

 if not exists(select 1 from public.smartstore_review_evidence where id=a.evidence_key and application_id=a.id and deleted_at is null) then
   return 'missing_evidence';
 end if;
 v_expiry:=((clock_timestamp() at time zone 'Asia/Seoul') + make_interval(days=>a.validity_days)) at time zone 'Asia/Seoul';
 insert into public.credit_grants(user_id,source,quantity,remaining,expires_at,reason,issued_by)
 values(a.user_id,'promotion',a.reward_quantity,a.reward_quantity,v_expiry,'리뷰 이벤트',p_actor) returning id into v_grant;
 insert into public.credit_ledger(user_id,grant_id,action,amount,actor_id,reason,idempotency_key)
 values(a.user_id,v_grant,'grant',a.reward_quantity,p_actor,'리뷰 이벤트','smartstore-review:'||a.product_order_id);
 insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
 values(p_actor,a.user_id,'grant',v_grant,a.reward_quantity,'리뷰 이벤트');
 update public.smartstore_review_applications set status='granted',grant_id=v_grant,
   reviewed_by=p_actor,reviewed_at=clock_timestamp() where id=a.id;
 return 'granted';
end $$;

revoke all on function public.smartstore_review_is_open(public.smartstore_review_settings),
 public.smartstore_review_order_eligible(public.smartstore_orders),public.smartstore_review_options(uuid),
 public.smartstore_review_submit(uuid,text,uuid),public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz)
 from public,anon,authenticated;
grant execute on function public.smartstore_review_options(uuid),public.smartstore_review_submit(uuid,text,uuid),
 public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz) to service_role;


create function public.smartstore_review_remove_evidence(p_id uuid,p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_application uuid; v_user uuid;
begin
 if p_actor is null then raise exception 'INVALID_REVIEW_ACTOR'; end if;
 select application_id into v_application from public.smartstore_review_evidence where id=p_id;
 if not found then return null; end if;
 select user_id into v_user from public.smartstore_review_applications where id=v_application for update;
 update public.smartstore_review_evidence set deleted_at=coalesce(deleted_at,clock_timestamp()),
   deleted_by=coalesce(deleted_by,p_actor) where id=p_id;
 return v_user;
end $$;
revoke all on function public.smartstore_review_remove_evidence(uuid,uuid) from public,anon,authenticated;
grant execute on function public.smartstore_review_remove_evidence(uuid,uuid) to service_role;