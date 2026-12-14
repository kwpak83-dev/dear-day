-- GoTrue scans banned_until as time.Time, which cannot represent PostgreSQL infinity.
do $migration$
declare
  definition text;
  old_assignment constant text := 'banned_until=''infinity''';
  ban_until constant timestamptz := timestamptz '2099-12-31 00:00:00+00';
begin
  perform pg_advisory_xact_lock(721381,4);
  definition := pg_get_functiondef('public.confirm_account_withdrawal(text,text,uuid[],uuid)'::regprocedure);
  if strpos(definition, old_assignment) = 0 then
    raise exception 'Unexpected confirm_account_withdrawal ban assignment';
  end if;

  execute replace(definition, old_assignment,
    format('banned_until=%L::timestamptz', ban_until));

  update auth.users u
  set banned_until = ban_until
  from public.account_withdrawals w
  where w.user_id = u.id and w.completed_at is null
    and u.banned_until = 'infinity'::timestamptz;
end
$migration$;
