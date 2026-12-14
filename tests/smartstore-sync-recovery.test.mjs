import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import test from "node:test";

const pglite = process.env.TEST_PGLITE_MODULE;

test("manual sync covers three overlapping windows or checkpoints only completed work", async () => {
  const source = await readFile(new URL("../lib/smartstore/orders.js", import.meta.url), "utf8");
  const moduleUrl = name => new URL("../lib/smartstore/" + name + ".js", import.meta.url).href;
  const now = Date.parse("2026-12-13T13:35:30.806Z");
  const day = 86400000, overlap = 120000;
  const cursor = Date.parse("2026-12-11T07:24:42.224Z");
  const windows = [], finished = [];
  let failure, calls = 0;
  const mocks = {
    withCommerceBudget: (_db, priority, execute) => {
      assert.equal(priority, false);
      return execute();
    },
    changedOrders: async (from, to) => {
      windows.push([from, to]);
      if (++calls === 2 && failure) throw Error(failure);
      return new Map();
    },
    orderDetails: async () => [],
  };
  globalThis.smartstoreSyncFixture = mocks;
  const originalFlag = process.env.SMARTSTORE_SYNC_ENABLED;
  process.env.SMARTSTORE_SYNC_ENABLED = "true";
  try {
    const code = source.replace(/^import \{ changedOrders[^\n]+\n/m,
      "const { changedOrders, orderDetails, withCommerceBudget } = globalThis.smartstoreSyncFixture;\n")
      .replaceAll(/from "\.\/(dispatch|recipient|audience)\.js"/g, (_, name) => `from "${moduleUrl(name)}"`);
    const { syncOrders } = await import("data:text/javascript," + encodeURIComponent(code));
    const db = {
      from: () => ({ select: () => ({ eq: async () => ({ data: [{ channel_id: "300" }] }) }) }),
      rpc: async (name, args) => {
        if (name === "smartstore_begin_manual_sync") return { data: {
          cursor: new Date(cursor).toISOString(), startedAt: new Date(now).toISOString(),
        } };
        assert.equal(name, "smartstore_finish_sync");
        finished.push(args.p_cursor);
        return {};
      },
    };
    const firstEnd = cursor - overlap + day;
    const secondEnd = firstEnd - overlap + day;
    const first = syncOrders(db, null, { manual: true });
    assert.equal(syncOrders(db, null, { manual: true }), first);
    const result = await first;
    assert.equal(result.status, "synced");
    assert.equal(result.segments, 3);
    assert.deepEqual(windows, [[cursor-overlap, firstEnd], [firstEnd-overlap, secondEnd], [secondEnd-overlap, now-5000]]);
    assert.deepEqual(finished, [new Date(now-5000).toISOString()]);
    for (const [error, expected] of [["COMMERCE_TRANSPORT", "sync_failed"], ["COMMERCE_MONTHLY_LIMIT", "capacity"]]) {
      calls = 0;
      failure = error;
      const partial = await syncOrders(db, null, { manual: true });
      assert.equal(partial.status, expected);
      assert.equal(partial.segments, 1);
      assert.ok(partial.remainingSeconds > 0);
      assert.equal(finished.at(-1), new Date(firstEnd).toISOString());
    }
  } finally {
    delete globalThis.smartstoreSyncFixture;
    if (originalFlag === undefined) delete process.env.SMARTSTORE_SYNC_ENABLED;
    else process.env.SMARTSTORE_SYNC_ENABLED = originalFlag;
  }
});

test("tracked discovery only reads known older order details and never lists changes", async () => {
  const source = await readFile(new URL("../lib/smartstore/orders.js", import.meta.url), "utf8");
  const original = process.env.SMARTSTORE_SYNC_ENABLED;
  const originalAuto = process.env.SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED;
  const originalPublic = process.env.SMARTSTORE_PUBLIC_ENABLED;
  const originalIdentity = process.env.SMARTSTORE_IDENTITY_ENABLED;
  const originalGrants = process.env.SMARTSTORE_GRANTS_ENABLED;
  process.env.SMARTSTORE_SYNC_ENABLED = "true";
  process.env.SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED = "true";
  process.env.SMARTSTORE_PUBLIC_ENABLED = "true";
  process.env.SMARTSTORE_IDENTITY_ENABLED = "true";
  process.env.SMARTSTORE_GRANTS_ENABLED = "true";
  const details = [], cutoff = "2026-12-14T03:00:00.000Z";
  const filters = [];
  globalThis.smartstoreRecoveryFixture = {
    withCommerceBudget: (_db, priority, execute) => {
      assert.equal(priority, false);
      return execute();
    },
    changedOrders: () => assert.fail("Tracked discovery cannot call the changed-orders API"),
    orderDetails: async ids => { details.push(ids); return []; },
  };
  try {
    const code = source.replace(/^import \{ changedOrders[^\n]+\n/m,
      "const { changedOrders, orderDetails, withCommerceBudget } = globalThis.smartstoreRecoveryFixture;\n")
      .replaceAll(/from "\.\/(dispatch|recipient|audience)\.js"/g,
        (_, name) => `from "${new URL("../lib/smartstore/" + name + ".js", import.meta.url).href}"`);
    const { syncOrders } = await import("data:text/javascript," + encodeURIComponent(code));
    let status = "waiting";
    const db = {
      rpc: async (name, args) => {
        if (name === "smartstore_begin_discovery_v2") return {data:{
          status, recoveryBefore:cutoff, startedAt:"2026-12-14T04:00:00.000Z", from:cutoff,
        }};
        assert.equal(name, "smartstore_finish_sync");
        assert.equal(args.p_cursor, null);
        return {};
      },
      from: table => {
        if (table === "smartstore_products")
          return {select:()=>({eq:async()=>({data:[{channel_id:"300"}]})})};
        assert.equal(table, "smartstore_orders");
        const q = {select:()=>q,eq:()=>q,is:()=>q,order:()=>q,lt:(...args)=>{filters.push(args);return q;},
          limit:async()=>({data:[{product_order_id:"502"}]})};
        return q;
      },
    };
    assert.equal((await syncOrders(db,{userId:"fixture"})).status,"waiting");
    assert.deepEqual(details, []);
    status = "recovery";
    assert.equal((await syncOrders(db,{userId:"fixture"})).status,"checked");
    assert.deepEqual(filters,[["paid_at",cutoff]]);
    assert.deepEqual(details,[["502"]]);
  } finally {
    delete globalThis.smartstoreRecoveryFixture;
    for (const [key,value] of Object.entries({
      SMARTSTORE_SYNC_ENABLED:original, SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED:originalAuto,
      SMARTSTORE_PUBLIC_ENABLED:originalPublic, SMARTSTORE_IDENTITY_ENABLED:originalIdentity, SMARTSTORE_GRANTS_ENABLED:originalGrants,
    })) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test("recovery migration enforces spaced priority attempts with legacy compatibility", {
  skip: !pglite, timeout: 60000,
}, async () => {
  const { PGlite } = await import(pathToFileURL(pglite).href);
  const db = new PGlite();
  const sql = statement => db.exec(statement);
  const value = async statement => Object.values((await db.query(statement)).rows[0])[0];
  const migration = async filename => {
    const source = await readFile(new URL("../supabase/migrations/" + filename, import.meta.url), "utf8");
    // PGlite already provides gen_random_uuid().
    await sql(source.replace(/^create extension if not exists pgcrypto;$/m, ""));
  };
  const target = "00000000-0000-4000-8000-000000000001";
  const peer = "00000000-0000-4000-8000-000000000002";
  const third = "00000000-0000-4000-8000-000000000003";
  const tick = "00000000-0000-4000-8000-000000000010";
  const lease = "00000000-0000-4000-8000-000000000011";
  const recipient = "a".repeat(64), phone = "b".repeat(64);
  try {
    await sql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}', deleted_at timestamptz, banned_until timestamptz);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create table fixture_admins(id uuid primary key);
      create function public.is_admin() returns boolean language sql stable as $$
        select exists(select 1 from public.fixture_admins where id=auth.uid())
      $$;`);
    await migration("202609090001_initial_event_platform.sql");
    await sql(`alter type event_status add value 'paid';
      alter table events add column template_version_id uuid, add column hero_preset_id uuid,
      add column service_started_at timestamptz, add column service_expires_at timestamptz, add column grace_ends_at timestamptz;`);
    await migration("202611110004_manual_credits.sql");
    await migration("202612100001_smartstore_orders.sql");
    await migration("202612100002_smartstore_purchase_priority.sql");
    await migration("202612100003_smartstore_recipient_grants.sql");
    await sql(`insert into auth.users(id) values ('${target}'),('${peer}'),('${third}');
      insert into fixture_admins values ('${target}');
      insert into smartstore_products(channel_id,origin_id,seller_code,name,event_kind,purchase_url,credits_per_unit,sale_price,active)
      values ('300','400','FIXTURE','Fixture','wedding','https://smartstore.naver.com/test/products/300',1,1000,true);
      insert into smartstore_purchase_intents(user_id,ticket,channel_id,opened_at)
      values ('${target}','${tick}','300',now());`);
    const begin = (legacy = false) => value(`select smartstore_begin_priority${legacy ? "" : "_v2"}('${lease}','${target}','${tick}')->>'status'`);
    const release = () => sql(`select smartstore_finish_sync('${lease}',null);
      update smartstore_sync_state set last_priority_at=now()-interval '2 minutes'`);
    const legacyAcl = () => value("select jsonb_build_array(proowner,proacl,prosecdef,proconfig) from pg_proc where oid='smartstore_begin_priority(uuid,uuid,uuid)'::regprocedure");
    const originalAcl = await legacyAcl();
    assert.equal(await begin(true), "leased"); // MAIN in flight before the DB deployment
    await migration("202612130001_smartstore_sync_recovery.sql");
    assert.deepEqual(await legacyAcl(), originalAcl);
    assert.equal(await value("select has_function_privilege('authenticated','smartstore_begin_priority_v2(uuid,uuid,uuid)','execute')"), false);
    assert.equal(await value("select has_function_privilege('service_role','smartstore_begin_priority_internal(uuid,uuid,uuid,boolean)','execute')"), false);
    assert.equal(await begin(), "waiting"); // same lock across versions
    await release();
    assert.equal(await begin(), "waiting");
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '31 seconds'");
    assert.equal(await begin(), "leased");
    await release();
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '40 seconds'");
    assert.equal(await begin(), "waiting");
    assert.equal(await begin(true), "exhausted");
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '61 seconds'");
    assert.equal(await begin(), "leased");
    await release();
    assert.equal(await begin(), "exhausted");
    assert.equal(await value("select cursor_at from smartstore_sync_state"), null);
    await sql("update smartstore_purchase_intents set opened_at=now()-interval '31 minutes',last_attempt_at=now()-interval '2 minutes'");
    assert.equal(await begin(true), "leased"); // DB-first deployment and rollback can still recover
    await release();
    assert.equal(await begin(), "exhausted"); // no second follow-up across versions
    assert.equal(await value("select attempts from smartstore_purchase_intents"), 3);
    await sql("update smartstore_purchase_intents set follow_up_at=null,last_attempt_at=null,opened_at=now()-interval '6 days'");
    assert.equal(await begin(), "leased");
    await release();
    assert.equal(await begin(true), "exhausted");
    await sql("update smartstore_purchase_intents set opened_at=now()-interval '8 days'");
    assert.equal(await begin(), "expired");
    assert.equal(await begin(true), "expired");
    await sql("update smartstore_purchase_intents set opened_at=now(),attempts=0,last_attempt_at=null,last_priority_at=null,follow_up_at=null,priority_v2_ticket=null");
    assert.equal(await begin(), "leased");
    await release();
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '27 seconds'");
    assert.equal(await begin(true), "waiting"); // rollback cannot shorten a DEV interval
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '31 seconds'");
    assert.equal(await begin(true), "leased");
    await release();
    assert.equal(await begin(true), "exhausted");
    await sql("update smartstore_purchase_intents set priority_v2_ticket=null,attempts=1,last_attempt_at=now()-interval '27 seconds'");
    assert.equal(await begin(true), "leased"); // legacy-only tickets retain their 25s interval
    await release();

    const uniqueRecipient = "d".repeat(64), uniquePhone = "e".repeat(64);
    await sql(`
      insert into smartstore_recipient_identities(user_id,recipient_key,phone_key,profile_set_at,observed_at)
      values ('${third}','${uniqueRecipient}','${uniquePhone}',now()-interval '1 hour',now());
      insert into smartstore_orders(product_order_id,order_id,channel_id,snapshot,order_status,claim_seen,payable,paid_at,checked_at,recipient_key,recipient_phone_key,match_status,candidate_user_id)
      values ('501','601','300','{"originId":"400","sellerCode":"FIXTURE","grantQuantity":1}','PAYED',false,true,now(),now(),'${uniqueRecipient}','${uniquePhone}','candidate','${third}')`);
    const legacyGrant = () => value(`select smartstore_grant_recipient_order('501','${third}',(select checked_at from smartstore_orders where product_order_id='501'))->>'status'`);
    assert.equal(await legacyGrant(), "granted");
    assert.equal(await legacyGrant(), "already_granted");

    await migration("202612140006_smartstore_customer_lookup_limits.sql");
    const discovery = (user, legacy = false) => value(
      `select smartstore_begin_discovery${legacy ? "" : "_v2"}('${lease}','${user}')`);
    assert.deepEqual(await legacyAcl(), originalAcl);
    assert.equal(await value("select has_function_privilege('authenticated','smartstore_begin_discovery_v2(uuid,uuid)','execute')"), false);
    await sql(`update smartstore_purchase_intents set opened_at=now(),attempts=1,priority_v2_ticket=null,
      last_attempt_at=now()-interval '29 seconds' where user_id='${target}'`);
    assert.equal(await begin(true), "waiting");
    assert.equal((await discovery(target)).status, "waiting");
    assert.equal(await value("select count(*)::int from smartstore_manual_checks"), 0);
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '31 seconds'");
    assert.equal(await begin(true), "leased");
    await release();
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '29 seconds'");
    assert.equal(await begin(), "waiting");
    assert.equal(await begin(true), "exhausted");
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '31 seconds'");
    assert.equal(await begin(), "leased");
    await release();
    assert.equal(await begin(), "exhausted");
    assert.equal((await discovery(target)).status, "waiting");
    await sql("update smartstore_purchase_intents set opened_at=now()-interval '6 minutes'");
    assert.equal(await value(`select smartstore_open_purchase('${target}','300')`), tick);
    assert.equal(await value("select attempts from smartstore_purchase_intents"), 3);
    assert.equal(await begin(), "exhausted"); // reopening checkout no longer resets the early quota
    await sql("update smartstore_purchase_intents set opened_at=now()-interval '31 minutes',last_attempt_at=now()-interval '31 seconds',follow_up_at=null");
    assert.equal(await begin(true), "leased");
    await release();
    assert.equal(await begin(), "exhausted");
    assert.equal(await value("select attempts from smartstore_purchase_intents"), 3);

    await sql(`insert into smartstore_orders(product_order_id,order_id,channel_id,snapshot,order_status,
      claim_seen,payable,paid_at,checked_at,match_status,candidate_user_id)
      values ('502','602','300','{}','PAYED',false,true,now()-interval '1 hour',now(),'candidate','${target}')`);
    assert.equal((await discovery(target,true)).status, "waiting");
    assert.equal(await value("select count(*)::int from smartstore_manual_checks"), 0);
    const older = await discovery(target);
    assert.equal(older.status, "recovery");
    assert.equal(older.recoveryBefore, await value("select to_jsonb(opened_at)#>>'{}' from smartstore_purchase_intents"));
    await release();
    await sql("update smartstore_sync_state set last_started_at=now()-interval '11 minutes'");
    assert.equal((await discovery(target)).status, "waiting");
    assert.equal((await discovery(peer,true)).status, "leased");

    const settledTicket = await value(`select smartstore_open_purchase('${third}','300')`);
    await sql(`update smartstore_purchase_intents set opened_at=now()-interval '2 minutes'
      where user_id='${third}'`);
    assert.notEqual(await value(`select smartstore_open_purchase('${third}','300')`), settledTicket);

    await migration("202612140007_smartstore_purchase_return_policy.sql");
    await release();
    const open = () => value(`select smartstore_open_purchase_v3('${target}','300')`);
    const lookup = (t, automatic) => value(
      `select smartstore_begin_customer_lookup('${lease}','${target}','${t}',${automatic})->>'status'`);
    const advance = async () => {
      await release();
      await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '31 seconds'");
    };
    await advance();
    const newest = await open();
    assert.equal(await lookup(newest,false),"not_returned");
    assert.equal(await lookup(newest,true),"leased");
    assert.equal(await value(`select manual_attempts from smartstore_purchase_intents where user_id='${target}'`),0);
    assert.equal(await lookup(newest,true),"exhausted");
    await release();
    assert.equal(await lookup(newest,false),"waiting");
    for (let n=0; n<4; n++) {
      await advance();
      assert.equal(await lookup(newest,false),"leased");
    }
    assert.equal(await value(`select manual_attempts from smartstore_purchase_intents where user_id='${target}'`),4);
    const reopened = await open();
    assert.notEqual(reopened,newest);
    await release();
    assert.equal(await lookup(newest,true),"expired");
    assert.equal(await lookup(reopened,true),"waiting");
    await advance();
    // Old MAIN's v2 RPC can finish this return, but cannot lease it a second time.
    const rollback = () => value(`select smartstore_begin_priority_v2('${lease}','${target}','${reopened}')->>'status'`);
    assert.equal(await rollback(),"leased");
    await advance();
    assert.equal(await rollback(),"exhausted");
    assert.equal(await value(`select manual_attempts from smartstore_purchase_intents where user_id='${target}'`),0);
  } finally { await db.close(); }
});
