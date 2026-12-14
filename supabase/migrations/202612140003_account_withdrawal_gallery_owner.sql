-- Match the production gallery queue's text owner_id without casting stored paths or IDs.
do $migration$
declare
  confirm_definition text := pg_get_functiondef('public.confirm_account_withdrawal(text,text,uuid[],uuid)'::regprocedure);
  cleanup_definition text := pg_get_functiondef('public.prepare_account_withdrawal_auth_delete(uuid)'::regprocedure);
  confirm_comparison constant text := 'from public.gallery_storage_cleanup where owner_id=member';
  cleanup_comparison constant text := 'from public.gallery_storage_cleanup where owner_id=p_user';
begin
  if confirm_definition !~ (confirm_comparison || '[[:space:]]')
    or strpos(cleanup_definition, cleanup_comparison || ';') = 0 then
    raise exception 'Unexpected account withdrawal RPC definitions';
  end if;

  execute replace(confirm_definition, confirm_comparison, confirm_comparison || '::text');
  execute replace(cleanup_definition, cleanup_comparison || ';', cleanup_comparison || '::text;');
end
$migration$;
