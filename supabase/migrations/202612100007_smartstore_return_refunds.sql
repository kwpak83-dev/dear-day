create or replace function public.smartstore_manage_refund(
 p_order text, p_actor uuid, p_action text, p_lock uuid default null,
 p_checked_at timestamptz default null, p_evidence jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 o public.smartstore_orders%rowtype;
 g public.credit_grants%rowtype;
 v_reason text;
 v_status text;
 v_claim text;
 v_is_return boolean;
begin
 if p_actor is null or p_action is null or p_action not in ('lock','settle','unlock') then
   raise exception 'INVALID_REFUND_REQUEST';
 end if;
 select * into o from public.smartstore_orders where product_order_id=p_order for update;
 if not found or o.grant_id is null or o.user_id is null then
   return jsonb_build_object('status','refund_no_grant');
 end if;
 if o.refunded_at is not null then return jsonb_build_object('status','already_refunded'); end if;

 -- Same member lock and grant-row lock used by first publication.
 perform pg_advisory_xact_lock(hashtextextended(o.user_id::text, 8675309));
 select * into g from public.credit_grants where id=o.grant_id for update;
 if not found or g.user_id<>o.user_id or g.source<>'smartstore' then raise exception 'REFUND_GRANT_MISMATCH'; end if;

 if p_action='lock' and g.refund_lock_id is not null then return jsonb_build_object('status','refund_locked'); end if;
 if p_action<>'lock' then
   if g.refund_lock_id is distinct from p_lock then return jsonb_build_object('status','refund_stale'); end if;
   if p_checked_at is null or p_checked_at<clock_timestamp()-interval '60 seconds' or
      p_checked_at>clock_timestamp() or p_checked_at<o.checked_at then
     return jsonb_build_object('status','refund_stale');
   end if;
 end if;

 if p_action='unlock' then
   if g.refund_lock_id is null then return jsonb_build_object('status','refund_not_locked'); end if;
   if p_evidence->>'state' is distinct from 'unchanged' or
      p_evidence->'initialQuantity' is distinct from o.snapshot->'quantity' or
      p_evidence->'initialAmount' is distinct from o.snapshot->'paidAmount' then
     return jsonb_build_object('status','refund_unlock_blocked');
   end if;
   update public.credit_grants set refund_lock_id=null,refund_locked_at=null where id=g.id;
   update public.smartstore_orders set refund_review_reason=null,updated_at=clock_timestamp() where product_order_id=p_order;
   v_status:='refund_unlocked';
   v_reason:='스마트스토어 환불 미완료 및 원결제 유지 확인';
 elsif exists(select 1 from public.credit_ledger where grant_id=g.id and action='spend') then
   update public.smartstore_orders set refund_review_reason='used',updated_at=clock_timestamp() where product_order_id=p_order;
   return jsonb_build_object('status','refund_review_used');
 elsif g.remaining<>g.quantity then
   update public.smartstore_orders set refund_review_reason='adjusted_balance',updated_at=clock_timestamp() where product_order_id=p_order;
   return jsonb_build_object('status','refund_review_adjusted');
 elsif p_action='lock' then
   update public.credit_grants set refund_lock_id=gen_random_uuid(),refund_locked_at=clock_timestamp() where id=g.id;
   update public.smartstore_orders set refund_review_reason=null,updated_at=clock_timestamp() where product_order_id=p_order;
   v_status:='refund_locked';
   v_reason:='스마트스토어 환불 처리 전 사용 잠금';
 else
   if p_evidence->>'state' in ('pending','unchanged') then return jsonb_build_object('status','refund_pending'); end if;
   v_claim:=p_evidence->>'claimId';
   v_is_return:=p_evidence->>'state'='full_return';
   if coalesce(p_evidence->>'state','') not in ('full_cancel','full_return') or v_claim is null or
      p_evidence->'initialQuantity' is distinct from o.snapshot->'quantity' or
      p_evidence->'initialAmount' is distinct from o.snapshot->'paidAmount' or g.refund_lock_id is null or
      coalesce((p_evidence->>'completedAt')::timestamptz<g.refund_locked_at,true) then
     update public.smartstore_orders set refund_review_reason=case when g.refund_lock_id is null or (p_evidence->>'completedAt')::timestamptz<g.refund_locked_at
       then 'no_prior_lock' else 'unverified_or_partial' end,updated_at=clock_timestamp() where product_order_id=p_order;
     return jsonb_build_object('status','refund_review');
   end if;
   v_status:='refund_revoked';
   v_reason:='스마트스토어 전액 환불 이용권 회수';
   update public.credit_grants set remaining=0,refund_lock_id=null,refund_locked_at=null where id=g.id;
   insert into public.credit_ledger(user_id,grant_id,action,amount,actor_id,reason,idempotency_key)
   values(o.user_id,g.id,'revoke',-g.quantity,p_actor,v_reason,'smartstore-refund:'||p_order);
   update public.smartstore_orders set refunded_at=clock_timestamp(),refund_claim_id=v_claim,
     refund_review_reason=null,payable=false,claim_seen=true,
     order_status=case when v_is_return then 'RETURNED' else 'CANCELED' end,
     claim_type=case when v_is_return then 'RETURN' else 'CANCEL' end,
     claim_status=case when v_is_return then 'RETURN_DONE' else 'CANCEL_DONE' end,checked_at=p_checked_at,updated_at=clock_timestamp()
   where product_order_id=p_order;
 end if;
 insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
 values(p_actor,o.user_id,v_status,g.id,g.quantity,v_reason);
 return jsonb_build_object('status',v_status);
end $$;
revoke all on function public.smartstore_manage_refund(text,uuid,text,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.smartstore_manage_refund(text,uuid,text,uuid,timestamptz,jsonb) to service_role;

