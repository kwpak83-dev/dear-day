-- The API derives this exception from the server allowlist and is_admin().
-- Keep six-argument callers fail-closed and avoid ambiguous PostgREST overloads.
drop function public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz);

create function public.smartstore_review_decide(
 p_id uuid,p_revision uuid,p_actor uuid,p_action text,p_reason text default null,p_checked_at timestamptz default null,
 p_allow_self boolean default false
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
 if a.user_id=p_actor and (p_allow_self is not true or p_action not in ('grant','reject')) then
   return 'self_review';
 end if;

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

revoke all on function public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz,boolean)
 from public,anon,authenticated;
grant execute on function public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz,boolean)
 to service_role;
