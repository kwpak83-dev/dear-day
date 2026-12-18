import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { classifySource, DEFAULT_CHANNELS, isBot, kstDay, validChannels, validDay } from "../lib/analytics.mjs";
import { runAnalyticsRetention } from "../lib/analytics-retention.mjs";

test("source classification respects UTM, official account paths, and internal navigation", () => {
  assert.equal(classifySource({ source:"dearday_blog",referrer:"https://google.com" }),"naver-blog");
  assert.equal(classifySource({ source:"naver",medium:"cpc" }),"naver-ad");
  assert.equal(classifySource({ referrer:"https://blog.naver.com/leebbohappy/123" }),"naver-blog");
  assert.equal(classifySource({ referrer:"https://m.blog.naver.com/leebbohappy/123" }),"naver-mobile-blog");
  assert.equal(classifySource({ referrer:"https://blog.naver.com/" }),"other-external");
  assert.equal(classifySource({ referrer:"https://blog.naver.com/leebbohappy-other/123" }),"other-external");
  assert.equal(classifySource({ referrer:"https://smartstore.naver.com/deardayinvite/products/123" }),"smartstore");
  assert.equal(classifySource({ referrer:"https://smartstore.naver.com/" }),"other-external");
  assert.equal(classifySource({ referrer:"https://l.instagram.com/" }),"instagram");
  assert.equal(classifySource({ referrer:"https://search.naver.com/search.naver" }),"naver-search");
  assert.equal(classifySource({ referrer:"https://www.google.co.kr/search" }),"google-search");
  assert.equal(classifySource({ referrer:"https://dearday.kr/templates" }),"direct");
  assert.equal(classifySource({}),"direct");
  assert.equal(classifySource({source:"unregistered"}),"other-external");
  assert.ok(isBot("Googlebot / 2.1")); assert.ok(!isBot("Mozilla/5.0 KakaoTalk"));
  assert.equal(kstDay(new Date("2026-12-17T15:00:00Z")),"2026-12-18");
  assert.equal(validDay("2026-02-30"),false);
  assert.equal(validDay("2024-02-29"),true);
  assert.ok(validChannels(DEFAULT_CHANNELS));
  const customized=structuredClone(DEFAULT_CHANNELS);customized[0].url="https://blog.naver.com/new-account";
  assert.ok(validChannels(customized));
  assert.equal(classifySource({referrer:"https://blog.naver.com/new-account/2"},customized),"naver-blog");
  customized[0].url="http://blog.naver.com/new-account";assert.ok(!validChannels(customized));
});

test("retention Cron helper tolerates pre-migration MAIN and isolates failures", async () => {
  const mock = (result, hitResult = result) => ({ rpc(name, args) {
    assert.equal(name,"purge_analytics_raw");
    assert.ok(["sessions","hits"].includes(args.p_scope));
    return {abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return Promise.resolve(args.p_scope==="sessions"?result:hitResult); }};
  } });
  assert.deepEqual(await runAnalyticsRetention(mock({error:{code:"PGRST202"}})),{status:"not_installed"});
  assert.deepEqual(await runAnalyticsRetention(mock({error:{code:"42883"}})),{status:"not_installed"});
  assert.deepEqual(await runAnalyticsRetention(mock({error:{code:"57014"}})),{status:"failed",sessions:0,hits:0});
  assert.deepEqual(await runAnalyticsRetention({rpc(){throw Error("network");}}),{status:"failed",sessions:0,hits:0});
  assert.deepEqual(await runAnalyticsRetention(mock({data:{status:"busy"}})),{status:"busy",sessions:0,hits:0});
  assert.deepEqual(await runAnalyticsRetention(mock({data:{status:"finished",removed:2}},{data:{status:"finished",removed:4}})),{status:"finished",sessions:2,hits:4});
  assert.deepEqual(await runAnalyticsRetention(mock({data:{status:"finished",removed:2}},{error:{code:"57014"}})),{status:"failed",sessions:2,hits:0});
});

test("analytics SQL is isolated, deduplicates, aggregates KST data and cascades deletion", {
  skip: !process.env.TEST_PGLITE_MODULE,
}, async () => {
  const {PGlite}=await import(pathToFileURL(process.env.TEST_PGLITE_MODULE).href);
  const db=new PGlite();
  const owner="10000000-0000-4000-8000-000000000001", visitor="10000000-0000-4000-8000-000000000002";
  const event="10000000-0000-4000-8000-000000000003", draft="10000000-0000-4000-8000-000000000004";
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key,created_at timestamptz default now());
      create table public.account_withdrawals(user_id uuid,completed_at timestamptz);
      create function public.account_withdrawal_active(p_user uuid) returns boolean language sql as $$ select exists(select 1 from public.account_withdrawals where user_id=p_user) $$;
      create table public.profiles(id uuid primary key references auth.users on delete cascade,display_name text);
      create table public.events(id uuid primary key,owner_id uuid references profiles on delete cascade,title text,slug text,kind text,status text,created_at timestamptz default now(),published_at timestamptz,settings jsonb);
      create function public.is_published_event(p_event uuid) returns boolean language sql as $$ select exists(select 1 from public.events where id=p_event and status='published' and not public.account_withdrawal_active(owner_id)) $$;
      create table public.completed_templates(template_key text primary key,name text);
      create table public.smartstore_orders(user_id uuid,paid_at timestamptz,refunded_at timestamptz,snapshot jsonb);
      create table public.credit_ledger(action text,amount integer,created_at timestamptz);
      create table public.smartstore_api_usage(month_start date,calls integer);
      insert into auth.users(id) values ('${owner}');
      insert into profiles values ('${owner}','테스트 회원');
      insert into completed_templates values ('sample','샘플');
      insert into events values
        ('${event}','${owner}','발행','published','wedding','published',now(),now(),'{"completedTemplateKey":"sample"}'),
        ('${draft}','${owner}','임시','draft','wedding','draft',now(),null,'{}');
      insert into smartstore_orders values ('${owner}',now(),now(),'{"paidAmount":1000}');
      insert into credit_ledger values ('grant',2,now()),('spend',-1,now());
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/202612180001_admin_analytics.sql",import.meta.url),"utf8"));
    const query=async sql=>(await db.query(sql)).rows;
    assert.equal((await query("select started_at from analytics_settings"))[0].started_at,null);
    assert.equal((await query("select has_function_privilege('anon','public.record_analytics_signal(uuid,text,text,uuid,uuid)','execute') as allowed"))[0].allowed,false);
    assert.equal((await query("select has_function_privilege('authenticated','public.admin_analytics_report(date,date,text,text,text,text,text,integer)','execute') as allowed"))[0].allowed,false);
    assert.equal((await query("select has_function_privilege('service_role','public.admin_analytics_report(date,date,text,text,text,text,text,integer)','execute') as allowed"))[0].allowed,true);
    assert.equal((await query("select has_table_privilege('authenticated','analytics_invitation_hits','select') as allowed"))[0].allowed,false);
    assert.equal((await query("select count(*)::integer n from pg_class where relname in ('analytics_settings','analytics_site_sessions','analytics_invitation_hits','analytics_daily_archive') and relrowsecurity"))[0].n,4);
    assert.equal((await query("select has_function_privilege('authenticated','public.purge_analytics_raw(text)','execute') allowed"))[0].allowed,false);
    assert.equal((await query("select has_function_privilege('service_role','public.purge_analytics_raw(text)','execute') allowed"))[0].allowed,true);
    assert.equal((await query("select has_table_privilege('service_role','public.analytics_daily_archive','select') allowed"))[0].allowed,false);
    for(const action of ["visit","start","authenticated","complete"]){
      await query(`select record_analytics_signal('${visitor}','${action}','naver-blog',null,'${owner}')`);
    }
    await db.exec(`update smartstore_orders set paid_at=clock_timestamp(); update events set published_at=clock_timestamp() where id='${event}';`);
    for(const action of ["view","view","kakao","copy"]){
      await query(`select record_analytics_signal('${visitor}','${action}','direct','${event}',null)`);
    }
    await query(`select record_analytics_signal('${visitor}','view','direct','${draft}',null)`);
    assert.equal((await query("select count(*)::integer n from analytics_invitation_hits"))[0].n,3);
    const report=async search=>(await query(`select admin_analytics_report(null,(now() at time zone 'Asia/Seoul')::date,'','','','${search}','views',1) as report`))[0].report;
    const result=await report("");
    assert.equal(result.totals.visitors,1);assert.equal(result.totals.created,2);
    assert.equal(result.totals.sales,1000);assert.equal(result.totals.refundAmount,1000);
    assert.equal(result.totals.creditsGranted,2);assert.equal(result.totals.creditsUsed,1);
    assert.equal(result.invitations[0].views,1);assert.equal(result.invitations[0].visitors,1);
    assert.equal(result.invitations[0].kakao,1);assert.equal(result.invitations[0].copies,1);
    assert.equal(result.funnel.completed,1);
    assert.equal(result.funnel.paid,1);
    assert.equal(result.funnel.published,1);
    assert.equal((await report("임시")).invitationCount,0);

    // A 92-day-old visit cohort and its invitation hit history, plus a visit
    // on the still-retained boundary day. The report must survive compaction.
    const oldVisitor="10000000-0000-4000-8000-000000000005";
    const boundaryVisitor="10000000-0000-4000-8000-000000000006";
    const oldEvent="10000000-0000-4000-8000-000000000007";
    await db.exec(`
      insert into events values ('${oldEvent}','${owner}','과거','old','wedding','published',now()-interval '92 days',now()-interval '91 days','{}');
      insert into smartstore_orders values ('${owner}',now()-interval '92 days'+interval '1 hour',null,'{"paidAmount":2000}');
      insert into analytics_site_sessions(visitor_id,day,source,first_seen,started_at,authenticated_at,completed_at,user_id)
      values ('${oldVisitor}',((now()-interval '92 days') at time zone 'Asia/Seoul')::date,'smartstore',now()-interval '92 days',now()-interval '92 days',now()-interval '92 days',now()-interval '92 days','${owner}'),
      ('${boundaryVisitor}',(now() at time zone 'Asia/Seoul')::date-90,'direct',(((now() at time zone 'Asia/Seoul')::date-90)::timestamp at time zone 'Asia/Seoul'),null,null,null,null);
      insert into analytics_invitation_hits values
      ('${oldEvent}','${oldVisitor}','view',(((now() at time zone 'Asia/Seoul')::date-92)::timestamp at time zone 'Asia/Seoul')),
      ('${oldEvent}','${oldVisitor}','view',(((now() at time zone 'Asia/Seoul')::date-92)::timestamp at time zone 'Asia/Seoul')+interval '30 minutes'),
      ('${oldEvent}','${oldVisitor}','copy',(((now() at time zone 'Asia/Seoul')::date-92)::timestamp at time zone 'Asia/Seoul'));
    `);
    const beforeArchive=await report("");
    assert.equal(beforeArchive.totals.visitors,3);
    assert.equal(beforeArchive.funnel.paid,2);
    assert.equal(beforeArchive.funnel.published,2);
    assert.equal(beforeArchive.invitationHistory.reduce((n,r)=>n+r.views,0),3);
    await db.exec("alter table analytics_daily_archive add constraint fail_archive check(visits=0) not valid;");
    await assert.rejects(query("select purge_analytics_raw('sessions')"));
    assert.equal((await query("select count(*)::integer n from analytics_site_sessions"))[0].n,3);
    assert.equal((await query("select count(*)::integer n from analytics_invitation_hits"))[0].n,6);
    assert.equal((await query("select count(*)::integer n from analytics_daily_archive"))[0].n,0);
    await db.exec("alter table analytics_daily_archive drop constraint fail_archive;");
    const purge=async scope=>(await query(`select purge_analytics_raw('${scope}') result`))[0].result;
    assert.deepEqual(await purge("sessions"),{status:"finished",removed:1});
    await db.exec("alter table analytics_daily_archive add constraint fail_hits_archive check(views=0) not valid;");
    await assert.rejects(purge("hits"));
    assert.equal((await query("select count(*)::integer n from analytics_invitation_hits"))[0].n,6);
    assert.equal((await query("select count(*)::integer n from analytics_daily_archive where source is not null"))[0].n,1);
    await db.exec("alter table analytics_daily_archive drop constraint fail_hits_archive;");
    assert.deepEqual(await purge("hits"),{status:"finished",removed:3});
    assert.equal((await query(`select count(*)::integer n from analytics_site_sessions where visitor_id='${boundaryVisitor}'`))[0].n,1);
    const afterArchive=await report("");
    for(const key of ["totals","sources","funnel","invitationHistory"]) assert.deepEqual(afterArchive[key],beforeArchive[key],key);
    assert.equal(afterArchive.invitations.find(r=>r.id===oldEvent).views,0);
    assert.deepEqual(await purge("sessions"),{status:"finished",removed:0});
    assert.deepEqual(await purge("hits"),{status:"finished",removed:0});
    assert.deepEqual((await report("")).invitationHistory,afterArchive.invitationHistory);

    // An invitation deleted before 90 days leaves global totals only.
    await db.exec(`delete from events where id='${event}'`);
    assert.equal((await query("select count(*)::integer n from analytics_invitation_hits"))[0].n,0);
    assert.deepEqual((await report("")).invitationHistory,afterArchive.invitationHistory);
    assert.equal((await report("")).invitations.some(r=>r.id===event),false);
    assert.equal((await report("")).funnel.published,2);
    await db.exec(`insert into account_withdrawals values ('${owner}',now());`);
    await query(`select record_analytics_signal('${owner}','view','direct','${oldEvent}',null)`);
    assert.equal((await query("select count(*)::integer n from analytics_invitation_hits"))[0].n,0);
    assert.equal((await report("")).invitationCount,0);
    await db.exec(`delete from auth.users where id='${owner}';`);
    assert.equal((await query("select count(*)::integer n from analytics_invitation_hits"))[0].n,0);
    assert.equal((await query("select count(*)::integer n from analytics_site_sessions"))[0].n,1);
    assert.equal((await report("")).totals.visitors,3);
    assert.equal((await report("")).funnel.paid,2);
    assert.equal((await report("")).funnel.published,2);
    assert.equal((await query("select count(*)::integer n from analytics_daily_archive where source is not null"))[0].n,2);
    // Simulate a second independently consumed group for a closed day.
    await db.exec("insert into analytics_daily_archive(day,source,visits) select day,source,1 from analytics_daily_archive where source='smartstore';");
    const beforeCompact=await report("");
    assert.equal((await query("select count(*)::integer n from analytics_daily_archive where source='smartstore'"))[0].n,2);
    assert.deepEqual(await purge("hits"),{status:"finished",removed:0});
    assert.equal((await query("select count(*)::integer n from analytics_daily_archive where source='smartstore'"))[0].n,1);
    const afterCompact=await report("");
    for(const key of ["totals","sources","funnel","invitationHistory"]) assert.deepEqual(afterCompact[key],beforeCompact[key],key);
  } finally { await db.close(); }
});
