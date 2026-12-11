-- No backfill or unique index on legacy accounts. Only new Naver inserts are guarded.
create function public.naver_signup_pair(profile jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when length(n) between 1 and 100 and n !~ '[*•●]' and p ~ '^01[016789][0-9]{7,8}$'
    then n || ':' || p end
  from (select btrim(regexp_replace(normalize(profile->>'name', NFKC), '[[:space:]]+', ' ', 'g')) n,
    regexp_replace(regexp_replace(profile->>'mobile', '[^0-9]', '', 'g'), '^(0082|82)0?', '0') p) s;
$$;

create function public.naver_signup_duplicate(p_name text, p_mobile text, p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    where u.deleted_at is null and u.email ilike 'naver-%@accounts.dear-day.com'
      and public.naver_signup_pair(u.raw_user_meta_data) = public.naver_signup_pair(jsonb_build_object('name',p_name,'mobile',p_mobile))
  ) or exists (
    select 1 from public.smartstore_recipient_identities i join auth.users u on u.id=i.user_id
    where u.deleted_at is null and i.recipient_key=p_key
  );
$$;

create function public.guard_naver_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pair text;
begin
  if new.email is null or new.email not ilike 'naver-%@accounts.dear-day.com' then return new; end if;
  if not exists (select 1 from public.naver_signup_settings where singleton and enabled for share) then
    raise exception 'NAVER_SIGNUP_CLOSED';
  end if;
  pair := public.naver_signup_pair(new.raw_user_meta_data);
  if pair is null then raise exception 'NAVER_SIGNUP_PROFILE_REQUIRED'; end if;
  -- Auth creates users at READ COMMITTED. Check again after the preceding insert commits.
  perform pg_advisory_xact_lock(hashtextextended(pair, 110002));
  if exists (select 1 from auth.users u where u.deleted_at is null
    and u.email ilike 'naver-%@accounts.dear-day.com' and public.naver_signup_pair(u.raw_user_meta_data)=pair)
  then raise exception 'NAVER_SIGNUP_DUPLICATE'; end if;
  return new;
end;
$$;
revoke all on function public.naver_signup_pair(jsonb), public.guard_naver_signup(),
  public.naver_signup_duplicate(text,text,text) from public, anon, authenticated;
grant execute on function public.naver_signup_duplicate(text,text,text) to service_role;
create trigger guard_naver_signup before insert on auth.users
  for each row execute function public.guard_naver_signup();
