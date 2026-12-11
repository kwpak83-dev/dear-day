alter table public.smartstore_orders
 add column dispatch_status text not null default 'pending'
   check (dispatch_status in ('pending','sent','failed','blocked','uncertain')),
 add column dispatch_error text,
 add column dispatch_checked_at timestamptz,
 add column dispatch_lease_id uuid,
 add column dispatch_lease_until timestamptz;

create function public.smartstore_begin_dispatch(p_order text,p_lease uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.smartstore_orders%rowtype;
begin
 if p_lease is null then raise exception 'INVALID_DISPATCH_LEASE'; end if;
 select * into o from public.smartstore_orders where product_order_id=p_order for update;
 if not found or o.granted_at is null or o.grant_id is null or o.user_id is null or
    o.grant_method is distinct from 'recipient' or o.snapshot->>'deliveryMethod' is distinct from 'NOTHING' then
   return jsonb_build_object('status','dispatch_ineligible');
 end if;
 if o.dispatch_status='sent' then return jsonb_build_object('status','dispatch_sent'); end if;
 if o.dispatch_lease_until>clock_timestamp() then return jsonb_build_object('status','dispatch_waiting'); end if;
 if o.order_status in ('DELIVERING','DELIVERED','PURCHASE_DECIDED') then
   update public.smartstore_orders set dispatch_status='sent',dispatch_error=null,dispatch_lease_id=null,
     dispatch_lease_until=null,dispatch_checked_at=clock_timestamp() where product_order_id=p_order;
   return jsonb_build_object('status','dispatch_sent');
 end if;
 if o.claim_seen or not o.payable or o.refunded_at is not null or o.order_status<>'PAYED' or
    not exists(select 1 from public.credit_grants g where g.id=o.grant_id and g.user_id=o.user_id
      and g.source='smartstore' and g.refund_lock_id is null) then
   return jsonb_build_object('status','dispatch_ineligible');
 end if;
 update public.smartstore_orders set dispatch_lease_id=p_lease,
   dispatch_lease_until=clock_timestamp()+interval '90 seconds' where product_order_id=p_order;
 return jsonb_build_object('status','dispatch_leased','orderId',o.order_id,'channelId',o.channel_id,'snapshot',o.snapshot);
end $$;

create function public.smartstore_dispatch_ready(p_order text,p_lease uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
 update public.smartstore_orders o set dispatch_lease_until=clock_timestamp()+interval '90 seconds'
 where o.product_order_id=p_order and o.dispatch_lease_id=p_lease and o.dispatch_lease_until>clock_timestamp()
   and o.dispatch_status<>'sent' and o.granted_at is not null and o.grant_method='recipient'
   and o.order_status='PAYED' and o.payable and not o.claim_seen and o.refunded_at is null
   and exists(select 1 from public.credit_grants g where g.id=o.grant_id and g.user_id=o.user_id
     and g.source='smartstore' and g.refund_lock_id is null);
 return found;
end $$;

create function public.smartstore_finish_dispatch(p_order text,p_lease uuid,p_status text,p_error text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
 if p_status is null or p_status not in ('sent','failed','blocked','uncertain') or
    (p_error is not null and p_error !~ '^[A-Z0-9_]{1,100}$') then raise exception 'INVALID_DISPATCH_RESULT'; end if;
 update public.smartstore_orders set dispatch_status=p_status,dispatch_error=p_error,dispatch_checked_at=clock_timestamp(),
   dispatch_lease_id=null,dispatch_lease_until=case when p_status='uncertain' then clock_timestamp()+interval '60 seconds' end,
   updated_at=clock_timestamp()
 where product_order_id=p_order and dispatch_lease_id=p_lease;
 return found;
end $$;

revoke all on function public.smartstore_begin_dispatch(text,uuid),public.smartstore_dispatch_ready(text,uuid),
 public.smartstore_finish_dispatch(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.smartstore_begin_dispatch(text,uuid),public.smartstore_dispatch_ready(text,uuid),
 public.smartstore_finish_dispatch(text,uuid,text,text) to service_role;
