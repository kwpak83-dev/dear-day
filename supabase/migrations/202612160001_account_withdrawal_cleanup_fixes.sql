begin;

do $migration$
declare
  definition text := pg_get_functiondef('public.prepare_account_withdrawal_auth_delete(uuid)'::regprocedure);
  comparison constant text := 'delete from public.gallery_storage_cleanup where owner_id=p_user;';
  corrected constant text := 'delete from public.gallery_storage_cleanup where owner_id=p_user::text;';
  position_in_definition integer := strpos(definition, comparison);
begin
  if position_in_definition = 0 then
    raise exception 'Unexpected account withdrawal cleanup function definition';
  end if;
  if strpos(substr(definition, position_in_definition + length(comparison)), comparison) > 0 then
    raise exception 'Multiple account withdrawal gallery cleanup comparisons';
  end if;

  execute replace(definition, comparison, corrected);
end
$migration$;

-- The authenticated Cron filters the DELETE by expires_at.
grant select (expires_at) on public.account_withdrawal_requests to service_role;

commit;
