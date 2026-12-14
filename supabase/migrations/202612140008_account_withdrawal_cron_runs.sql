create table public.account_withdrawal_cron_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running'
    check (status in ('running','finished','retry_required','failed')),
  processed_steps integer not null default 0 check (processed_steps >= 0),
  completed_jobs integer not null default 0 check (completed_jobs >= 0),
  retry_jobs integer not null default 0 check (retry_jobs >= 0)
);
create index account_withdrawal_cron_runs_latest on public.account_withdrawal_cron_runs (started_at desc);
alter table public.account_withdrawal_cron_runs enable row level security;
revoke all on public.account_withdrawal_cron_runs from public,anon,authenticated,service_role;
grant select,insert,update on public.account_withdrawal_cron_runs to service_role;
