-- Install before deploying the OAuth callback. Never reset a saved choice.
create table public.naver_signup_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into public.naver_signup_settings (singleton) values (true);
alter table public.naver_signup_settings enable row level security;
revoke all on public.naver_signup_settings from public, anon, authenticated, service_role;
grant select, update (enabled) on public.naver_signup_settings to service_role;

-- Resolve the same synthetic email as the Naver callback. No client-side lookup.
create function public.naver_login_access(p_email text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', (select id from auth.users
                where lower(email) = lower(p_email) and deleted_at is null),
    'signup_enabled', exists (select 1 from public.naver_signup_settings where singleton and enabled)
  );
$$;
revoke all on function public.naver_login_access(text) from public, anon, authenticated;
grant execute on function public.naver_login_access(text) to service_role;
