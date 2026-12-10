alter table public.credit_grants add column refund_lock_id uuid, add column refund_locked_at timestamptz;
alter table public.smartstore_orders
 add column refund_review_reason text,
 add column refunded_at timestamptz,
 add column refund_claim_id text;

create function public.smartstore_manage_refund(
 p_order text, p_actor uuid, p_action text, p_lock uuid default null,
 p_checked_at timestamptz default null, p_evidence jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 o public.smartstore_orders%rowtype;
 g public.credit_grants%rowtype;
 v_reason text;
 v_status text;
 v_claim text;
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
   if p_evidence->>'state' is distinct from 'full_cancel' or v_claim is null or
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
     refund_review_reason=null,payable=false,claim_seen=true,order_status='CANCELED',claim_type='CANCEL',
     claim_status='CANCEL_DONE',checked_at=p_checked_at,updated_at=clock_timestamp()
   where product_order_id=p_order;
 end if;
 insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
 values(p_actor,o.user_id,v_status,g.id,g.quantity,v_reason);
 return jsonb_build_object('status',v_status);
end $$;
revoke all on function public.smartstore_manage_refund(text,uuid,text,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.smartstore_manage_refund(text,uuid,text,uuid,timestamptz,jsonb) to service_role;

create or replace function public.credit_revoke_admin(
 p_grant uuid,p_actor uuid,p_quantity integer,p_reason text
) returns integer language plpgsql security definer set search_path = public as $$
declare v_grant public.credit_grants%rowtype;
begin
 if p_actor is null or p_quantity is null or p_quantity < 1 or length(trim(coalesce(p_reason,''))) < 2 then raise exception 'INVALID_REVOKE'; end if;
 select * into v_grant from public.credit_grants where id=p_grant for update;
 if not found or v_grant.refund_lock_id is not null or v_grant.remaining < p_quantity then raise exception 'INSUFFICIENT_UNUSED_CREDITS'; end if;
 update public.credit_grants set remaining=remaining-p_quantity where id=p_grant;
 insert into public.credit_ledger(user_id,grant_id,action,amount,actor_id,reason,idempotency_key)
 values(v_grant.user_id,p_grant,'revoke',-p_quantity,p_actor,p_reason,'admin-revoke:'||gen_random_uuid());
 insert into public.credit_admin_audit(actor_id,target_user_id,action,grant_id,quantity,reason)
 values(p_actor,v_grant.user_id,'revoke',p_grant,p_quantity,p_reason);
 return p_quantity;
end $$;

create or replace function public.credit_publish_invitation(
 p_user uuid,p_slug text,p_expected_updated_at timestamptz,p_event jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_event public.events%rowtype; v_grant public.credit_grants%rowtype; v_published timestamptz; v_updated timestamptz;
begin
 select * into v_event from public.events where slug=p_slug and owner_id=p_user for update;
 if not found then raise exception 'EVENT_NOT_FOUND'; end if;
 if v_event.status='published' then return jsonb_build_object('status','published','revision',v_event.updated_at); end if;
 if v_event.status not in ('draft','paid') then raise exception 'INVALID_PUBLISH_STATE'; end if;
 if v_event.published_at is not null then raise exception 'INVALID_PUBLISH_STATE'; end if;
 if v_event.updated_at is distinct from p_expected_updated_at then raise exception 'STALE_EVENT'; end if;
 -- Serialize spending for one member across simultaneous publication requests.
 perform pg_advisory_xact_lock(hashtextextended(p_user::text, 8675309));
 select * into v_grant from public.credit_grants
 where user_id=p_user and remaining>0 and expires_at>now() and refund_lock_id is null
 order by expires_at,created_at,id for update limit 1;
 if not found then raise exception 'NO_CREDITS'; end if;
 update public.credit_grants set remaining=remaining-1 where id=v_grant.id;
 v_published=now();
 update public.events set
 kind=coalesce((p_event->>'kind')::public.event_kind,kind),
 template_id=case when p_event ? 'template_id' then (p_event->>'template_id')::uuid else template_id end,
 template_version_id=case when p_event ? 'template_version_id' then (p_event->>'template_version_id')::uuid else template_version_id end,
 hero_preset_id=case when p_event ? 'hero_preset_id' then (p_event->>'hero_preset_id')::uuid else hero_preset_id end,
 title=coalesce(p_event->>'title',title),
 starts_at=case when p_event ? 'starts_at' then (p_event->>'starts_at')::timestamptz else starts_at end,
 settings=coalesce(p_event->'settings',settings),
 status='published',published_at=v_published,service_started_at=v_published,
 service_expires_at=case when p_event ? 'service_expires_at' then (p_event->>'service_expires_at')::timestamptz else service_expires_at end,
 grace_ends_at=case when p_event ? 'grace_ends_at' then (p_event->>'grace_ends_at')::timestamptz else grace_ends_at end
 where id=v_event.id returning updated_at into v_updated;
 insert into public.credit_ledger(user_id,grant_id,event_id,action,amount,reason,idempotency_key)
 values(p_user,v_grant.id,v_event.id,'spend',-1,'first publication','publish:'||v_event.id);
 return jsonb_build_object('status','published','revision',v_updated);
end $$;

