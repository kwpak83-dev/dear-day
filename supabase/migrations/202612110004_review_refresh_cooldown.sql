-- checked_at also changes on automatic, admin and mandatory verification paths.
alter table public.smartstore_orders add column review_refresh_until timestamptz;

create function public.smartstore_reserve_review_refresh(p_user uuid, p_order text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  deadline timestamptz;
  started timestamptz;
begin
  select review_refresh_until into deadline from public.smartstore_orders
    where product_order_id=p_order and user_id=p_user and grant_id is not null
      and refunded_at is null and order_status not in ('CANCELED','RETURNED','CANCELED_BY_NOPAYMENT')
    for update;
  if not found then return null; end if;
  started := clock_timestamp();
  if deadline > started then
    return jsonb_build_object('allowed',false,'until',deadline);
  end if;
  deadline := started + interval '30 seconds';
  update public.smartstore_orders set review_refresh_until=deadline where product_order_id=p_order;
  return jsonb_build_object('allowed',true,'until',deadline);
end $$;

revoke all on function public.smartstore_reserve_review_refresh(uuid,text) from public,anon,authenticated;
grant execute on function public.smartstore_reserve_review_refresh(uuid,text) to service_role;
