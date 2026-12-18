-- Additive analytics only. Existing order, publication and withdrawal contracts remain intact.
create table public.analytics_settings (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz,
  channels jsonb not null default '[]'::jsonb
);
insert into public.analytics_settings default values;
create table public.analytics_site_sessions (
  visitor_id uuid not null,
  day date not null,
  source text not null,
  first_seen timestamptz not null default now(),
  started_at timestamptz,
  authenticated_at timestamptz,
  completed_at timestamptz,
  paid_seen boolean not null default false,
  published_seen boolean not null default false,
  user_id uuid references auth.users(id) on delete cascade,
  primary key(day,visitor_id)
);
create index analytics_site_user_idx on public.analytics_site_sessions(user_id) where user_id is not null;
create index analytics_site_first_seen_idx on public.analytics_site_sessions(first_seen);
create table public.analytics_invitation_hits (
  event_id uuid not null references public.events(id) on delete cascade,
  visitor_id uuid not null,
  action text not null check (action in ('view','kakao','copy')),
  bucket timestamptz not null,
  primary key(event_id,visitor_id,action,bucket)
);
create index analytics_hits_period_idx on public.analytics_invitation_hits(bucket,event_id);
-- Only coarse day/channel totals remain after source rows are removed. Inserts
-- do not lock shared counters during an existing invitation or Auth deletion.
create table public.analytics_daily_archive (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  source text,
  visits bigint not null default 0,
  starts bigint not null default 0,
  authenticated bigint not null default 0,
  completed bigint not null default 0,
  paid bigint not null default 0,
  published bigint not null default 0,
  views bigint not null default 0,
  visitors bigint not null default 0,
  kakao bigint not null default 0,
  copies bigint not null default 0,
  check (source is null or source in ('naver-blog','naver-mobile-blog','smartstore','instagram','naver-ad','naver-search','google-search','other-external','direct'))
);
create index analytics_daily_archive_date_idx on public.analytics_daily_archive(day,source);
alter table public.analytics_settings enable row level security;
alter table public.analytics_site_sessions enable row level security;
alter table public.analytics_invitation_hits enable row level security;
alter table public.analytics_daily_archive enable row level security;
revoke all on public.analytics_settings,public.analytics_site_sessions,public.analytics_invitation_hits,public.analytics_daily_archive from public,anon,authenticated,service_role;
grant select,update on public.analytics_settings to service_role;

-- Cohorts are attributed to their visit day and may convert during the
-- following seven days. Use the same evidence for live and archived totals.
create function public.analytics_session_outcome(p_user uuid,p_first_seen timestamptz,p_completed_at timestamptz)
returns table(paid boolean,published boolean) language sql stable set search_path='' as $$
 select exists(
   select 1 from public.smartstore_orders o where o.user_id=p_user and o.paid_at>=p_completed_at
     and o.paid_at<p_first_seen+interval '7 days'
 ),exists(
   select 1 from public.smartstore_orders o join public.events e on e.owner_id=o.user_id
   where o.user_id=p_user and o.paid_at>=p_completed_at and e.published_at>=o.paid_at
     and e.published_at<p_first_seen+interval '7 days'
 );
$$;
revoke all on function public.analytics_session_outcome(uuid,timestamptz,timestamptz) from public,anon,authenticated,service_role;

-- Statement transition tables contain exactly the rows actually deleted.
-- An archive error rolls back the source deletion; retries cannot count it twice.
create function public.archive_deleted_analytics_sessions()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.analytics_daily_archive(day,source,visits,starts,authenticated,completed,paid,published)
 select day,case when source in ('naver-blog','naver-mobile-blog','smartstore','instagram','naver-ad','naver-search','google-search','other-external','direct') then source else 'other-external' end,
 count(*),count(*) filter(where started_at is not null),
 count(*) filter(where started_at is not null and authenticated_at is not null),
 count(*) filter(where started_at is not null and authenticated_at is not null and completed_at is not null),
 count(*) filter(where started_at is not null and authenticated_at is not null and completed_at is not null and (s.paid_seen or outcome.paid)),
 count(*) filter(where started_at is not null and authenticated_at is not null and completed_at is not null and (s.published_seen or outcome.published))
 from removed_sessions s cross join lateral public.analytics_session_outcome(s.user_id,s.first_seen,s.completed_at) outcome
 group by 1,2;
 return null;
end $$;
create function public.archive_deleted_analytics_hits()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.analytics_daily_archive(day,views,visitors,kakao,copies)
 select (bucket at time zone 'Asia/Seoul')::date,count(*) filter(where action='view'),
   count(distinct (event_id,visitor_id)) filter(where action='view'),
   count(*) filter(where action='kakao'),count(*) filter(where action='copy')
 from removed_hits group by 1;
 return null;
end $$;
revoke all on function public.archive_deleted_analytics_sessions(),public.archive_deleted_analytics_hits() from public,anon,authenticated,service_role;
create trigger analytics_archive_sessions_after_delete after delete on public.analytics_site_sessions
 referencing old table as removed_sessions for each statement execute function public.archive_deleted_analytics_sessions();
create trigger analytics_archive_hits_after_delete after delete on public.analytics_invitation_hits
 referencing old table as removed_hits for each statement execute function public.archive_deleted_analytics_hits();

-- Whole KST days ensure a visitor's daily hit set is consumed together.
-- Only this maintenance task serializes its own executions; existing deletion
-- transactions append anonymous aggregates independently.
create function public.purge_analytics_raw(p_scope text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 cutoff date := (now() at time zone 'Asia/Seoul')::date-90;
 removed_count bigint;
begin
 if not pg_try_advisory_xact_lock(721381,18) then return jsonb_build_object('status','busy'); end if;
 if p_scope='sessions' then
 -- Remember observed conversions while source IDs still exist. Subsequent
 -- invitation/account deletion must not erase already observed conversion facts.
 with observed as (
   select s.day,s.visitor_id,outcome.paid,outcome.published
   from public.analytics_site_sessions s
   cross join lateral public.analytics_session_outcome(s.user_id,s.first_seen,s.completed_at) outcome
   where s.user_id is not null and s.started_at is not null and s.authenticated_at is not null
     and s.completed_at is not null and not (s.paid_seen and s.published_seen)
   and ((not s.paid_seen and outcome.paid) or (not s.published_seen and outcome.published))
   order by s.day,s.visitor_id for update of s skip locked
 )
 update public.analytics_site_sessions s
 set paid_seen=s.paid_seen or o.paid,published_seen=s.published_seen or o.published
 from observed o where s.day=o.day and s.visitor_id=o.visitor_id
   and ((not s.paid_seen and o.paid) or (not s.published_seen and o.published));
 with expired as (
   select day,visitor_id from public.analytics_site_sessions where day<cutoff
   order by day,visitor_id for update skip locked
 )
 delete from public.analytics_site_sessions s using expired x where s.day=x.day and s.visitor_id=x.visitor_id;
 get diagnostics removed_count=row_count;
 return jsonb_build_object('status',case when exists(select 1 from public.analytics_site_sessions where day<cutoff) then 'busy' else 'finished' end,'removed',removed_count);
 elsif p_scope='hits' then
 -- Lock each eligible parent before deleting its expired children so a
 -- concurrent event cascade either consumes all of its rows or waits until
 -- this transaction finishes. Skipping a busy parent preserves daily uniques.
 with locked_events as materialized (
   select e.id from public.events e where exists(
     select 1 from public.analytics_invitation_hits h where h.event_id=e.id
       and h.bucket<cutoff::timestamp at time zone 'Asia/Seoul'
   ) order by e.id for key share of e skip locked
 )
 delete from public.analytics_invitation_hits h using locked_events e
 where h.event_id=e.id and h.bucket<cutoff::timestamp at time zone 'Asia/Seoul';
 get diagnostics removed_count=row_count;
 -- Compact anonymous chunks closed before today. New chunks arriving during
 -- compaction remain for the next run; only removed rows are added back.
 with duplicates as (
   select day,source from public.analytics_daily_archive
   where day<(now() at time zone 'Asia/Seoul')::date
   group by day,source having count(*)>1
 ), removed as (
   delete from public.analytics_daily_archive a using duplicates d
   where a.day=d.day and a.source is not distinct from d.source returning a.*
 )
 insert into public.analytics_daily_archive(day,source,visits,starts,authenticated,completed,paid,published,views,visitors,kakao,copies)
 select day,source,sum(visits),sum(starts),sum(authenticated),sum(completed),sum(paid),sum(published),sum(views),sum(visitors),sum(kakao),sum(copies)
 from removed group by day,source;
 return jsonb_build_object('status',case when exists(select 1 from public.analytics_invitation_hits where bucket<cutoff::timestamp at time zone 'Asia/Seoul') then 'busy' else 'finished' end,'removed',removed_count);
 else
   raise exception 'Invalid analytics retention scope';
 end if;
end $$;
revoke all on function public.purge_analytics_raw(text) from public,anon,authenticated,service_role;
grant execute on function public.purge_analytics_raw(text) to service_role;

create function public.record_analytics_signal(p_visitor uuid,p_action text,p_source text,p_event uuid,p_user uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare stamp timestamptz := clock_timestamp();
begin
  if p_action in ('view','kakao','copy') then
    if p_event is null or not public.is_published_event(p_event) then return; end if;
    insert into public.analytics_invitation_hits(event_id,visitor_id,action,bucket)
    values(p_event,p_visitor,p_action,date_bin(case when p_action='view' then interval '30 minutes' else interval '5 seconds' end,stamp,'2000-01-01'::timestamptz))
    on conflict do nothing;
  elsif p_action in ('visit','start','complete','authenticated') then
    if p_user is not null and (not exists(select 1 from auth.users where id=p_user) or public.account_withdrawal_active(p_user)) then return; end if;
    if p_action='authenticated' and p_user is null then return; end if;
    insert into public.analytics_site_sessions(visitor_id,day,source,first_seen,started_at,authenticated_at,completed_at,user_id)
    values(p_visitor,(stamp at time zone 'Asia/Seoul')::date,p_source,stamp,
      case when p_action='start' then stamp end,case when p_user is not null then stamp end,
      case when p_action='complete' then stamp end,p_user)
    on conflict(day,visitor_id) do update set
      started_at=coalesce(analytics_site_sessions.started_at,excluded.started_at),
      authenticated_at=coalesce(analytics_site_sessions.authenticated_at,excluded.authenticated_at),
      completed_at=coalesce(analytics_site_sessions.completed_at,excluded.completed_at),
      user_id=coalesce(analytics_site_sessions.user_id,excluded.user_id)
    where analytics_site_sessions.user_id is null or excluded.user_id is null or analytics_site_sessions.user_id=excluded.user_id;
  else
    return;
  end if;
  update public.analytics_settings set started_at=stamp where singleton and started_at is null;
end $$;
revoke all on function public.record_analytics_signal(uuid,text,text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.record_analytics_signal(uuid,text,text,uuid,uuid) to service_role;

create function public.admin_analytics_report(p_from date,p_to date,p_kind text,p_template text,p_member text,p_search text,p_sort text,p_page integer)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
with bounds as (
 select coalesce(p_from,'0001-01-01'::date)::timestamp at time zone 'Asia/Seoul' as lo,
        (p_to+1)::timestamp at time zone 'Asia/Seoul' as hi,
        (now() at time zone 'Asia/Seoul')::date-90 as detail_from
), sessions as (
 select s.* from public.analytics_site_sessions s,bounds b where s.first_seen>=b.lo and s.first_seen<b.hi
), hits as (
 select h.* from public.analytics_invitation_hits h,bounds b where h.bucket>=b.lo and h.bucket<b.hi
), archive as (
 select a.* from public.analytics_daily_archive a where (p_from is null or a.day>=p_from) and a.day<=p_to
), site_counts as (
 select day,source,count(*) visits,count(*) filter(where started_at is not null) starts,
 count(*) filter(where started_at is not null and authenticated_at is not null) authenticated,
 count(*) filter(where started_at is not null and authenticated_at is not null and completed_at is not null) completed,
 count(*) filter(where started_at is not null and authenticated_at is not null and completed_at is not null and (s.paid_seen or outcome.paid)) paid,
 count(*) filter(where started_at is not null and authenticated_at is not null and completed_at is not null and (s.published_seen or outcome.published)) published
 from sessions s cross join lateral public.analytics_session_outcome(s.user_id,s.first_seen,s.completed_at) outcome
 group by day,source
 union all select day,source,visits,starts,authenticated,completed,paid,published from archive where source is not null
), invitation_counts as (
 select (bucket at time zone 'Asia/Seoul')::date as day,count(*) filter(where action='view') views,
 count(distinct (event_id,visitor_id)) filter(where action='view') visitors,
 count(*) filter(where action='kakao') kakao,count(*) filter(where action='copy') copies from hits group by 1
 union all select day,views,visitors,kakao,copies from archive where source is null
), invitation_history as (
 select day,sum(views) views,sum(visitors) visitors,sum(kakao) kakao,sum(copies) copies
 from invitation_counts group by day
), detail_hits as (
 select h.* from hits h,bounds b where h.bucket>=b.detail_from::timestamp at time zone 'Asia/Seoul'
), hit_counts as (
 select event_id,count(*) filter(where action='view') as views,count(distinct visitor_id) filter(where action='view') as visitors,
 count(*) filter(where action='kakao') as kakao,count(*) filter(where action='copy') as copies
 from detail_hits group by event_id
), daily_metrics as (
 select day,'visitors' as metric,sum(visits)::numeric as amount from site_counts group by day
 union all select (created_at at time zone 'Asia/Seoul')::date,'joins',count(*) from auth.users,bounds where created_at>=lo and created_at<hi group by 1
 union all select (completed_at at time zone 'Asia/Seoul')::date,'withdrawals',count(*) from public.account_withdrawals,bounds where completed_at>=lo and completed_at<hi group by 1
 union all select (created_at at time zone 'Asia/Seoul')::date,'created',count(*) from public.events,bounds where created_at>=lo and created_at<hi group by 1
 union all select (published_at at time zone 'Asia/Seoul')::date,'published',count(*) from public.events,bounds where published_at>=lo and published_at<hi group by 1
 union all select (paid_at at time zone 'Asia/Seoul')::date,'orders',count(*) from public.smartstore_orders,bounds where paid_at>=lo and paid_at<hi group by 1
 union all select (paid_at at time zone 'Asia/Seoul')::date,'sales',sum(case when jsonb_typeof(snapshot->'paidAmount')='number' then (snapshot->>'paidAmount')::numeric else 0 end) from public.smartstore_orders,bounds where paid_at>=lo and paid_at<hi group by 1
 union all select (refunded_at at time zone 'Asia/Seoul')::date,'refunds',count(*) from public.smartstore_orders,bounds where refunded_at>=lo and refunded_at<hi group by 1
 union all select (refunded_at at time zone 'Asia/Seoul')::date,'refundAmount',sum(case when jsonb_typeof(snapshot->'paidAmount')='number' then (snapshot->>'paidAmount')::numeric else 0 end) from public.smartstore_orders,bounds where refunded_at>=lo and refunded_at<hi group by 1
 union all select (created_at at time zone 'Asia/Seoul')::date,'creditsGranted',sum(amount) from public.credit_ledger,bounds where action='grant' and created_at>=lo and created_at<hi group by 1
 union all select (created_at at time zone 'Asia/Seoul')::date,'creditsUsed',sum(-amount) from public.credit_ledger,bounds where action='spend' and created_at>=lo and created_at<hi group by 1
), totals as (select metric,sum(amount) amount from daily_metrics group by metric),
 daily as (select day,jsonb_object_agg(metric,amount) metrics from daily_metrics group by day),
 source_counts as (select source,sum(visits) visitors from site_counts group by source),
 funnel as (
 select coalesce(sum(visits),0) visits,coalesce(sum(starts),0) starts,
 coalesce(sum(authenticated),0) authenticated,coalesce(sum(completed),0) completed,
 coalesce(sum(paid),0) paid,coalesce(sum(published),0) published from site_counts
), kind_counts as (
 select kind::text,count(*) filter(where e.created_at>=b.lo and e.created_at<b.hi) created,
 count(*) filter(where e.published_at>=b.lo and e.published_at<b.hi) published
 from public.events e cross join bounds b group by kind
), template_counts as (
 select coalesce(e.settings->>'completedTemplateKey','') template,coalesce(t.name,'미지정 / 이전 템플릿') name,
 count(*) filter(where e.published_at>=b.lo and e.published_at<b.hi) published,coalesce(sum(h.views),0) views
 from public.events e cross join bounds b left join hit_counts h on h.event_id=e.id
 left join public.completed_templates t on t.template_key=e.settings->>'completedTemplateKey'
 group by 1,2
), invitations as (
 select e.id,e.title,e.slug,e.kind::text,e.owner_id,coalesce(p.display_name,'') member,
 coalesce(e.settings->>'completedTemplateKey','') template,coalesce(t.name,'미지정 / 이전 템플릿') template_name,
 coalesce(h.views,0) views,coalesce(h.visitors,0) visitors,coalesce(h.kakao,0) kakao,coalesce(h.copies,0) copies,e.published_at
 from public.events e left join hit_counts h on h.event_id=e.id left join public.profiles p on p.id=e.owner_id
 left join public.completed_templates t on t.template_key=e.settings->>'completedTemplateKey'
 where e.published_at is not null and not public.account_withdrawal_active(e.owner_id)
 and (p_kind='' or e.kind::text=p_kind) and (p_template='' or e.settings->>'completedTemplateKey'=p_template)
 and (p_member='' or e.owner_id::text=p_member or coalesce(p.display_name,'') ilike '%'||p_member||'%')
 and (p_search='' or e.title ilike '%'||p_search||'%' or e.slug ilike '%'||p_search||'%' or e.id::text=p_search)
), page as (
 select * from invitations order by case when p_sort='visitors' then visitors when p_sort='kakao' then kakao when p_sort='copies' then copies else views end desc,
 published_at desc,id limit 50 offset greatest(0,p_page-1)*50
), invitation_daily as (
 select (h.bucket at time zone 'Asia/Seoul')::date as day,count(*) filter(where h.action='view') views
 from detail_hits h join invitations i on h.event_id=i.id group by 1
)
select jsonb_build_object(
 'startedAt',(select started_at from public.analytics_settings where singleton),
 'channels',(select channels from public.analytics_settings where singleton),
 'totals',coalesce((select jsonb_object_agg(metric,amount) from totals),'{}'),
 'daily',coalesce((select jsonb_agg(to_jsonb(daily) order by day) from daily),'[]'),
 'sources',coalesce((select jsonb_agg(to_jsonb(source_counts) order by visitors desc) from source_counts),'[]'),
 'funnel',(select to_jsonb(funnel) from funnel),
 'kinds',coalesce((select jsonb_agg(to_jsonb(kind_counts)) from kind_counts),'[]'),
 'templates',coalesce((select jsonb_agg(to_jsonb(template_counts) order by published desc,views desc) from template_counts),'[]'),
 'invitations',coalesce((select jsonb_agg(to_jsonb(page)) from page),'[]'),
 'invitationCount',(select count(*) from invitations),
 'invitationDaily',coalesce((select jsonb_agg(to_jsonb(invitation_daily) order by day) from invitation_daily),'[]'),
 'detailFrom',(select detail_from from bounds),
 'invitationHistory',coalesce((select jsonb_agg(to_jsonb(invitation_history) order by day) from invitation_history),'[]'),
 'usage',coalesce((select jsonb_agg(to_jsonb(u) order by month_start desc) from public.smartstore_api_usage u where month_start<=p_to and (p_from is null or month_start>=date_trunc('month',p_from)::date)),'[]')
);
$$;
revoke all on function public.admin_analytics_report(date,date,text,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.admin_analytics_report(date,date,text,text,text,text,text,integer) to service_role;
