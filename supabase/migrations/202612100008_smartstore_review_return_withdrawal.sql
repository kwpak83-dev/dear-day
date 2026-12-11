alter table public.smartstore_orders
 add column review_return_withdrawal_verified boolean not null default false;

create or replace function public.smartstore_observe_recipient_order(p_order jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
 perform public.smartstore_observe_order(p_order);
 with verified as (
   select o.product_order_id, coalesce(p_order->>'returnWithdrawalVerified'='true'
     and o.order_status='PURCHASE_DECIDED' and o.claim_type='RETURN' and o.claim_status='RETURN_REJECT'
     and o.confirmed_at is not null and o.refunded_at is null
     and o.snapshot->'quantity'=p_order->'snapshot'->'quantity'
     and o.snapshot->'paidAmount'=p_order->'snapshot'->'paidAmount'
     and exists (
       select 1 from public.credit_grants g where g.id=o.grant_id and g.user_id=o.user_id
         and g.source='smartstore' and g.refund_lock_id is null
         and not exists(select 1 from public.credit_ledger l where l.grant_id=g.id and l.action='revoke')
     ),false) as eligible_return
   from public.smartstore_orders o
   where o.product_order_id=p_order->>'id' and o.checked_at=(p_order->>'checkedAt')::timestamptz
     and o.recipient_key is not distinct from p_order->>'recipientKey'
     and o.order_id=p_order->>'orderId' and o.channel_id=p_order->>'channel'
 )
 update public.smartstore_orders o set recipient_phone_key=p_order->>'recipientPhoneKey',
   review_return_withdrawal_verified=v.eligible_return,
   refund_review_reason=case when v.eligible_return then null else o.refund_review_reason end
 from verified v where o.product_order_id=v.product_order_id;
end $$;

create or replace function public.smartstore_review_order_eligible(o public.smartstore_orders)
returns boolean language sql stable set search_path = '' as $$
 select o.user_id is not null and o.grant_id is not null and o.paid_at is not null and o.confirmed_at is not null
  and o.order_status='PURCHASE_DECIDED' and o.refunded_at is null
  and ((o.payable and not o.claim_seen) or (o.review_return_withdrawal_verified
    and o.claim_type='RETURN' and o.claim_status='RETURN_REJECT'))
  and exists (select 1 from public.credit_grants g where g.id=o.grant_id and g.user_id=o.user_id
    and g.source='smartstore' and g.refund_lock_id is null
    and not exists(select 1 from public.credit_ledger l where l.grant_id=g.id and l.action='revoke'))
  and exists (select 1 from public.credit_ledger l where l.grant_id=o.grant_id and l.user_id=o.user_id and l.action='spend')
$$;
