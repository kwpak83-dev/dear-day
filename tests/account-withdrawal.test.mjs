import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { processAccountWithdrawal, processNewAccountWithdrawal } from "../lib/account-withdrawal.js";

const engine = process.env.TEST_PGLITE_MODULE;
const withdrawalFixture = (owner, other, status) => `
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create table auth.users(id uuid primary key,email text,deleted_at timestamptz,banned_until timestamptz, raw_app_meta_data jsonb);
      create table auth.sessions(id uuid default gen_random_uuid(),user_id uuid);
      create table auth.refresh_tokens(id bigint generated always as identity,user_id text,session_id uuid);
      create table storage.objects(bucket_id text,name text,owner uuid,owner_id text);
      alter table storage.objects enable row level security;
      create table admin_users(user_id uuid,is_active boolean);
      create table naver_signup_settings(singleton boolean,enabled boolean);
      create table events(id uuid,owner_id uuid,status text,settings jsonb,cover_image_url text);
      alter table events enable row level security;
      create table invitation_upload_reservations(owner_id uuid,bucket text, storage_path text,status text);
      create table credit_grants(id uuid default gen_random_uuid(),user_id uuid,source text,quantity int,remaining int,created_at timestamptz default now(),expires_at timestamptz,refund_locked_at timestamptz,refund_lock_id uuid);
      create table credit_ledger(id uuid,grant_id uuid,user_id uuid,action text,amount int,created_at timestamptz);
      create table credit_admin_audit(id uuid,grant_id uuid,target_user_id uuid,action text,quantity int,created_at timestamptz);
      create table smartstore_orders(product_order_id text primary key,order_id text,channel_id text,snapshot jsonb,
        user_id uuid,candidate_user_id uuid,approved_user_id uuid,paid_at timestamptz,granted_at timestamptz,grant_id uuid,
        dispatch_status text,claim_status text,refund_claim_id text,refunded_at timestamptz,payable bool,
        recipient_key text,recipient_phone_key text,approved_recipient_key text,match_status text,auto_review_reason text);
      create table smartstore_review_applications(id uuid,product_order_id text,user_id uuid,status text,reviewed_at timestamptz,grant_id uuid);
      create table smartstore_review_evidence(id uuid, application_id uuid);
      create table smartstore_recipient_identities(user_id uuid);
      create table smartstore_recipient_history(user_id uuid);
      create table smartstore_purchase_intents(user_id uuid);
      create table smartstore_manual_checks(user_id uuid);
      create table inquiries(id uuid,user_id uuid,category text,title text,content text,status text,created_at timestamptz,attachments jsonb);
      create table inquiry_replies(inquiry_id uuid,admin_id uuid,created_at timestamptz,content text);
      create table user_consents(user_id uuid,created_at timestamptz,terms_version text,terms_agreed_at timestamptz,privacy_version text,privacy_agreed_at timestamptz);
      create table event_media(event_id uuid,storage_path text,gallery_thumbnail_path text);
      create table event_hosts(event_id uuid);
      create table event_locations(event_id uuid);
      create table event_sections(event_id uuid);
      create table event_contribution_accounts(event_id uuid);
      create table guestbook_entries(event_id uuid);
      create table rsvps(event_id uuid);
      create table invitation_posters(event_id uuid);
      create table invitation_storage_cleanup_jobs(owner_id uuid,event_id uuid,bucket text,storage_path text);
      create table invitation_deletion_jobs(event_id uuid);
      create table invitation_deletion_audit(owner_id uuid);
      create table gallery_storage_cleanup(owner_id uuid,storage_path text);
      create table invitation_storage_object_references(event_id uuid,bucket text,storage_path text);
      create table invitation_storage_objects(bucket text,storage_path text,state text default 'active', primary key(bucket,storage_path));
      create table template_assets(storage_bucket text,storage_path text);
      create table bgm_tracks(storage_bucket text,storage_path text);
      insert into auth.users values ('${owner}','naver-first@accounts.dear-day.com',null,null,null),('${other}','naver-other@accounts.dear-day.com',null,null,null);
      insert into events values ('${status}','${owner}','published','{}',null);
      insert into storage.objects values ('invitation-photos','${owner}/photo.webp','${owner}','${owner}');
      insert into smartstore_recipient_identities values ('${owner}'),('${other}');
      insert into smartstore_orders(product_order_id,paid_at,granted_at,user_id) values ('101',now(),now(),'${owner}'),('102',now(),null,null);
    `;

test("production withdrawal cleanup fixes preserve KST deletion history and permit scoped Cron expiry", { skip: !engine }, async () => {
  const { PGlite } = await import(pathToFileURL(engine).href);
  const db = new PGlite();
  const owner = randomUUID(), other = randomUUID(), event = randomUUID();
  const migration = name => readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");
  const read = async sql => (await db.query(sql)).rows;
  try {
    await db.exec(withdrawalFixture(owner,other,event));
    await db.exec(`
      create table events_recovery_backup_20260925(owner_id uuid);
      create table admin_invitation_access_logs(owner_id uuid);
      alter role service_role bypassrls;
      alter table gallery_storage_cleanup alter column owner_id type text using owner_id::text;
      alter table invitation_deletion_audit add event_id uuid, add recorded_at timestamptz not null default now(),
        add details text, add outcome text, add photo_cleanup_holds jsonb, add event_title text;
      alter table invitation_storage_cleanup_jobs add status text;
    `);
    await db.exec(await migration("202612140001_account_withdrawal.sql"));
    await db.exec(await migration("202612140003_account_withdrawal_gallery_owner.sql"));
    await db.exec(await migration("202612150002_withdrawal_anonymous_deletion_history.sql"));
    await db.query(`insert into invitation_deletion_audit(owner_id,event_id,details,outcome,photo_cleanup_holds,event_title,recorded_at)
      values ($1,$2,'Automatic 30-day DB deletion committed','completed','[{"path":"private/photo"},{"path":"private/held"}]','Private Title',now()),
        ($1,gen_random_uuid(),'Automatic 30-day deletion','failed','[]','Private Title',now()),
        ($1,gen_random_uuid(),'Automatic 30-day deletion','skipped','[]','Private Title',now()),
        ($1,$3,'Owner deletion committed','completed',null,'Another Title',now()),
        ($1,gen_random_uuid(),'Owner deletion committed','completed','[]','Expired Title',
          ((now() at time zone 'Asia/Seoul')::date-90+time '00:00') at time zone 'Asia/Seoul'),
        ($4,$2,'Owner deletion committed','completed','[]','Unrelated Title',now())`, [owner,event,randomUUID(),other]);
    await db.query("insert into invitation_storage_cleanup_jobs values($1,$2,'invitation-photos','private/photo','done'),($1,$2,'invitation-bgm','private/sound','done')",[owner,event]);
    await db.query("insert into account_withdrawals(user_id,status_key) values($1,$2)",[owner,randomUUID()]);
    const prepare = () => db.query("select prepare_account_withdrawal_auth_delete($1) as ready",[owner]);
    assert.equal((await prepare()).rows[0].ready,false);
    await db.exec("delete from events; delete from storage.objects");
    await db.query("insert into gallery_storage_cleanup values ($1,'target.jpg'),($2,'other.jpg')", [owner,other]);
    await assert.rejects(prepare(), {code:"42883"});
    assert.equal((await read("select count(*)::int as n from anonymous_invitation_deletion_history"))[0].n,0);
    const definition = async () => (await read("select pg_get_functiondef('public.prepare_account_withdrawal_auth_delete(uuid)'::regprocedure) as ddl"))[0].ddl;
    const beforeFix = await definition();

    await db.query(`insert into account_withdrawal_requests(user_id,state_hash,expires_at)
      values ($1,'expired',now()-interval '1 minute'),($2,'active',now()+interval '1 minute')`, [owner,other]);
    const purgeRequests = () => db.exec("delete from account_withdrawal_requests where expires_at <= now()");
    await db.exec("set role service_role");
    await assert.rejects(purgeRequests(), {code:"42501"});
    await db.exec("reset role");
    await db.exec(await migration("202612160001_account_withdrawal_cleanup_fixes.sql"));
    assert.equal(await definition(),beforeFix.replace(
      "delete from public.gallery_storage_cleanup where owner_id=p_user;",
      "delete from public.gallery_storage_cleanup where owner_id=p_user::text;",
    ));
    await db.exec("set role service_role");
    await purgeRequests();
    await assert.rejects(db.query("select state_hash from account_withdrawal_requests"), {code:"42501"});
    await db.exec("reset role");
    assert.deepEqual(await read("select state_hash from account_withdrawal_requests"),[{state_hash:"active"}]);

    assert.equal((await prepare()).rows[0].ready,true);
    assert.equal((await prepare()).rows[0].ready,true);
    assert.deepEqual(await read("select owner_id,storage_path from gallery_storage_cleanup"),[{owner_id:other,storage_path:"other.jpg"}]);
    assert.deepEqual(await read(`select deletion_kind,completed_count,failed_count,skipped_count,photo_target_count,photo_completed_count,photo_unknown_count
      from anonymous_invitation_deletion_history order by deletion_kind`),[
      {deletion_kind:"automatic",completed_count:1,failed_count:1,skipped_count:1,photo_target_count:2,photo_completed_count:1,photo_unknown_count:0},
      {deletion_kind:"manual",completed_count:1,failed_count:0,skipped_count:0,photo_target_count:0,photo_completed_count:0,photo_unknown_count:1},
    ]);
    assert.deepEqual(await read("select owner_id from invitation_deletion_audit"),[{owner_id:other}]);
    const archived=await read("select * from anonymous_invitation_deletion_history");
    assert.deepEqual(Object.keys(archived[0]).sort(),["completed_count","deleted_on_kst","deletion_kind","failed_count","photo_completed_count","photo_target_count","photo_unknown_count","skipped_count"]);
    assert.deepEqual(await read("select deletion_kind from admin_anonymous_invitation_deletion_history"),[{deletion_kind:"automatic"}]);
    await db.exec(`insert into anonymous_invitation_deletion_history
      values ((now() at time zone 'Asia/Seoul')::date-90,'automatic',3,0,0,0,0,0),
      ((now() at time zone 'Asia/Seoul')::date-89,'automatic',3,0,0,0,0,0)`);
    assert.equal((await read("select count(*)::int as count from admin_anonymous_invitation_deletion_history"))[0].count,2);
    await db.exec("set role service_role; select purge_anonymous_invitation_deletion_history(); reset role;");
    assert.equal((await read("select count(*)::int as count from anonymous_invitation_deletion_history"))[0].count,3);
    assert.equal((await read("select has_table_privilege('authenticated','anonymous_invitation_deletion_history','select') as allowed"))[0].allowed,false);
  } finally { await db.close(); }
});

test("withdrawal binds OAuth identity and preserves order facts before account deletion", { skip: !engine }, async () => {
  const { PGlite } = await import(pathToFileURL(engine).href);
  const db = new PGlite();
  const owner = "12345678-0000-4000-8000-000000000001";
  const other = "12345678-0000-4000-8000-000000000002";
  const status = "12345678-0000-4000-8000-000000000003";
  try {
    await db.exec(withdrawalFixture(owner,other,status));
    await db.exec(await readFile(new URL("../supabase/migrations/202612140001_account_withdrawal.sql", import.meta.url), "utf8"));
    const get = async (sql, params = []) => Object.values((await db.query(sql,params)).rows[0])[0];
    assert.equal(await get("select open_account_withdrawal($1,'request')", [owner]), true);
    const confirm = (email, allowed = []) => get("select confirm_account_withdrawal('request',$1,$2,$3)", [email,allowed,status]);
    assert.equal(await confirm("naver-other@accounts.dear-day.com"), null);
    assert.equal(await confirm("naver-first@accounts.dear-day.com", [owner]), null);
    assert.equal(await get("select status from events"), "published");
    assert.equal(await confirm("naver-first@accounts.dear-day.com"), owner);
    assert.equal(await confirm("naver-first@accounts.dear-day.com"), null);
    assert.equal(await get("select status from events"), "draft");
    assert.equal(await get("select user_id from smartstore_recipient_identities"), other);
    assert.equal(await get("select previously_granted from account_withdrawal_orders where product_order_id='101'"), true);
    assert.equal(await get("select count(*)::int from account_withdrawal_orders where product_order_id='102'"), 0);
    assert.equal(await get("select count(*)::int from account_withdrawal_records where kind='order'"), 1);
    assert.equal(await get("select has_table_privilege('authenticated','account_withdrawal_records','select')"), false);
    await assert.rejects(db.query("insert into credit_grants(user_id) values ($1)",[owner]), /ACCOUNT_WITHDRAWING/);
    await assert.rejects(db.query("insert into auth.sessions(user_id) values ($1)",[owner]), /ACCOUNT_WITHDRAWING/);
    await assert.rejects(db.query("insert into rsvps(event_id) values ($1)",[status]), /ACCOUNT_WITHDRAWING/);
    await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values ('invitation-bgm',$1)",[owner+"/late.mp3"]), /ACCOUNT_WITHDRAWING/);
    await db.query("insert into credit_grants(user_id) values ($1)",[other]);
    const file = owner + "/photo.webp";
    const fileAction = () => get("select account_withdrawal_file_action($1,'invitation-photos',$2)", [owner,file]);
    assert.equal(await fileAction(), "wait");
    await db.exec("delete from events");
    await db.query("insert into event_media(storage_path) values($1)",[file]);
    assert.equal(await fileAction(), "shared");
    await db.exec("delete from event_media");
    assert.equal(await fileAction(), "remove");
    await assert.rejects(db.query("select finish_account_withdrawal_file($1,'invitation-photos',$2,true)",[owner,file]), /WITHDRAWAL_OBJECT_PRESENT/);
    await db.exec("delete from storage.objects");
    await db.query("select finish_account_withdrawal_file($1,'invitation-photos',$2,true)",[owner,file]);
    assert.equal(await get("select count(*)::int from account_withdrawal_files"),0);
    await db.query("update smartstore_orders set paid_at=now()-interval '10 minutes', snapshot=$1 where product_order_id='101'",
      [{quantity:1,paidAmount:1000}]);
    const refund = () => get("select record_withdrawn_order_refund('101',$1,now())->>'status'",[{
      state:"full_return", initialQuantity:1, initialAmount:1000, claimId:"900", completedAt:new Date(Date.now()-1000).toISOString(),
    }]);
    assert.equal(await refund(),"withdrawn_refund_recorded");
    assert.equal(await refund(),"already_refunded");
  } finally { await db.close(); }
});

test("withdrawal completes with published invitations and production gallery owner types", { skip: !engine }, async () => {
  const { PGlite } = await import(pathToFileURL(engine).href);
  const db = new PGlite();
  const owner = randomUUID();
  const other = randomUUID();
  const event = randomUUID();
  const otherEvent = randomUUID();
  const key = randomUUID();
  const migration = name => readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");
  try {
    await db.exec(withdrawalFixture(owner, other, event));
    await db.exec(`
      alter table gallery_storage_cleanup alter column owner_id type text using owner_id::text,
        alter column owner_id set not null, add primary key (storage_path),
        add column created_at timestamptz not null default now();
    `);
    await db.exec(await migration("202612140001_account_withdrawal.sql"));
    const retention = await migration("202611090024_retention_creation_cohort.sql");
    const deletion = await migration("202611290001_event_photo_cleanup.sql");
    await db.exec(`
      create table events_recovery_backup_20260925(owner_id uuid);
      create table admin_invitation_access_logs(owner_id uuid);
      alter table events add primary key (id);
      alter table event_media add foreign key(event_id) references events(id) on delete cascade;
      alter table credit_ledger add column event_id uuid references events(id) on delete set null,
        add foreign key(user_id) references auth.users(id) on delete cascade;
      alter table events add column retention_v2 boolean default false,
        add column retention_delete_eligible boolean default false, add column published_at timestamptz,
        add column starts_at timestamptz, add column service_expires_at timestamptz,
        add column updated_at timestamptz default now(), add column kind text default 'wedding';
      alter table invitation_deletion_audit add column event_id uuid, add column outcome text, add column details text,
        add column storage_cleanup_eligible boolean, add column event_kind text, add column source_status text,
        add column photo_cleanup_holds jsonb;
      create function auth.role() returns text language sql as $$
        select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'service_role')
      $$;
      create function public.queue_deleted_invitation_photos(uuid,uuid,jsonb,text,jsonb,boolean)
        returns jsonb language sql as $$ select '{"queued":0,"holds":[]}'::jsonb $$;
      create function public.invitation_public_at(text,boolean,timestamptz,timestamptz,timestamptz)
        returns boolean language sql as $$ select $1 = 'published' $$;
      create policy "published events are public" on events for select using (status = 'published');
      grant select on events to anon, authenticated, service_role;
      insert into events(id,owner_id,status,starts_at) values ('${otherEvent}','${other}','published',now()+interval '7 days');
      update events set starts_at=now()+interval '7 days' where id='${event}';
      ${retention.match(/create or replace function public\.enforce_event_start_edit_lock\(\)[\s\S]+?\$lock\$;/i)[0]}
      create trigger enforce_event_start_edit_lock before update on events
        for each row execute function public.enforce_event_start_edit_lock();
      ${deletion.match(/CREATE OR REPLACE FUNCTION public\.delete_invitation_and_queue_storage\([\s\S]+?\$delete\$;/)[0]}
    `);
    await assert.rejects(db.query("update events set status='draft' where id=$1", [event]), /EVENT_PUBLICATION_CANNOT_BE_RESET/);
    await db.exec(await migration("202612140002_account_withdrawal_public_visibility.sql"));
    const ids = async (role, table) => (await db.exec(
      `set role ${role}; select id from ${table} order by id; reset role;`
    ))[1].rows.map(row => row.id);
    assert.deepEqual(await ids("anon", "events"), [event, otherEvent].sort());
    assert.deepEqual(await ids("service_role", "public_invitation_events"), [event, otherEvent].sort());
    assert.deepEqual((await db.query("select open_account_withdrawal($1,'visibility') as opened", [owner])).rows, [{opened:true}]);
    const confirm = () => db.query(
      "select confirm_account_withdrawal('visibility','naver-first@accounts.dear-day.com','{}',$1) as member", [key]
    );
    const photo = owner + "/photo.webp";
    const thumbnail = owner + "/thumb.webp";
    const queued = owner + "/queued.webp";
    const otherPhoto = other + "/photo.webp";
    await db.query("insert into event_media values ($1,$2,$3)", [event,photo,thumbnail]);
    await db.query("insert into storage.objects values ('invitation-photos',$1,$2,$2::uuid::text)", [thumbnail,owner]);
    await db.query("insert into gallery_storage_cleanup(storage_path,owner_id) values ($1,$2),($3,$4)",
      [queued,owner,otherPhoto,other]);
    await db.query("insert into credit_ledger(id,user_id,event_id,action,amount) values ($1,$2,$3,'consume',-1)",
      [randomUUID(),owner,event]);
    await assert.rejects(confirm(), { code:"42883" });
    assert.deepEqual((await db.query("select count(*)::int as count from account_withdrawal_requests")).rows, [{count:1}]);
    const beforeCleanup = (await db.query("select pg_get_functiondef('public.prepare_account_withdrawal_auth_delete(uuid)'::regprocedure) as ddl")).rows[0].ddl;
    await db.exec(await migration("202612140003_account_withdrawal_gallery_owner.sql"));
    const afterCleanup = (await db.query("select pg_get_functiondef('public.prepare_account_withdrawal_auth_delete(uuid)'::regprocedure) as ddl")).rows[0].ddl;
    assert.equal(afterCleanup, beforeCleanup.replace("from public.gallery_storage_cleanup where owner_id=p_user;",
      "from public.gallery_storage_cleanup where owner_id=p_user::text;"));
    assert.deepEqual((await confirm()).rows, [{member:owner}]);
    assert.deepEqual((await db.query("select status from events where id=$1", [event])).rows, [{status:"published"}]);
    assert.deepEqual(await ids("anon", "events"), [otherEvent]);
    assert.deepEqual(await ids("authenticated", "events"), [otherEvent]);
    assert.deepEqual(await ids("service_role", "public_invitation_events"), [otherEvent]);
    assert.deepEqual((await db.query("select is_published_event($1) as visible", [event])).rows, [{visible:false}]);
    assert.deepEqual((await db.query("select is_published_event($1) as visible", [otherEvent])).rows, [{visible:true}]);
    const deleteInvitation = () => db.query(
      "select delete_withdrawn_invitation(id,owner_id,updated_at) as deleted from events where id=$1", [event]
    );
    await assert.rejects(deleteInvitation(), /ACCOUNT_WITHDRAWING/);
    await db.exec(await migration("202612140005_account_withdrawal_cleanup_guard.sql"));
    assert.deepEqual((await db.query(
      "select has_function_privilege('authenticated','public.delete_withdrawn_invitation(uuid,uuid,timestamptz)','execute') as allowed"
    )).rows, [{allowed:false}]);
    await db.exec("set request.jwt.claim.role='authenticated'");
    await assert.rejects(deleteInvitation(), {code:"42501"});
    await db.exec("reset request.jwt.claim.role");
    await assert.rejects(db.query("update credit_ledger set event_id=null where user_id=$1", [owner]), /ACCOUNT_WITHDRAWING/);
    await assert.rejects(db.query("update events set settings='{}' where id=$1", [event]), /ACCOUNT_WITHDRAWING/);
    await assert.rejects(db.query("insert into auth.sessions(user_id) values($1)", [owner]), /ACCOUNT_WITHDRAWING/);
    await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values('invitation-photos',$1)", [owner+"/late.webp"]), /ACCOUNT_WITHDRAWING/);
    assert.ok((await deleteInvitation()).rows[0].deleted);
    assert.deepEqual((await db.query("select event_id,action,amount from credit_ledger")).rows,
      [{event_id:null,action:"consume",amount:-1}]);
    assert.deepEqual((await db.query("select id from events")).rows, [{id:otherEvent}]);
    assert.deepEqual((await db.query("select path from account_withdrawal_files order by path")).rows.map(row => row.path),
      [photo,queued,thumbnail]);
    for (const path of [photo,queued,thumbnail]) {
      assert.deepEqual((await db.query("select account_withdrawal_file_action($1,'invitation-photos',$2) as action", [owner,path])).rows,
        [{action:"remove"}]);
      await db.query("delete from storage.objects where bucket_id='invitation-photos' and name=$1", [path]);
      await db.query("select finish_account_withdrawal_file($1,'invitation-photos',$2,true)", [owner,path]);
    }
    assert.deepEqual((await db.query("select prepare_account_withdrawal_auth_delete($1) as ready", [owner])).rows, [{ready:true}]);
    assert.deepEqual((await db.query("select storage_path from gallery_storage_cleanup")).rows, [{storage_path:otherPhoto}]);
    // Simulate the Storage and Auth APIs' database effects in isolated PostgreSQL.
    await db.query("delete from auth.users where id=$1", [owner]);
    await db.query("update account_withdrawals set completed_at=now() where user_id=$1", [owner]);
    assert.deepEqual((await db.query("select id from auth.users")).rows, [{id:other}]);
    assert.deepEqual((await db.query("select count(*)::int as count from credit_ledger")).rows, [{count:0}]);
    assert.deepEqual((await db.query("select completed_at is not null as complete from account_withdrawals")).rows, [{complete:true}]);
  } finally { await db.close(); }
});

test("withdrawal bans stay active and Auth member timestamps remain finite", { skip: !engine }, async () => {
  const { PGlite } = await import(pathToFileURL(engine).href);
  const db = new PGlite();
  const pending = randomUUID(), normal = randomUUID(), next = randomUUID();
  const migration = name => readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");
  try {
    await db.exec(withdrawalFixture(pending, normal, randomUUID()));
    await db.exec(`
      alter table gallery_storage_cleanup alter column owner_id type text using owner_id::text;
      alter table events add column retention_v2 boolean default false,
        add column starts_at timestamptz, add column service_expires_at timestamptz;
      create function public.invitation_public_at(text,boolean,timestamptz,timestamptz,timestamptz)
        returns boolean language sql as $$ select $1 = 'published' $$;
    `);
    for (const name of [
      "202612140001_account_withdrawal.sql",
      "202612140002_account_withdrawal_public_visibility.sql",
      "202612140003_account_withdrawal_gallery_owner.sql",
    ]) await db.exec(await migration(name));

    await db.query("update auth.users set banned_until='infinity' where id=$1", [pending]);
    await db.query("insert into account_withdrawals(user_id,status_key) values ($1,$2)", [pending,randomUUID()]);
    await db.query("insert into auth.users(id,email) values ($1,'naver-next@accounts.dear-day.com')", [next]);
    const readBan = async id => (await db.query(
      "select banned_until::text as timestamp, isfinite(banned_until) as finite, banned_until > now() as banned from auth.users where id=$1",
      [id]
    )).rows[0];
    assert.deepEqual(await readBan(pending), {timestamp:"infinity",finite:false,banned:true});
    const normalBefore = (await db.query("select to_jsonb(u) as profile from auth.users u where id=$1", [normal])).rows;
    await db.exec(await migration("202612140004_account_withdrawal_finite_ban.sql"));
    assert.deepEqual((await db.query("select to_jsonb(u) as profile from auth.users u where id=$1", [normal])).rows, normalBefore);
    assert.deepEqual((await db.query("select open_account_withdrawal($1,'finite-ban') as opened", [next])).rows, [{opened:true}]);
    assert.deepEqual((await db.query(
      "select confirm_account_withdrawal('finite-ban','naver-next@accounts.dear-day.com','{}',$1) as member", [randomUUID()]
    )).rows, [{member:next}]);
    for (const id of [pending,next]) {
      const ban = await readBan(id);
      assert.equal(ban.finite, true);
      assert.equal(ban.banned, true);
      assert.match(ban.timestamp, /^2099-12-31/);
      await assert.rejects(db.query("insert into auth.sessions(user_id) values ($1)", [id]), /ACCOUNT_WITHDRAWING/);
    }
    assert.deepEqual((await db.query(
      "select count(*)::int as users, bool_and(coalesce(isfinite(banned_until),true)) as all_timestamps_readable from auth.users"
    )).rows, [{users:3,all_timestamps_readable:true}]);
    await db.query("insert into auth.sessions(user_id) values ($1)", [normal]);
  } finally { await db.close(); }
});

test("worker leaves failed operations pending and retries without reporting completion early", async () => {
  const job={user_id:"fixture",status_key:"fixture-status"};
  const settled=[];
  let files=[{bucket:"invitation-photos",path:"fixture/photo.webp"}];
  let failStorage=true, failAuth=true, deleteAttempts=0, removeAttempts=0;
  const db={
    from(table) {
      let update;
      const chain={
        select(){return chain;}, is(){return chain;}, or(){return chain;}, order(){return chain;}, limit(){return chain;},
        eq(){return chain;}, update(fields){update=fields;return chain;},
        then(resolve) {
          if (update) settled.push(update);
          resolve({data: table==="account_withdrawals" ? [job] : table==="account_withdrawal_files" ? files : []});
        },
      };
      return chain;
    },
    rpc:async name=>{
      if(name==="account_withdrawal_file_action")return {data:"remove"};
      if(name==="finish_account_withdrawal_file"){files=[];return {data:null};}
      assert.equal(name,"prepare_account_withdrawal_auth_delete");
      return {data:true};
    },
    storage:{from:()=>({remove:async()=>{removeAttempts++; return {error:failStorage ? Error("offline") : null};}})},
    auth:{admin:{deleteUser:async()=>{deleteAttempts++;return {error:failAuth ? Error("offline") : null};}}},
  };
  assert.equal((await processAccountWithdrawal(db)).pending,true);
  assert.equal(deleteAttempts,0);
  assert.equal(settled.at(-1).last_error,"STORAGE_CLEANUP_FAILED");
  failStorage=false;
  assert.equal((await processAccountWithdrawal(db)).complete,undefined);
  assert.equal(removeAttempts,2);
  assert.equal((await processAccountWithdrawal(db)).pending,true);
  assert.equal(settled.at(-1).last_error,"AUTH_CLEANUP_FAILED");
  failAuth=false;
  assert.equal((await processAccountWithdrawal(db)).complete,true);
  assert.equal(deleteAttempts,2);
  assert.equal(settled.filter(fields=>fields.completed_at).length,1);
});

test("immediate cleanup targets the accepted member, shares the Cron lease and completes all batches", async () => {
  const job = { user_id: "accepted", status_key: "key" };
  const calls = [];
  let lease = null, completed = false, events = [{ id: "event", updated_at: "saved" }];
  let files = [{ bucket: "invitation-photos", path: "accepted/photo.webp" }];
  let unlock;
  const eventPaused = new Promise(resolve => { unlock = resolve; });
  let eventStarted;
  const eventReached = new Promise(resolve => { eventStarted = resolve; });
  const db = {
    from(table) {
      let update;
      const chain = {
        select: () => chain, is: () => chain, or: () => chain, order: () => chain, limit: () => chain,
        eq(field, value) {
          if (field === "user_id" || field === "owner_id") assert.equal(value, job.user_id);
          return chain;
        },
        update(fields) { update = fields; return chain; },
        then(resolve) {
          let data = [];
          if (table === "events") data = events;
          if (table === "account_withdrawal_files") data = files;
          if (table === "account_withdrawals") {
            if (update) {
              lease = update.lease_until;
              completed ||= Boolean(update.completed_at);
              data = [job];
            } else if (!lease && !completed) data = [job];
          }
          resolve({ data });
        },
      };
      return chain;
    },
    async rpc(name) {
      calls.push(name);
      if (name === "delete_withdrawn_invitation") {
        eventStarted();
        await eventPaused;
        events = [];
        return { data: true };
      }
      if (name === "account_withdrawal_file_action") return { data: "remove" };
      if (name === "finish_account_withdrawal_file") files = [];
      return { data: true };
    },
    storage: { from: () => ({ remove: async () => { calls.push("storage.remove"); return {}; } }) },
    auth: { admin: { deleteUser: async id => { assert.equal(id, job.user_id); calls.push("auth.deleteUser"); return {}; } } },
  };

  await processNewAccountWithdrawal(db, job.user_id, 0);
  assert.deepEqual(calls, []);
  const immediate = processNewAccountWithdrawal(db, job.user_id);
  await eventReached;
  try {
    assert.deepEqual(await processAccountWithdrawal(db), { processed: false });
  } finally {
    unlock();
  }
  await immediate;
  assert.equal(completed, true);
  assert.deepEqual(calls, ["delete_withdrawn_invitation", "account_withdrawal_file_action", "storage.remove",
    "finish_account_withdrawal_file", "prepare_account_withdrawal_auth_delete", "auth.deleteUser"]);
});

const postgresImage = process.env.TEST_POSTGRES_IMAGE;
test("independent PostgreSQL sessions arbitrate account withdrawal before row locks", {
  skip: !postgresImage, timeout: 120000,
}, async () => {
  const container = "dd-withdrawal-" + randomUUID();
  const owner = randomUUID(), other = randomUUID(), status = randomUUID(), otherStatus = randomUUID();
  const fixture = withdrawalFixture(owner, other, status);
  const invoke = (args, input) => execFileSync("docker", args, {
    input, encoding: "utf8", timeout: 15000, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  });
  const args = ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-X", "-v", "ON_ERROR_STOP=1", "-Atq"];
  const sql = source => invoke(args, source).trim();
  const peers = new Set();
  function session(label, source, hold = false) {
    const child = spawn("docker", args, { windowsHide: true });
    peers.add(child);
    let output = "", errors = "";
    child.stdout.on("data", chunk => { output += chunk; });
    child.stderr.on("data", chunk => { errors += chunk; });
    child.stdin.on("error", () => {});
    const result = new Promise(resolve => child.on("close", code => {
      peers.delete(child);
      resolve({ code, output, errors });
    }));
    const begin = `set application_name='${label}'; set statement_timeout='8s'; begin; ${source}\n\\echo FIXTURE_READY\n`;
    if (hold) child.stdin.write(begin);
    else child.stdin.end(begin + "commit;\n");
    return { output: () => output, commit: () => child.stdin.end("commit;\n"), result };
  }
  async function until(check) {
    for (let i = 0; i < 50; i++) {
      if (check()) return;
      await pause(60);
    }
    assert.fail("Expected database lock or session marker was not observed");
  }
  const blocked = label => sql(`select count(*) from pg_stat_activity where application_name='${label}' and wait_event_type='Lock';`) === "1";
  const confirm = (member = "first", key = status) =>
    `select confirm_account_withdrawal('req-${member}','naver-${member}@accounts.dear-day.com','{}','${key}');`;
  function reset() {
    sql(`truncate account_withdrawal_files,account_withdrawal_orders,account_withdrawal_records,account_withdrawals,account_withdrawal_requests;
      truncate credit_grants,credit_ledger,storage.objects,auth.sessions,auth.refresh_tokens,invitation_storage_object_references,smartstore_recipient_identities;
      insert into smartstore_recipient_identities values ('${owner}'),('${other}');
      update auth.users set banned_until=null,raw_app_meta_data=null;
      update events set status='published';
      update smartstore_orders set candidate_user_id=user_id,payable=true,match_status='candidate',auto_review_reason=null,refunded_at=null;
      select open_account_withdrawal('${owner}','req-first');
      select open_account_withdrawal('${other}','req-other');`);
  }
  try {
    invoke(["run","-d","--rm","--network","none","--name",container,"--user","postgres","--entrypoint","bash",postgresImage,
      "-c","initdb -D /tmp/withdrawal-pg -U postgres -A trust --no-locale -E UTF8 && exec postgres -D /tmp/withdrawal-pg -h 127.0.0.1"]);
    await until(() => { try { return sql("select 1") === "1"; } catch { return false; } });
    sql(fixture);
    // Model the pre-write lock order of the production RPCs. The existing
    // standalone Smartstore suite separately runs the real RPC bodies.
    for (const [rpc, beforeWrite, write] of [
      ["smartstore_grant_recipient_order","perform pg_advisory_xact_lock(721381,3);",
        `insert into credit_grants(user_id,source) values ('${owner}','smartstore');`],
      ["smartstore_grant_order_internal","perform pg_advisory_xact_lock(hashtextextended('${owner}',8675309));",
        `insert into credit_grants(user_id,source) values ('${owner}','smartstore');`],
      ["smartstore_review_decide","perform pg_advisory_xact_lock(hashtextextended('${owner}',8675309));",
        `insert into credit_grants(user_id,source) values ('${owner}','promotion');`],
      ["smartstore_manage_refund","perform pg_advisory_xact_lock(hashtextextended('${owner}',8675309));",
        "update smartstore_orders set refunded_at=now() where product_order_id='101';"],
    ]) {
      sql(`create function public.${rpc}() returns void language plpgsql as $$
begin
 perform 1 from smartstore_orders where product_order_id='101' for update;
 ${beforeWrite}
 ${write}
end $$;`);
    }
    sql(`create function public.credit_publish_invitation() returns void language plpgsql as $$
begin
 perform 1 from events where id='${status}' for update;
 perform pg_advisory_xact_lock(hashtextextended('${owner}',8675309));
 update events set status='published' where id='${status}';
end $$;`);
    sql(await readFile(new URL("../supabase/migrations/202612140001_account_withdrawal.sql", import.meta.url), "utf8"));
    assert.match(sql("select pg_get_functiondef('smartstore_manage_refund()'::regprocedure)"), /begin\s+PERFORM pg_advisory_xact_lock_shared\(721381,4\)/i);

    const cases = [
      ["recipient", "select smartstore_grant_recipient_order();", true],
      ["manual", "select smartstore_grant_order_internal();", true],
      ["refund", "select smartstore_manage_refund();", false],
      ["save", `update events set settings='{}' where id='${status}';`, true],
      ["publish", "select credit_publish_invitation();", true],
      ["upload", `insert into storage.objects(bucket_id,name) values ('invitation-photos','${owner}/fixture.webp');`, true],
      ["copy-reference", `insert into invitation_storage_object_references(event_id,bucket,storage_path)
        values ('${status}','invitation-photos','${owner}/copy.webp');`, true],
      ["review", "select smartstore_review_decide();", true],
    ];
    for (const [tag, write, rejected] of cases) {
      for (const withdrawalFirst of [false,true]) {
        reset();
        const first = session("first", withdrawalFirst ? confirm() : write, true);
        await until(() => first.output().includes("FIXTURE_READY"));
        const second = session("second", withdrawalFirst ? write : confirm());
        await until(() => blocked("second"));
        first.commit();
        const [a,b] = await Promise.all([first.result,second.result]);
        assert.equal(a.code,0,tag + a.errors);
        if (withdrawalFirst && rejected) assert.match(b.errors,/ACCOUNT_WITHDRAWING/,tag);
        else assert.equal(b.code,0,tag + b.errors);
        assert.equal(sql(`select count(*) from account_withdrawals where user_id='${owner}'`),"1");
        assert.equal(sql(`select count(*) from smartstore_recipient_identities where user_id='${other}'`),"1");
        assert.equal(sql("select count(*) from account_withdrawal_records where kind='order'"),"1");
        assert.equal(sql("select count(*) from account_withdrawal_requests where state_hash='req-first'"),"0");
        if (tag === "refund") assert.equal(sql("select refunded_at is not null from smartstore_orders where product_order_id='101'"),"t");
        if (withdrawalFirst && rejected && ["recipient","manual","review"].includes(tag))
          assert.equal(sql("select count(*) from credit_grants"),"0");
        console.log(`withdrawal contention: ${tag}, ${withdrawalFirst ? "withdrawal" : "work"} first`);
      }
    }
    reset();
    sql(`insert into smartstore_orders(product_order_id,paid_at,granted_at,user_id) values ('103',now(),now(),'${other}');`);
    const first = session("first", confirm(), true);
    await until(() => first.output().includes("FIXTURE_READY"));
    const duplicate = session("second", confirm());
    const unrelated = session("third", confirm("other",otherStatus));
    await until(() => blocked("second") && blocked("third"));
    first.commit();
    for (const run of [first,duplicate,unrelated]) assert.equal((await run.result).code,0);
    assert.equal(sql("select count(*) from account_withdrawals"),"2");
    assert.equal(sql("select count(*) from account_withdrawal_records where kind='order'"),"2");
    assert.equal(sql("select count(*) from account_withdrawal_orders where product_order_id='102'"),"0");

    reset();
    const native = session("first", `insert into auth.sessions(user_id) values ('${owner}');`, true);
    await until(() => native.output().includes("FIXTURE_READY"));
    const contention = await session("second", confirm()).result;
    assert.match(contention.errors,/could not obtain lock/);
    assert.equal(sql("select count(*) from account_withdrawal_requests where state_hash='req-first'"),"1");
    assert.equal(sql("select count(*) from account_withdrawal_records"),"0");
    native.commit();
    assert.equal((await native.result).code,0);
    const retry = session("first", confirm(), true);
    await until(() => retry.output().includes("FIXTURE_READY"));
    assert.match((await session("second", `insert into auth.refresh_tokens(user_id) values ('${owner}');`).result).errors,/could not obtain lock/);
    retry.commit();
    assert.equal((await retry.result).code,0);
    assert.equal(sql("select count(*) from auth.sessions"),"0");
    assert.match((await session("second", `insert into auth.sessions(user_id) values ('${owner}');`).result).errors,/ACCOUNT_WITHDRAWING/);

    reset();
    sql("alter table account_withdrawal_records add constraint fixture_failure check (false) not valid");
    assert.match((await session("failure", confirm()).result).errors,/fixture_failure/);
    assert.equal(sql("select count(*) from account_withdrawal_requests where state_hash='req-first'"),"1");
    assert.equal(sql("select count(*) from account_withdrawals"),"0");
    assert.equal(sql("select count(*) from account_withdrawal_records"),"0");
    assert.equal(sql(`select status from events where id='${status}'`),"published");
    sql("alter table account_withdrawal_records drop constraint fixture_failure");
    assert.equal((await session("retry", confirm()).result).code,0);
  } finally {
    for (const child of peers) child.kill();
    try { invoke(["stop",container]); } catch {}
  }
});
