import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import { randomUUID, randomInt } from "node:crypto";
import { grantObservedOrders, projectOrder } from "../lib/smartstore/orders.js";
import { reviewEvidenceUrl, reviewOpen, reviewPhoto, reviewSettingsInput } from "../lib/smartstore/reviews.js";
import { refundEvidence } from "../lib/smartstore/refunds.js";
import { recipientKey } from "../lib/smartstore/recipient.js";
import { fulfillNoDelivery } from "../lib/smartstore/dispatch.js";
import { changedOrders, confirmProductOrder, dispatchNoDelivery, orderDetails, fixieProxy } from "../lib/smartstore/commerce.js";

test("TEST A-shaped order validates IDs and amount without retaining raw contact details", () => {
  process.env.SMARTSTORE_RECIPIENT_HMAC_KEY = "fixture-only-".repeat(4);
  const row = { order: { orderId: "100", paymentDate: "2026-12-10T13:45:15+09:00", ordererName: "Fixture buyer", ordererTel: "01000000000" },
    productOrder: { productOrderId: "200", productId: "300", originalProductId: "400", sellerProductCode: "FIXTURE",
      productOrderStatus: "PAYED", quantity: 2, totalPaymentAmount: 2000, initialQuantity: 2, remainQuantity: 2,
      initialPaymentAmount: 2000, remainPaymentAmount: 2000, unitPrice: 1000, optionPrice: 0,
      expectedDeliveryMethod: "NOTHING", shippingAddress: { name: " Fixture recipient ", tel1: "+82 10-9999-9999" } } };
  const products = new Map([["300", { channel_id:"300",origin_id:"400",seller_code:"FIXTURE",
    credits_per_unit:3,name:"Fixture",event_kind:"wedding" }]]);
  const projected = projectOrder(row, products, "2026-12-10T13:45:30+09:00");
  assert.equal(projected.payable, true);
  assert.equal(projected.snapshot.grantQuantity, 6);
  assert.equal(projected.snapshot.paidAmount, 2000);
  assert.equal(projected.recipientKey, recipientKey("Fixture recipient", "01099999999"));
  assert.notEqual(projected.recipientKey, recipientKey("Fixture buyer", "01000000000"));
  assert.doesNotMatch(JSON.stringify(projected), /9999|00000000|Fixture recipient|Fixture buyer/);
  assert.equal(projectOrder(row, new Map(), projected.checkedAt), null);
  assert.equal(projectOrder(row, products, projected.checkedAt, { claimSeen: true }).payable, false);
  row.productOrder.remainQuantity = 1;
  assert.equal(projectOrder(row, products, projected.checkedAt).payable, false);
  row.productOrder.shippingAddress.tel1 = "010-****-9999";
  assert.equal(projectOrder(row, products, projected.checkedAt).recipientKey, null);
});
test("order lookup validates batched response coverage and paginates without dropping claim evidence", async () => {
  const from = Date.parse("2026-12-10T12:00:00+09:00");
  let requests = 0;
  const changes = await changedOrders(from, from+60000, async url => {
    if (++requests === 1) return { data: { lastChangeStatuses: [{productOrderId:"200",claimType:"CANCEL"}],
      more:{moreFrom:"2026-12-10T12:00:01+09:00",moreSequence:"3"} }};
    assert.match(url,/moreSequence=3/);
    return { data: {lastChangeStatuses:[{productOrderId:"200",productOrderStatus:"PAYED"}]} };
  });
  assert.equal(changes.get("200").claimSeen, true);
  assert.deepEqual(await orderDetails(["200"], async (_, body) => {
    assert.deepEqual(body.productOrderIds, ["200"]);
    return { data:[{productOrder:{productOrderId:"200"}}] };
  }), [{productOrder:{productOrderId:"200"}}]);
  await assert.rejects(orderDetails(["200"],async()=>({data:[]})),/DETAIL_RESPONSE/);
  assert.match(fixieProxy("http://fake:fake@fixture.usefixie.com"),/^https:/);
  assert.throws(()=>fixieProxy("https://fake:fake@usefixie.com.example"));
});

test("refund evidence requires full completed cancellation and rejects partial, pending and mismatched orders", () => {
  const order = { product_order_id:"200", order_id:"100", channel_id:"300",
    paid_at:"2026-12-10T13:00:00+09:00", snapshot:{ originId:"400", sellerCode:"FIXTURE" } };
  const checkedAt = "2026-12-10T14:01:00+09:00";
  const row = { order:{orderId:"100"}, productOrder:{
    productOrderId:"200", productId:"300", originalProductId:"400", sellerProductCode:"FIXTURE",
    initialQuantity:2, initialPaymentAmount:2000, remainQuantity:2, remainPaymentAmount:2000,
    quantity:2, totalPaymentAmount:2000, productOrderStatus:"PAYED",
  } };
  assert.equal(refundEvidence(row,order,checkedAt).state,"unchanged");
  row.currentClaim = {cancel:{claimId:"500",claimStatus:"CANCELING"}};
  assert.equal(refundEvidence(row,order,checkedAt).state,"pending");
  row.currentClaim.cancel.claimStatus = "CANCEL_REJECT";
  assert.equal(refundEvidence(row,order,checkedAt).state,"unchanged");
  row.currentClaim.cancel = {claimId:"500",claimStatus:"CANCEL_DONE",cancelCompletedDate:"2026-12-10T14:00:00+09:00"};
  row.productOrder.remainQuantity = 1;
  row.productOrder.remainPaymentAmount = 1000;
  assert.equal(refundEvidence(row,order,checkedAt).state,"review");
  Object.assign(row.productOrder,{remainQuantity:0,remainPaymentAmount:0,productOrderStatus:"CANCELED"});
  assert.deepEqual(refundEvidence(row,order,checkedAt),{
    initialQuantity:2,initialAmount:2000,state:"full_cancel",claimId:"500",completedAt:"2026-12-10T05:00:00.000Z",
  });
  assert.throws(()=>refundEvidence(row,{...order,order_id:"999"},checkedAt),/REFUND_ORDER_MISMATCH/);
});
test("delivery-free completed return uses provider completion time and zero remaining payment and quantity", () => {
  const order={product_order_id:"200",order_id:"100",channel_id:"300",paid_at:"2026-12-10T13:45:15.124+09:00",
    snapshot:{originId:"400",sellerCode:"FIXTURE",quantity:1,paidAmount:1000}};
  const returned={claimId:"500",claimStatus:"RETURN_DONE",returnCompletedDate:"2026-12-10T16:26:33.209+09:00",
    requestQuantity:1,refundExpectedDate:"2026-12-19T00:00:00.000+09:00",refundStandbyStatus:"환불처리완료"};
  const row={order:{orderId:"100"},productOrder:{
    productOrderId:"200",productId:"300",originalProductId:"400",sellerProductCode:"FIXTURE",
    productOrderStatus:"RETURNED",claimType:"RETURN",claimStatus:"RETURN_DONE",expectedDeliveryMethod:"NOTHING",
    quantity:1,initialQuantity:1,remainQuantity:0,totalPaymentAmount:1000,initialPaymentAmount:1000,remainPaymentAmount:0,
  },currentClaim:{return:returned},return:{...returned},completedClaims:[{claimType:"RETURN",claimStatus:"RETURN_DONE"}]};
  const checkedAt="2026-12-10T16:30:00+09:00";
  const evidence={initialQuantity:1,initialAmount:1000,state:"full_return",claimId:"500",completedAt:"2026-12-10T07:26:33.209Z"};
  assert.deepEqual(refundEvidence(row,order,checkedAt),evidence);
  assert.deepEqual(refundEvidence({...row,currentClaim:undefined},order,checkedAt),evidence);
  for (const change of [{remainPaymentAmount:100},{remainQuantity:1},{claimStatus:"RETURN_REQUEST"},{productOrderStatus:"DELIVERED"},{expectedDeliveryMethod:"DELIVERY"}]) {
    assert.equal(refundEvidence({...row,productOrder:{...row.productOrder,...change}},order,checkedAt).state,"review");
  }
  for (const change of [{requestQuantity:0},{returnCompletedDate:undefined},{refundStandbyStatus:undefined}]) {
    assert.equal(refundEvidence({...row,currentClaim:{return:{...returned,...change}}},order,checkedAt).state,"review");
  }
});

test("a confirmed return withdrawal permits unlocking before purchase confirmation", () => {
  const order={product_order_id:"200",order_id:"100",channel_id:"300",paid_at:"2026-12-10T23:18:52+09:00",
    snapshot:{originId:"400",sellerCode:"FIXTURE",quantity:1,paidAmount:1000}};
  const returned={claimStatus:"RETURN_REJECT"};
  const row={order:{orderId:"100"},productOrder:{
    productOrderId:"200",productId:"300",originalProductId:"400",sellerProductCode:"FIXTURE",
    productOrderStatus:"DELIVERED",claimType:"RETURN",claimStatus:"RETURN_REJECT",expectedDeliveryMethod:"NOTHING",
    quantity:1,initialQuantity:1,remainQuantity:1,totalPaymentAmount:1000,initialPaymentAmount:1000,remainPaymentAmount:1000,
  },currentClaim:{return:returned},return:returned};
  const checkedAt="2026-12-10T23:37:27+09:00";
  const evidence={initialQuantity:1,initialAmount:1000,state:"unchanged"};
  assert.deepEqual(refundEvidence(row,order,checkedAt),evidence);
  assert.deepEqual(refundEvidence({...row,currentClaim:undefined},order,checkedAt),evidence);
  for (const fields of [{remainQuantity:0},{remainPaymentAmount:500},{claimStatus:"RETURN_REQUEST"},{productOrderStatus:"RETURNED"}]) {
    assert.equal(refundEvidence({...row,productOrder:{...row.productOrder,...fields}},order,checkedAt).state,"review");
  }
  for (const fields of [
    {return:{claimStatus:"RETURN_REQUEST"}},
    {currentClaim:{return:{...returned,refundStandbyStatus:"환불처리완료"}}},
    {currentClaim:{return:{...returned,refundAmount:1000}}},
    {currentClaim:{return:returned,cancel:{claimStatus:"CANCEL_REQUEST"}}},
    {exchange:{claimStatus:"EXCHANGE_REQUEST"}},
    {quantityClaims:[{claimStatus:"RETURN_REQUEST"}]},
    {completedClaims:[{claimType:"RETURN",claimStatus:"RETURN_DONE"}]},
  ]) {
    assert.equal(refundEvidence({...row,...fields},order,checkedAt).state,"review");
  }
});

test("purchase decision dates and verified return withdrawals preserve the historical grant block", () => {
  const products=new Map([["300",{channel_id:"300",origin_id:"400",seller_code:"FIXTURE",credits_per_unit:1}]]);
  const row={order:{orderId:"100",paymentDate:"2026-12-10T17:17:08+09:00"},productOrder:{
    productOrderId:"200",productId:"300",originalProductId:"400",sellerProductCode:"FIXTURE",
    productOrderStatus:"PURCHASE_DECIDED",decisionDate:"2026-12-10T18:21:38+09:00",
    claimType:"RETURN",claimStatus:"RETURN_REJECT",
    quantity:1,initialQuantity:1,remainQuantity:1,totalPaymentAmount:1000,initialPaymentAmount:1000,remainPaymentAmount:1000,optionPrice:0,
  },currentClaim:{return:{claimStatus:"RETURN_REJECT"}}};
  const checkedAt="2026-12-10T18:27:22+09:00";
  const result=projectOrder(row,products,checkedAt);
  assert.equal(result.confirmedAt,row.productOrder.decisionDate);
  assert.equal(result.claimSeen,true);
  assert.equal(result.payable,false);
  assert.equal(result.returnWithdrawalVerified,true);
  assert.equal(projectOrder({...row,productOrder:{...row.productOrder,remainPaymentAmount:500}},products,checkedAt).returnWithdrawalVerified,false);
  assert.equal(projectOrder({...row,productOrder:{...row.productOrder,remainQuantity:0}},products,checkedAt).returnWithdrawalVerified,false);
  assert.equal(projectOrder({...row,productOrder:{...row.productOrder,decisionDate:undefined}},products,checkedAt).returnWithdrawalVerified,false);
  assert.equal(projectOrder({...row,completedClaims:[{claimType:"RETURN",claimStatus:"RETURN_DONE"}]},products,checkedAt).returnWithdrawalVerified,false);
  assert.equal(projectOrder({...row,currentClaim:{return:{claimStatus:"RETURN_REQUEST"}}},products,checkedAt).returnWithdrawalVerified,false);
  assert.equal(projectOrder({...row,productOrder:{...row.productOrder,productOrderStatus:"RETURNED"}},products,checkedAt).returnWithdrawalVerified,false);
  assert.equal(projectOrder(row,products,checkedAt,{claimStatus:"RETURN_REQUEST",claimSeen:true}).returnWithdrawalVerified,false);
});

const bin = process.env.TEST_POSTGRES_BIN;
const postgresImage = process.env.TEST_POSTGRES_IMAGE;
test("buyer-initiated refresh can grant to a different enrolled recipient without exposing their result", async () => {
  const buyer = randomUUID(), recipient = randomUUID(), publicUser = randomUUID();
  const env = {
    SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED:"true", SMARTSTORE_GRANTS_ENABLED:"true", SMARTSTORE_IDENTITY_ENABLED:"true",
    SMARTSTORE_PUBLIC_ENABLED:"false", DEARDAY_SMARTSTORE_TEST_USER_IDS:buyer + "," + recipient,
  };
  const old = Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  const calls = [];
  const db = { rpc: async (name, args) => { calls.push({name,args});return {data:{status:"granted"}}; } };
  try {
    assert.equal(await grantObservedOrders(db,[
      {id:"100",candidateUserId:recipient,payable:true,checkedAt:"fixture"},
      {id:"101",candidateUserId:publicUser,payable:true,checkedAt:"fixture"},
      {id:"102",candidateUserId:buyer,payable:false,checkedAt:"fixture"},
    ],buyer),false);
    assert.deepEqual(calls,[{name:"smartstore_grant_recipient_order",args:{p_order:"100",p_user:recipient,p_checked_at:"fixture"}}]);
    process.env.SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED="false";
    await grantObservedOrders(db,[{id:"100",candidateUserId:recipient,payable:true}],buyer);
    assert.equal(calls.length,1);
  } finally {
    for(const [key,value] of Object.entries(old)) if(value===undefined) delete process.env[key]; else process.env[key]=value;
  }
});
test("admin API verifies session, superuser allowlist and is_admin before any order access", async () => {
  const { GET, POST } = await import("../app/api/admin/smartstore/route.js");
  const owner = randomUUID(), customer = randomUUID();
  const env = { NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321",
    SUPABASE_SERVICE_ROLE_KEY:"fixture-service", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture-public",
    DEARDAY_SUPER_ADMIN_IDS:owner };
  const old = Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  const originalFetch = globalThis.fetch;
  let admin = false;
  let reads = 0;
  const writes = [];
  let writeError = null;
  globalThis.fetch = async (input,options) => {
    const url = new URL(String(input));
    assert.equal(url.origin,env.NEXT_PUBLIC_SUPABASE_URL);
    if (url.pathname === "/auth/v1/user") {
      const token = new Headers(options.headers).get("authorization");
      const user = token === "Bearer admin" ? owner : token === "Bearer customer" ? customer : null;
      return user ? Response.json({id:user,app_metadata:{},user_metadata:{}}) : Response.json({message:"invalid"},{status:401});
    }
    if (url.pathname === "/rest/v1/rpc/is_admin") return Response.json(admin);
    if (url.pathname === "/rest/v1/smartstore_products" && ["POST","PATCH"].includes(options.method)) {
      writes.push({method:options.method,body:JSON.parse(options.body),query:url.searchParams});
      return writeError ? Response.json(writeError,{status:409}) : Response.json([{channel_id:"300"}]);
    }
    if (url.pathname === "/rest/v1/smartstore_sync_state") {
      reads++;
      return Response.json({batch_enabled:false,batch_interval_minutes:360,last_batch_started_at:null});
    }
    if (["/rest/v1/smartstore_orders","/rest/v1/smartstore_products","/rest/v1/smartstore_api_usage"].includes(url.pathname)) {
      reads++;
      return Response.json([]);
    }
    throw Error("Unexpected mock call");
  };
  const read = token => GET(new Request("http://fixture/api/admin/smartstore",{headers:token?{Authorization:"Bearer "+token}:{}}));
  try {
    assert.equal((await read()).status,401);
    assert.equal((await read("customer")).status,403);
    assert.equal((await read("admin")).status,403);
    assert.equal(reads,0);
    admin=true;
    const result=await read("admin");
    const body = await result.json();
    assert.deepEqual(body.orders,[]);
    assert.deepEqual(body.products,[]);
    assert.equal(body.usage.calls,0);
    assert.equal(reads,4);
    const product={channel_id:"300",origin_id:"400",seller_code:"FIXTURE",name:"Fixture",purchase_url:"https://smartstore.naver.com/mock/products/300",credits_per_unit:1,sale_price:1000,active:true};
    const write=(kinds,mode="create")=>POST(new Request("http://fixture/api/admin/smartstore",{method:"POST",headers:{Authorization:"Bearer admin","Content-Type":"application/json"},body:JSON.stringify({action:"product",mode,product:{...product,event_kinds:kinds}})}));
    for(const kinds of [[],["opening","opening"],["invalid"]])assert.equal((await write(kinds)).status,400);
    assert.equal(writes.length,0);
    assert.equal((await write(["first_birthday","birthday","milestone_birthday"])).status,200);
    assert.deepEqual(writes.at(-1).body.event_kinds,["first_birthday","birthday","milestone_birthday"]);
    assert.equal(writes.at(-1).body.event_kind,"first_birthday");
    assert.equal((await write(["gathering","opening"],"edit")).status,200);
    assert.equal(writes.at(-1).method,"PATCH");
    assert.equal(writes.at(-1).query.get("channel_id"),"eq.300");
    writeError={code:"23505",message:'duplicate key value violates unique constraint "smartstore_products_active_kind_gathering"'};
    assert.match((await (await write(["gathering"])).json()).error,/다른 활성 상품/);
    writeError={code:"23505",message:'duplicate key value violates unique constraint "smartstore_products_pkey"'};
    assert.match((await (await write(["opening"])).json()).error,/이미 등록된/);
  } finally {
    globalThis.fetch=originalFetch;
    for(const [key,value] of Object.entries(old)) if(value===undefined) delete process.env[key]; else process.env[key]=value;
  }
});

const exe = name => path.join(bin || ".", name + (process.platform === "win32" ? ".exe" : ""));
const migration = name => fs.readFileSync(new URL("../supabase/migrations/" + name, import.meta.url),"utf8");

test("standalone PostgreSQL: one grant per order, races, rollback, RLS and previous credit lifecycle", {
  skip: !process.env.TEST_PG_DRIVER || (!postgresImage && (!bin || !fs.existsSync(exe("initdb")))), timeout: 120000,
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"dd-smartstore-"));
  const data = path.join(dir,"data"), port = String(randomInt(55000,59000));
  // Do not inherit a connection string, service definition or credentials from the environment.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("PG")));
  Object.assign(env,{ PGHOST:"127.0.0.1",PGPORT:port,PGUSER:"postgres",PGDATABASE:"postgres" });
  const run = (name,args,input) => execFileSync(exe(name),args,{env,input,encoding:"utf8",windowsHide:true,timeout:15000,stdio:["pipe","pipe","pipe"]});
  const { Client } = createRequire(import.meta.url)(process.env.TEST_PG_DRIVER);
  const fixturePassword = postgresImage ? randomUUID() : undefined;
  const session = async value => {
    const client = new Client({ host:"127.0.0.1",port:Number(port),user:"postgres",database:"postgres",password:fixturePassword,ssl:false,connectionTimeoutMillis:2000 });
    try {
      await client.connect();
      const result=await client.query({text:value,rowMode:"array"});
      return (Array.isArray(result)?result:[result]).flatMap(item=>item.rows)
        .map(row=>Object.values(row).map(v=>typeof v==="boolean"?(v?"t":"f"):typeof v==="object"?JSON.stringify(v):String(v)).join("|")).join("\n");
    } finally { await client.end(); }
  };
  const sql = session;
  const container = "dearday-smartstore-test-" + randomUUID();
  const docker = args => execFileSync("docker",args,{env,encoding:"utf8",windowsHide:true,timeout:60000,stdio:["ignore","pipe","pipe"]});
  let containerStarted = false;
  let server;
  let closed;
  try {
    if (postgresImage) {
      docker(["run","--detach","--rm","--name",container,"--user","postgres","--entrypoint","bash","--env","FIXTURE_PASSWORD="+fixturePassword,
        "--publish","127.0.0.1:"+port+":5432",postgresImage,"-c",
        'printf "%s\n" "$FIXTURE_PASSWORD" > /tmp/dearday-password && ' +
        'initdb -D /tmp/dearday-pg -U postgres --auth-host=scram-sha-256 --auth-local=trust --pwfile=/tmp/dearday-password --no-locale -E UTF8 && ' +
        'echo "host postgres postgres 0.0.0.0/0 scram-sha-256" >> /tmp/dearday-pg/pg_hba.conf && ' +
        'exec postgres -D /tmp/dearday-pg -h 0.0.0.0']);
      containerStarted = true;
    } else {
      run("initdb",["-D",data,"-U","postgres","-A","trust","--no-locale","-E","UTF8"]);
      const log = fs.openSync(path.join(dir,"pg.log"),"w");
      try { server = spawn(exe("postgres"),["-D",data,"-h","127.0.0.1","-p",port],{env,windowsHide:true,stdio:["ignore",log,log]}); }
      finally { fs.closeSync(log); }
      closed = new Promise(resolve=>{server.once("exit",resolve);server.once("error",resolve);});
    }
    for (let ready=false, attempt=0; !ready; attempt++) {
      try { ready = await sql("select 1") === "1"; }
      catch (error) { if (attempt >= 100 || (server && server.exitCode !== null)) throw error; await delay(100); }
    }
    await sql(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security;
      create role fixture_storage_owner;
      alter table storage.objects owner to fixture_storage_owner;
      grant usage on schema storage to anon,authenticated;
      grant select,insert on storage.objects to anon,authenticated;
      create policy fixture_public_storage_read on storage.objects for select to public using (bucket_id='template-assets');
      create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}',
        deleted_at timestamptz, banned_until timestamptz);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;`);
    await sql(migration("202609090001_initial_event_platform.sql"));
    await sql(`alter type event_status add value 'paid';
      alter table events add column template_version_id uuid,add column hero_preset_id uuid,
      add column service_started_at timestamptz,add column service_expires_at timestamptz,add column grace_ends_at timestamptz;`);
    await sql(migration("202611110004_manual_credits.sql"));
    await sql(migration("202612100001_smartstore_orders.sql"));
    await sql(migration("202612100002_smartstore_purchase_priority.sql"));
    await sql(migration("202612100003_smartstore_recipient_grants.sql"));
    await sql(migration("202612100004_smartstore_refunds.sql"));
    await sql(`create role fixture_migration;
      grant usage,create on schema public to fixture_migration;
      grant usage on schema auth,storage to fixture_migration;
      grant references on auth.users to fixture_migration;
      alter table smartstore_orders owner to fixture_migration;
      alter table credit_grants owner to fixture_migration;
      alter table credit_ledger owner to fixture_migration;
      alter table credit_admin_audit owner to fixture_migration;
      grant insert on storage.buckets to fixture_migration;`);
    assert.equal(await sql("select pg_has_role('fixture_migration','fixture_storage_owner','SET');"),"f");
    await sql("set role fixture_migration; " + migration("202612100005_smartstore_reviews.sql") + "; reset role;");
    await sql(migration("202612100006_smartstore_dispatch.sql"));
    await sql(migration("202612100007_smartstore_return_refunds.sql"));
    await sql(migration("202612100008_smartstore_review_return_withdrawal.sql"));
    await sql(migration("202612100009_smartstore_manual_sync.sql"));
    await sql("set role fixture_migration; " + migration("202612110003_smartstore_super_admin_review.sql") + "; reset role;");
    const withdrawalGate = process.env.TEST_WITHDRAWAL_GATE_REAL_DB === "true";
    if (withdrawalGate) {
      // Keep the payment, refund and review RPCs real. Only the unrelated
      // retention and Auth table surface is supplied by this fixture.
      await sql(`alter table auth.users add column email text, add column raw_app_meta_data jsonb;
        create table auth.sessions(id uuid primary key,user_id uuid);
        create table auth.refresh_tokens(id bigint primary key,user_id text,session_id uuid);
        create table admin_users(user_id uuid,is_active boolean);
        create table user_consents(user_id uuid);
        create table inquiries(user_id uuid);
        create table inquiry_replies(admin_id uuid);
        create table invitation_posters(event_id uuid);
        create table invitation_upload_reservations(owner_id uuid,bucket text,storage_path text,status text);
        create table invitation_deletion_jobs(event_id uuid);
        create table invitation_deletion_audit(owner_id uuid);
        create table invitation_storage_cleanup_jobs(owner_id uuid);
        create table invitation_storage_objects(bucket text,storage_path text,state text);
        create table invitation_storage_object_references(event_id uuid,bucket text,storage_path text);
        create table gallery_storage_cleanup(owner_id uuid);
        alter table event_media add column gallery_thumbnail_path text;`);
      await sql(migration("202612110001_naver_signup_settings.sql"));
      await sql("set role fixture_migration; "+migration("202612110004_review_refresh_cooldown.sql")+"; reset role;");
      await sql(migration("202612130001_smartstore_sync_recovery.sql"));
      const functionSecurity = "select proowner::text,proacl::text,prosecdef::text,proconfig::text from pg_proc where oid='public.smartstore_grant_recipient_order(text,uuid,timestamptz)'::regprocedure;";
      const before = await sql(functionSecurity);
      await sql(migration("202612140001_account_withdrawal.sql"));
      assert.equal(await sql(functionSecurity),before);
    }
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz,boolean)','execute'),has_function_privilege('anon','public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz,boolean)','execute'),has_function_privilege('service_role','public.smartstore_review_decide(uuid,uuid,uuid,text,text,timestamptz,boolean)','execute');"),"f|f|t");
    const buyer=randomUUID(), other=randomUUID(), admin=randomUUID();
    const key="a".repeat(64), otherKey="b".repeat(64);
    await sql(`insert into auth.users(id) values ('${buyer}'),('${other}'),('${admin}');
      insert into smartstore_recipient_identities(user_id,recipient_key) values ('${buyer}','${key}'),('${other}','${otherKey}');
      insert into smartstore_products values ('300','400','FIXTURE','Fixture','wedding','https://smartstore.naver.com/mock/products/300',1,1000,true);`);
    await sql(migration("202610060001_extend_primary_event_kinds.sql"));
    await sql(migration("202612190001_smartstore_product_event_kinds.sql"));
    assert.equal(await sql("select event_kind,event_kinds,active from smartstore_products where channel_id='300'"),'wedding|["wedding"]|t');
    const insertMapped = (channel, kind, kinds, active=true) => `insert into smartstore_products(channel_id,origin_id,seller_code,name,event_kind,event_kinds,purchase_url,credits_per_unit,sale_price,active)
      values ('${channel}','400','FIXTURE','Fixture','${kind}',array[${kinds.map(k=>"'"+k+"'").join(",")}]::text[],'https://smartstore.naver.com/mock/products/${channel}',1,1000,${active})`;
    await sql(insertMapped("399","gathering",["gathering","opening","birthday"]));
    assert.equal(await sql("select event_kind,event_kinds from smartstore_products where channel_id='399'"),'gathering|["gathering","opening","birthday"]');
    await sql("update smartstore_products set sale_price=2000 where channel_id='399'");
    assert.equal(await sql("select event_kinds from smartstore_products where channel_id='399'"),'["gathering","opening","birthday"]');
    await sql("update smartstore_products set event_kind='first_birthday' where channel_id='399'");
    assert.equal(await sql("select event_kind,event_kinds from smartstore_products where channel_id='399'"),'first_birthday|["first_birthday","opening","birthday"]');
    await sql(`insert into smartstore_products(channel_id,origin_id,seller_code,name,event_kind,purchase_url,credits_per_unit,sale_price,active)
      values ('399','400','FIXTURE','Legacy MAIN','first_birthday','https://smartstore.naver.com/mock/products/399',1,3000,true)
      on conflict(channel_id) do update set event_kind=excluded.event_kind,sale_price=excluded.sale_price,name=excluded.name`);
    assert.equal(await sql("select event_kind,event_kinds,sale_price from smartstore_products where channel_id='399'"),'first_birthday|["first_birthday","opening","birthday"]|3000');
    await assert.rejects(sql(insertMapped("398","wedding",["wedding"])),/smartstore_products_active_kind_wedding/);
    await assert.rejects(sql(insertMapped("398","opening",[])),/SMARTSTORE_PRODUCT_EVENT_KINDS_INVALID/);
    await assert.rejects(sql(insertMapped("398","opening",["opening","opening"],false)),/SMARTSTORE_PRODUCT_EVENT_KINDS_INVALID/);
    await assert.rejects(sql(insertMapped("399","opening",["opening"],false)),/smartstore_products_pkey/);
    await sql(insertMapped("398","opening",["opening"],false));
    await assert.rejects(sql("update smartstore_products set active=true where channel_id='398'"),/smartstore_products_active_kind_opening/);
    const concurrent = await Promise.allSettled([session(insertMapped("396","gathering",["gathering"])),session(insertMapped("397","gathering",["gathering"]))]);
    assert.equal(concurrent.filter(result=>result.status==="fulfilled").length,1);
    assert.match(String(concurrent.find(result=>result.status==="rejected").reason),/smartstore_products_active_kind_gathering/);
    await sql("delete from smartstore_products where channel_id in ('396','397','398','399')");
    const ordinaryLease = randomUUID(), priorityLease = randomUUID();
    const ticket = await sql(`select smartstore_open_purchase('${buyer}','300');`);
    assert.equal(await sql(`select smartstore_open_purchase('${buyer}','300');`),ticket);
    assert.equal(JSON.parse(await sql(`select smartstore_begin_priority('${priorityLease}','${other}','${ticket}');`)).status,"expired");
    await sql(`select smartstore_begin_sync('${ordinaryLease}');`);
    assert.equal(JSON.parse(await sql(`select smartstore_begin_priority('${priorityLease}','${buyer}','${ticket}');`)).status,"waiting");
    await sql(`select smartstore_finish_sync('${ordinaryLease}',clock_timestamp());`);
    const cursor = await sql("select cursor_at::text from smartstore_sync_state;");
    const manualLease = randomUUID();
    assert.equal(await sql(`select smartstore_begin_sync('${ordinaryLease}');`),"null");
    assert.equal(await sql("select has_function_privilege('authenticated','smartstore_begin_manual_sync(uuid)','execute');"),"f");
    const manualAttempts = await Promise.all([manualLease, ordinaryLease].map(lease =>
      session(`select smartstore_begin_manual_sync('${lease}');`).then(value => [lease,JSON.parse(value)])));
    const acquired = manualAttempts.filter(([,value])=>value);
    assert.equal(acquired.length,1);
    assert.equal(await sql(`select smartstore_begin_sync('${priorityLease}');`),"null");
    await sql(`select smartstore_finish_sync('${acquired[0][0]}',null);`);
    const priority = `select smartstore_begin_priority('${priorityLease}','${buyer}','${ticket}');`;
    const attempts = await Promise.all([session(priority),session(priority)]);
    assert.deepEqual(attempts.map(row=>JSON.parse(row).status).sort(),["leased","waiting"]);
    await sql(`select smartstore_finish_sync('${priorityLease}',null);`);
    assert.equal(await sql("select cursor_at::text from smartstore_sync_state;"),cursor);
    await sql("update smartstore_purchase_intents set last_attempt_at=now()-interval '26 seconds'; update smartstore_sync_state set last_priority_at=now()-interval '16 seconds';");
    assert.equal(JSON.parse(await sql(priority)).status,"leased");
    await sql(`select smartstore_finish_sync('${priorityLease}',null);`);
    assert.equal(JSON.parse(await sql(priority)).status,"exhausted");
    assert.equal(await sql("select smartstore_reserve_api_call(2,1,false);"),"t");
    assert.equal(await sql("select smartstore_reserve_api_call(2,1,false);"),"f");
    assert.equal(await sql("select smartstore_reserve_api_call(2,1,true);"),"t");
    assert.equal(await sql("select smartstore_reserve_api_call(2,1,true);"),"f");
    const scheduledLease = randomUUID();
    const scheduled = `select smartstore_begin_scheduled('${scheduledLease}');`;
    assert.equal(await sql(scheduled),"null");
    await sql("update smartstore_sync_state set batch_enabled=true,batch_interval_minutes=20,last_started_at=now()-interval '11 minutes';");
    assert.ok(JSON.parse(await sql(scheduled)).startedAt);
    await sql(`select smartstore_finish_sync('${scheduledLease}',null);`);
    await sql("update smartstore_sync_state set last_started_at=now()-interval '11 minutes';");
    assert.equal(await sql(scheduled),"null");
    await sql("update smartstore_purchase_intents set opened_at=now()-interval '31 minutes',last_priority_at=now()-interval '6 minutes',last_attempt_at=now()-interval '26 seconds'; update smartstore_sync_state set last_priority_at=now()-interval '16 seconds';");
    assert.equal(JSON.parse(await sql(priority)).status,"leased");
    await sql(`select smartstore_finish_sync('${priorityLease}',null);`);
    assert.equal(JSON.parse(await sql(priority)).status,"exhausted");
    const discoverLease = randomUUID();
    const discover = `select smartstore_begin_discovery('${discoverLease}','${other}');`;
    assert.equal(JSON.parse(await sql(discover)).status,"leased");
    await sql(`select smartstore_finish_sync('${discoverLease}',null); update smartstore_sync_state set last_started_at=now()-interval '11 minutes';`);
    assert.equal(JSON.parse(await sql(discover)).status,"waiting");
    const checked=()=>sql("select clock_timestamp()::text");
    const observe=(id,stamp,{ quantity=1, match="candidate", candidate=buyer, claim=false, payable=true }={})=>sql(`select smartstore_observe_order('${JSON.stringify({
      id,orderId:id,channel:"300",snapshot:{originId:"400",sellerCode:"FIXTURE",grantQuantity:quantity},
      status:"PAYED",claimSeen:claim,payable,paidAt:stamp,checkedAt:stamp,recipientKey:key,
      matchStatus:match,candidateUserId:candidate
    })}'::jsonb);`);
    const approve=(id,stamp)=>`select smartstore_approve_order('${id}','${buyer}','${admin}','${stamp}');`;
    const grant=(id,stamp,user=buyer)=>`select smartstore_grant_order('${id}','${user}','${stamp}');`;
    const counts=()=>sql(`select (select count(*) from credit_grants where source='smartstore'),
      (select count(*) from credit_ledger where idempotency_key like 'smartstore-purchase:%'),
      (select coalesce(sum(remaining),0) from credit_grants where source='smartstore');`);

    let t=await checked();await observe("200",t);
    await assert.rejects(session(grant("200",t)),/OWNERSHIP_REVIEW_REQUIRED/);
    await sql(approve("200",t));
    const same = await Promise.all([session("begin;"+grant("200",t)+"select pg_sleep(0.2);commit;"),session(grant("200",t))]);
    assert.equal(same.filter(result=>result.includes('"granted"')).length,1);
    assert.equal(same.filter(result=>result.includes('"already_granted"')).length,1);
    assert.equal(await sql(`select count(*) from generate_series(1,100) where smartstore_grant_order('200','${buyer}','${t}')->>'status'='already_granted';`),"100");
    assert.equal(await counts(),"1|1|1");

    t=await checked();await observe("201",t,{quantity:3});await sql(approve("201",t));
    const cross = await Promise.allSettled([session(grant("201",t)),session(grant("201",t,other))]);
    assert.equal(cross[0].status,"fulfilled");assert.equal(cross[1].status,"rejected");
    assert.match(cross[1].reason.message,/RECIPIENT_NOT_VERIFIED|ORDER_ALREADY_ASSIGNED/);
    assert.equal(await counts(),"2|2|4");

    t=await checked();await observe("202",t);await sql(approve("202",t));
    await sql(`create function fail_ledger() returns trigger language plpgsql as $$begin raise exception 'TEST_ROLLBACK'; end $$;
      create trigger fail_ledger before insert on credit_ledger for each row execute function fail_ledger();`);
    await assert.rejects(session(grant("202",t)),/TEST_ROLLBACK/);
    assert.equal(await counts(),"2|2|4");
    assert.equal(await sql("select grant_id is null and user_id is null from smartstore_orders where product_order_id='202'"),"t");
    await sql("drop trigger fail_ledger on credit_ledger");
    assert.match(await sql(grant("202",t)),/"granted"/);
    assert.equal(await counts(),"3|3|5");
    assert.equal(await sql("select count(*) from credit_admin_audit"),"3");

    t=await checked();await observe("203",t,{match:"unmatched",candidate:null});
    await assert.rejects(session(approve("203",t)),/OWNERSHIP_APPROVAL_REJECTED/);
    await sql(`select smartstore_reconcile_recipient('${buyer}');`);
    assert.equal(await sql("select match_status from smartstore_orders where product_order_id='203';"),"candidate");
    t=await checked();await observe("204",t,{claim:true});
    await assert.rejects(session(grant("204",t)),/ORDER_NOT_PAYABLE/);
    t=await checked();await observe("205",t);await sql(approve("205",t));
    await sql(`insert into smartstore_recipient_identities(user_id,recipient_key) values ('${other}','${key}') on conflict(user_id) do update set recipient_key=excluded.recipient_key;`);
    await assert.rejects(session(grant("205",t)),/RECIPIENT_NOT_VERIFIED/);
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_grant_order(text,uuid,timestamptz)','execute')"),"f");
    await assert.rejects(session("set role authenticated; select * from public.smartstore_orders;"),/permission denied/);

    const manual=await sql(`select credit_issue_admin('${other}','${admin}',2,now()+interval '1 day','fixture manual');`);
    assert.equal(await sql(`select credit_revoke_admin('${manual}','${admin}',1,'fixture revoke');`),"1");
    await sql(`insert into events(owner_id,kind,slug,title) values('${other}','wedding','fixture','Fixture');`);
    assert.match(await sql(`select credit_publish_invitation('${other}','fixture',(select updated_at from events where slug='fixture'),'{}');`),/"published"/);
    assert.equal(await sql(`select remaining from credit_grants where id='${manual}';`),"0");
    assert.equal(await sql(`select count(*) from credit_ledger where action='spend' and grant_id='${manual}';`),"1");
    assert.equal(await sql(`select g.expires_at=((o.paid_at at time zone 'Asia/Seoul')+interval '5 years') at time zone 'Asia/Seoul'
      from smartstore_orders o join credit_grants g on g.id=o.grant_id where o.product_order_id='200';`),"t");
    await sql(`insert into events(owner_id,kind,slug,title) values('${buyer}','wedding','fixture-purchase','Fixture purchase');`);
    await sql(`select credit_publish_invitation('${buyer}','fixture-purchase',(select updated_at from events where slug='fixture-purchase'),'{}');`);
    assert.equal(await sql("select remaining from credit_grants where id=(select grant_id from smartstore_orders where product_order_id='200');"),"0");

    const phone="c".repeat(64), otherPhone="d".repeat(64);
    const record=(user,k,p)=>sql(`select smartstore_record_recipient('${user}',${k ? "'"+k+"'" : "null"},${p ? "'"+p+"'" : "null"});`);
    const auto=(order,stamp,user=buyer)=>`select smartstore_grant_recipient_order('${order}','${user}','${stamp}');`;
    const automaticOrder=(id,stamp,{paidAt=stamp,who=buyer,k=key,p=phone,quantity=1,status="PAYED",claimSeen=false}={})=>
      sql(`select smartstore_observe_recipient_order('${JSON.stringify({id,orderId:id,channel:"300",
        snapshot:{originId:"400",sellerCode:"FIXTURE",grantQuantity:quantity,quantity,paidAmount:quantity*1000},status,claimSeen,payable:true,
        checkedAt:stamp,paidAt,recipientKey:k,recipientPhoneKey:p,matchStatus:who?"candidate":"unmatched",candidateUserId:who
      })}'::jsonb);`);
    await record(buyer,key,phone);
    await record(other,otherKey,otherPhone);
    t=await checked();await automaticOrder("300",t);
    const race=await Promise.all([session(auto("300",t)),session(auto("300",t))]);
    assert.deepEqual(race.map(result=>JSON.parse(result).status).sort(),["already_granted","granted"]);
    assert.equal(await sql(`select count(*) from generate_series(1,100) where smartstore_grant_recipient_order('300','${buyer}','${t}')->>'status'='already_granted';`),"100");
    await assert.rejects(session(auto("300",t,other)),/ORDER_ALREADY_ASSIGNED/);
    assert.equal(await sql("select grant_method from smartstore_orders where product_order_id='300';"),"recipient");

    t=await checked();await automaticOrder("301",t,{quantity:2});
    assert.match(await sql(auto("301",t)),/"granted"/);
    assert.equal(await sql("select count(*) from credit_ledger where idempotency_key in ('smartstore-purchase:300','smartstore-purchase:301');"),"2");
    const firstLogin=randomUUID(), firstKey="e".repeat(64), firstPhone="f".repeat(64);
    await sql(`insert into auth.users(id) values('${firstLogin}');`);
    const paidAt=await sql("select (now()-interval '1 day')::text");
    t=await checked();await automaticOrder("302",t,{paidAt,who:null,k:firstKey,p:firstPhone});
    await record(firstLogin,firstKey,firstPhone);
    await sql(`select smartstore_reconcile_recipient('${firstLogin}');`);
    assert.match(await sql(auto("302",t,firstLogin)),/"granted"/);

    const beforeHold = await counts();
    await record(other,otherKey,phone);
    t=await checked();await automaticOrder("303",t);
    assert.match(await sql(auto("303",t)),/shared_or_reassigned_phone/);
    await record(other,key,phone);
    t=await checked();await automaticOrder("304",t,{who:null});
    assert.match(await sql(auto("304",t)),/identity_mismatch/);
    await record(other,otherKey,otherPhone);
    t=await checked();await automaticOrder("305",t);
    assert.match(await sql(auto("305",t)),/shared_or_reassigned_phone/);
    await sql("update smartstore_recipient_history set retired_at=now()-interval '91 days';");
    await sql(`update smartstore_recipient_identities set observed_at=now()-interval '31 days' where user_id='${buyer}';`);
    t=await checked();await automaticOrder("306",t);
    assert.match(await sql(auto("306",t)),/stale_or_changed_profile/);
    await record(buyer,key,phone);
    await sql(`update auth.users set banned_until=now()+interval '1 day' where id='${buyer}';`);
    t=await checked();await automaticOrder("307",t);
    assert.match(await sql(auto("307",t)),/inactive_member/);
    await sql(`update auth.users set banned_until=null,raw_user_meta_data='{"mobile":"fixture-change"}' where id='${buyer}';`);
    t=await checked();await automaticOrder("308",t);
    const after = await checked();await automaticOrder("308",after,{paidAt:t,k:otherKey,p:otherPhone});
    assert.match(await sql(auto("308",after)),/recipient_changed/);
    t=await checked();await automaticOrder("309",t,{claimSeen:true,status:"CANCELED"});
    await assert.rejects(session(auto("309",t)),/ORDER_NOT_PAYABLE/);
    t=await checked();await automaticOrder("310",t);
    await sql(`create trigger fail_ledger before insert on credit_ledger for each row execute function fail_ledger();`);
    await assert.rejects(session(auto("310",t)),/TEST_ROLLBACK/);
    assert.equal(await counts(),beforeHold);
    assert.equal(await sql("select grant_id is null and user_id is null from smartstore_orders where product_order_id='310'"),"t");
    await sql("drop trigger fail_ledger on credit_ledger");
    assert.match(await sql(auto("310",t)),/"granted"/);
    const paidBeforeChange=await checked();
    await record(buyer,otherKey,otherPhone);
    await record(buyer,key,phone);
    t=await checked();await automaticOrder("311",t,{paidAt:paidBeforeChange});
    assert.match(await sql(auto("311",t)),/stale_or_changed_profile/);
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_grant_recipient_order(text,uuid,timestamptz)','execute')"),"f");
    const refundCall = (id, action, lock = "null", evidence = null, stamp = "clock_timestamp()") =>
      `select smartstore_manage_refund('${id}','${admin}','${action}',${lock},${stamp},'${JSON.stringify(evidence)}')->>'status';`;
    const lockOf = id => sql(`select refund_lock_id from credit_grants where id=(select grant_id from smartstore_orders where product_order_id='${id}');`);
    const full = {state:"full_cancel",claimId:"9500",initialQuantity:2,initialAmount:2000};
    assert.equal(await sql(refundCall("200","lock")),"refund_review_used");
    assert.equal(await sql(refundCall("301","settle","null",full)),"refund_review");
    assert.equal(await sql(refundCall("301","lock")),"refund_locked");
    const firstLock = await lockOf("301");
    assert.equal(await sql(refundCall("301","unlock","'"+firstLock+"'",{...full,state:"pending"})),"refund_unlock_blocked");
    assert.equal(await sql(refundCall("301","settle","'"+firstLock+"'",{...full,state:"review"})),"refund_review");
    const grantState=()=>sql("select jsonb_build_array(g.quantity,g.remaining,g.expires_at,(select count(*) from credit_ledger l where l.grant_id=g.id)) from credit_grants g join smartstore_orders o on o.grant_id=g.id where o.product_order_id='301'");
    const beforeUnlock=await grantState();
    assert.equal(await sql(refundCall("301","unlock","'"+firstLock+"'",{...full,state:"unchanged"})),"refund_unlocked");
    assert.equal(await grantState(),beforeUnlock);
    assert.equal(await sql(refundCall("301","lock")),"refund_locked");
    const finalLock = await lockOf("301");
    assert.notEqual(finalLock,firstLock);
    assert.equal(await sql(refundCall("301","settle","'"+firstLock+"'",full)),"refund_stale");
    assert.equal(await sql(refundCall("301","settle","'"+finalLock+"'",full,"now()-interval '2 minutes'")),"refund_stale");
    assert.equal(await sql(refundCall("301","settle","'"+finalLock+"'",{...full,completedAt:"2026-01-01T00:00:00Z"})),"refund_review");
    const settle = refundCall("301","settle","'"+finalLock+"'",{...full,completedAt:await checked()});
    await sql("create trigger fail_ledger before insert on credit_ledger for each row execute function fail_ledger()");
    await assert.rejects(session(settle),/TEST_ROLLBACK/);
    assert.equal(await lockOf("301"),finalLock);
    assert.equal(await sql("select refunded_at is null from smartstore_orders where product_order_id='301'"),"t");
    await sql("drop trigger fail_ledger on credit_ledger");
    assert.deepEqual((await Promise.all([session(settle),session(settle)])).sort(),["already_refunded","refund_revoked"]);
    assert.equal(await sql("select count(*),sum(amount) from credit_ledger where idempotency_key='smartstore-refund:301'"),"1|-2");
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_manage_refund(text,uuid,text,uuid,timestamptz,jsonb)','execute')"),"f");

    // Lock and publication share the member mutex. Only the other grant can fund this event.
    await sql(`insert into events(owner_id,kind,slug,title) values('${firstLogin}','wedding','refund-race','Fixture');
      update credit_grants set expires_at=now()+interval '1 day' where id=(select grant_id from smartstore_orders where product_order_id='302');`);
    const alternate = await sql(`select credit_issue_admin('${firstLogin}','${admin}',1,now()+interval '2 days','fixture alternate');`);
    const publish = `select credit_publish_invitation('${firstLogin}','refund-race',(select updated_at from events where slug='refund-race'),'{}');`;
    await Promise.all([
      session(`begin; select pg_advisory_xact_lock(hashtextextended('${firstLogin}',8675309));` + refundCall("302","lock") + "select pg_sleep(0.2); commit;"),
      delay(80).then(()=>session(publish)),
    ]);
    assert.equal(await sql(`select count(*) from credit_ledger where action='spend' and grant_id='${alternate}';`),"1");

    const reviewer=randomUUID(), reviewKey="1".repeat(64), reviewPhone="2".repeat(64);
    await sql(`insert into auth.users(id) values('${reviewer}');`);
    await record(reviewer,reviewKey,reviewPhone);
    const submitReview = (id,evidence,user=reviewer) =>
      `select smartstore_review_submit('${user}','${id}','${evidence}') ->> 'status';`;
    const decideReview = (id,evidence,action,actor=admin) =>
      `select smartstore_review_decide((select id from smartstore_review_applications where product_order_id='${id}'),'${evidence}','${actor}','${action}',
        'fixture reason',${action==="revoke"?"clock_timestamp()":"(select checked_at from smartstore_orders where product_order_id='"+id+"')"});`;
    async function reviewPurchase(id,publish=true) {
      const revision=await checked();
      await automaticOrder(id,revision,{who:reviewer,k:reviewKey,p:reviewPhone});
      assert.match(await sql(auto(id,revision,reviewer)),/"granted"/);
      if (publish) {
        const slug="review-"+id;
        await sql(`insert into events(owner_id,kind,slug,title) values('${reviewer}','wedding','${slug}','Review fixture');
          select credit_publish_invitation('${reviewer}','${slug}',(select updated_at from events where slug='${slug}'),'{}');`);
      }
    }
    async function confirmPurchase(id) {
      await sql(`update smartstore_orders set order_status='PURCHASE_DECIDED',confirmed_at=clock_timestamp(),checked_at=clock_timestamp() where product_order_id='${id}';`);
    }
    if (!withdrawalGate) await sql("set role fixture_migration; "+migration("202612110004_review_refresh_cooldown.sql")+"; reset role;");
    await reviewPurchase("400");
    const reserveReview=(id,who=reviewer)=>"select smartstore_reserve_review_refresh('"+who+"','"+id+"')->>'allowed';";
    assert.equal(await sql(reserveReview("400",other)),"null");
    assert.deepEqual((await Promise.all([session(reserveReview("400")),session(reserveReview("400"))])).sort(),["false","true"]);
    const deadline400=()=>sql("select review_refresh_until::text from smartstore_orders where product_order_id='400'");
    const deadline=await deadline400();
    assert.equal(await sql("select review_refresh_until-clock_timestamp() between interval '20 seconds' and interval '30 seconds' from smartstore_orders where product_order_id='400'"),"t");
    assert.equal(await sql(reserveReview("400")),"false");
    assert.equal(await deadline400(),deadline);
    await sql("update smartstore_orders set review_refresh_until=now()-interval '1 second' where product_order_id='400'");
    assert.equal(await sql(reserveReview("400")),"true");
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_reserve_review_refresh(uuid,text)','execute'),has_function_privilege('anon','public.smartstore_reserve_review_refresh(uuid,text)','execute'),has_function_privilege('service_role','public.smartstore_reserve_review_refresh(uuid,text)','execute')"),"f|f|t");
    const proof=randomUUID(), nextProof=randomUUID();
    assert.equal(await sql(submitReview("400",proof)),"closed");
    await sql(`update smartstore_review_settings set enabled=true,starts_on=(now() at time zone 'Asia/Seoul')::date+1,
      ends_on=(now() at time zone 'Asia/Seoul')::date+1,member_limit=1,validity_days=30;`);
    assert.equal(await sql(submitReview("400",proof)),"closed");
    await sql(`update smartstore_review_settings set starts_on=(now() at time zone 'Asia/Seoul')::date,
      ends_on=(now() at time zone 'Asia/Seoul')::date;`);
    assert.equal(await sql(submitReview("400",proof)),"ineligible");
    await confirmPurchase("400");
    assert.equal(await sql(submitReview("400",proof,other)),"ineligible");
    assert.equal(await sql(`select count(*) from smartstore_review_options('${reviewer}');`),"1");
    assert.deepEqual((await Promise.all([session(submitReview("400",proof)),session(submitReview("400",proof))])).sort(),["duplicate","submitted"]);
    assert.equal(await sql(decideReview("400",proof,"grant",reviewer)),"self_review");
    assert.equal(await sql(decideReview("400",proof,"reject")),"rejected");
    await reviewPurchase("401");
    assert.equal(await sql(reserveReview("401")),"true");
    await confirmPurchase("401");
    assert.equal(await sql(submitReview("401",randomUUID())),"limit");
    await reviewPurchase("402",false);
    await confirmPurchase("402");
    assert.equal(await sql(submitReview("402",randomUUID())),"ineligible");
    await sql(`update smartstore_orders set claim_seen=true where product_order_id='400';`);
    assert.equal(await sql(submitReview("400",nextProof)),"ineligible");
    await sql(`update smartstore_orders set claim_seen=false where product_order_id='400';`);
    assert.equal(await sql(submitReview("400",nextProof)),"submitted");
    assert.equal(await sql(decideReview("400",proof,"grant")),"stale");
    assert.equal(await sql("select count(*) from smartstore_review_evidence where deleted_at is null;"),"2");
    await sql(`select smartstore_review_remove_evidence('${proof}','${admin}');`);
    assert.equal(await sql(`select deleted_at is not null from smartstore_review_evidence where id='${proof}';`),"t");

    await sql("update smartstore_review_settings set enabled=false;");
    assert.equal(await sql(submitReview("401",randomUUID())),"closed");
    await confirmPurchase("400");
    await sql("create trigger fail_ledger before insert on credit_ledger for each row execute function fail_ledger()");
    await assert.rejects(session(decideReview("400",nextProof,"grant")),/TEST_ROLLBACK/);
    assert.equal(await sql("select status from smartstore_review_applications where product_order_id='400';"),"pending");
    await sql("drop trigger fail_ledger on credit_ledger");
    assert.deepEqual((await Promise.all([session(decideReview("400",nextProof,"grant")),session(decideReview("400",nextProof,"grant"))])).sort(),["already_processed","granted"]);
    assert.equal(await sql("select count(*),sum(amount) from credit_ledger where idempotency_key='smartstore-review:400';"),"1|1");
    assert.equal(await sql(`select g.source,g.expires_at between a.reviewed_at+interval '30 days'-interval '1 second'
      and a.reviewed_at+interval '30 days' from smartstore_review_applications a join credit_grants g on g.id=a.grant_id;`),"promotion|t");
    assert.equal(await sql(decideReview("400",nextProof,"revoke")),"revoked");
    assert.equal(await sql(decideReview("400",nextProof,"revoke")),"already_revoked");
    assert.equal(await sql("select count(*) from credit_ledger where idempotency_key='smartstore-review-refund:400';"),"1");

    assert.equal(await sql(refundCall("402","lock")),"refund_locked");
    const returnLock = await lockOf("402");
    const returnedEvidence = {state:"full_return",claimId:"9501",initialQuantity:1,initialAmount:1000};
    assert.equal(await sql(refundCall("402","settle","'"+returnLock+"'",{...returnedEvidence,
      completedAt:await sql("select (clock_timestamp()-interval '10 minutes')::text;")})),"refund_review");
    assert.equal(await lockOf("402"),returnLock);
    const settleReturn = refundCall("402","settle","'"+returnLock+"'",{...returnedEvidence,completedAt:await checked()});
    assert.equal(await sql(settleReturn),"refund_revoked");
    assert.equal(await sql(settleReturn),"already_refunded");
    assert.equal(await sql(`select order_status,claim_type,claim_status,refunded_at is not null,g.remaining,g.refund_lock_id is null
      from smartstore_orders o join credit_grants g on g.id=o.grant_id where product_order_id='402';`),"RETURNED|RETURN|RETURN_DONE|t|0|t");
    assert.equal(await sql("select count(*),sum(amount) from credit_ledger where idempotency_key='smartstore-refund:402';"),"1|-1");

    // TEST B-shaped order: historical claim and old refund review, but purchase grant already spent on publication.
    await sql(`update smartstore_review_settings set enabled=true,member_limit=3;
      update smartstore_orders set claim_seen=true,claim_type='RETURN',claim_status='RETURN_REQUEST',payable=false,
        confirmed_at=null,refund_review_reason='used' where product_order_id='401';`);
    const option401=()=>sql(`select count(*) from smartstore_review_options('${reviewer}') where product_order_id='401';`);
    const order401=()=>sql(`select claim_seen,payable,review_return_withdrawal_verified,
      refund_review_reason is null,confirmed_at is not null
      from smartstore_orders where product_order_id='401';`);
    const observe401=async(overrides={})=>{
      const value=await checked();
      const row=JSON.parse(await sql("select snapshot from smartstore_orders where product_order_id='401';"));
      const payload={id:"401",orderId:"401",channel:"300",status:"PURCHASE_DECIDED",claimType:"RETURN",claimStatus:"RETURN_REJECT",
        confirmedAt:value,checkedAt:value,claimSeen:true,payable:false,returnWithdrawalVerified:true,snapshot:row,
        recipientKey:reviewKey,recipientPhoneKey:reviewPhone,matchStatus:"candidate",candidateUserId:reviewer,...overrides};
      return sql(`select smartstore_observe_recipient_order('${JSON.stringify(payload)}'::jsonb);`);
    };
    assert.equal(await option401(),"0");
    const purchaseSpendBefore=await sql("select count(*) from credit_ledger l join smartstore_orders o on o.grant_id=l.grant_id where o.product_order_id='401' and l.action in ('grant','spend');");
    assert.equal(purchaseSpendBefore,"2");
    await observe401();
    assert.equal(await order401(),"t|f|t|t|t");
    assert.equal(await option401(),"1");
    await observe401({claimStatus:"RETURN_REQUEST",returnWithdrawalVerified:false});
    assert.equal(await option401(),"0");
    await observe401();
    assert.equal(await option401(),"1");
    await sql("update credit_grants set refund_lock_id=gen_random_uuid() where id=(select grant_id from smartstore_orders where product_order_id='401');");
    assert.equal(await option401(),"0");
    await sql("update credit_grants set refund_lock_id=null where id=(select grant_id from smartstore_orders where product_order_id='401');");
    await observe401({snapshot:{quantity:1,paidAmount:990}});
    assert.equal(await option401(),"0");
    await observe401();
    assert.equal(await option401(),"1");
    assert.equal(await sql("select count(*) from credit_ledger l join smartstore_orders o on o.grant_id=l.grant_id where o.product_order_id='401' and l.action in ('grant','spend');"),purchaseSpendBefore);
    assert.equal(await sql(`select count(*) from smartstore_review_options('${reviewer}') where product_order_id='402';`),"0");
    assert.equal(await sql("select count(*) from credit_ledger where idempotency_key='smartstore-refund:402';"),"1");
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_review_options(uuid)','execute')"),"f");
    await assert.rejects(session("set role authenticated; select * from public.smartstore_review_evidence;"),/permission denied/);
    await sql("insert into storage.objects values ('review-evidence','private.webp'),('template-assets','public.webp');");
    assert.equal(await sql("set role authenticated; select name from storage.objects order by name;"),"public.webp");
    assert.equal(await sql("set role anon; select name from storage.objects order by name;"),"public.webp");
    assert.equal(await sql("select public,file_size_limit,allowed_mime_types[1] from storage.buckets where id='review-evidence';"),"f|524288|image/webp");
    await assert.rejects(session("set role authenticated; insert into storage.objects values ('review-evidence','upload.webp');"),/row-level security/);

    // A trusted server decision only relaxes actor equality, never order eligibility.
    const selfProof=randomUUID(), replacement=randomUUID();
    const selfDecision=(key,action)=>decideReview("401",key,action,reviewer).replace(/\);$/,",true);");
    assert.equal(await sql(submitReview("401",selfProof)),"submitted");
    assert.equal(await sql(decideReview("401",selfProof,"reject",reviewer)),"self_review");
    assert.equal(await sql(selfDecision(selfProof,"reject")),"rejected");
    assert.equal(await sql(submitReview("401",replacement)),"submitted");
    await observe401({claimStatus:"RETURN_REQUEST",returnWithdrawalVerified:false});
    assert.equal(await sql(selfDecision(replacement,"grant")),"ineligible");
    await observe401();
    const grantSelf=selfDecision(replacement,"grant");
    assert.deepEqual((await Promise.all([session(grantSelf),session(grantSelf)])).sort(),["already_processed","granted"]);
    assert.equal(await sql(selfDecision(replacement,"revoke")),"self_review");
    assert.equal(await sql("select count(*),sum(amount) from credit_ledger where idempotency_key='smartstore-review:401' and actor_id=user_id;"),"1|1");
    assert.equal(await sql("select count(*) from credit_admin_audit where actor_id=target_user_id and action in ('grant','review_rejected') and target_user_id='"+reviewer+"';"),"2");
    assert.equal(await sql("select a.reviewed_by=a.user_id,g.quantity=a.reward_quantity,g.expires_at between a.reviewed_at+interval '30 days'-interval '1 second' and a.reviewed_at+interval '30 days' from smartstore_review_applications a join credit_grants g on g.id=a.grant_id where a.product_order_id='401';"),"t|t|t");

    // Only a committed recipient grant for a no-delivery order can acquire a dispatch lease.
    const beginDispatch = (orderId,lease) => `select smartstore_begin_dispatch('${orderId}','${lease}')->>'status';`;
    const dispatchLeases = [randomUUID(),randomUUID()];
    await sql(`update smartstore_orders set snapshot=snapshot||'{"deliveryMethod":"NOTHING"}'::jsonb
      where product_order_id in ('200','300','310');`);
    assert.equal(await sql(beginDispatch("200",dispatchLeases[0])),"dispatch_ineligible");
    assert.equal(await sql(beginDispatch("309",dispatchLeases[0])),"dispatch_ineligible");
    const acquiring = await Promise.all(dispatchLeases.map(lease=>session(beginDispatch("310",lease))));
    assert.deepEqual([...acquiring].sort(),["dispatch_leased","dispatch_waiting"]);
    const winner=dispatchLeases[acquiring.indexOf("dispatch_leased")], loser=dispatchLeases.find(id=>id!==winner);
    assert.equal(await sql(`select smartstore_dispatch_ready('310','${winner}');`),"t");
    await sql("update smartstore_orders set claim_seen=true where product_order_id='310';");
    assert.equal(await sql(`select smartstore_dispatch_ready('310','${winner}');`),"f");
    await sql("update smartstore_orders set claim_seen=false where product_order_id='310';");
    assert.equal(await sql(`select smartstore_finish_dispatch('310','${loser}','sent');`),"f");
    assert.equal(await sql(`select smartstore_finish_dispatch('310','${winner}','uncertain','DISPATCH_COMMERCE_TRANSPORT');`),"t");
    assert.equal(await sql(beginDispatch("310",loser)),"dispatch_waiting");
    await sql("update smartstore_orders set dispatch_lease_until=clock_timestamp()-interval '1 second',order_status='DELIVERED' where product_order_id='310';");
    assert.equal(await sql(beginDispatch("310",loser)),"dispatch_sent");
    assert.equal(await sql(beginDispatch("310",winner)),"dispatch_sent");
    assert.equal(await sql("select count(*) from credit_ledger where idempotency_key='smartstore-purchase:310';"),"1");
    assert.equal(await sql("select has_function_privilege('authenticated','public.smartstore_begin_dispatch(text,uuid)','execute')"),"f");

    // The pre-existing duplicates must survive installation and remain login-capable.
    if (!withdrawalGate) await sql("alter table auth.users add column email text");
    const signup=(id,name="홍 길동",mobile="010-1234-5678") =>
      "insert into auth.users(id,email,raw_user_meta_data) values(gen_random_uuid(),'naver-"+id+"@accounts.dear-day.com','"+
      JSON.stringify({name,mobile})+"');";
    await sql(signup("a")+signup("b"));
    if (!withdrawalGate) await sql(migration("202612110001_naver_signup_settings.sql"));
    await sql(migration("202612110002_naver_signup_guard.sql"));
    for(const id of ["a","b"]) assert.equal(await sql("select naver_login_access('naver-"+id+"@accounts.dear-day.com')->>'user_id' is not null"),"t");
    await assert.rejects(sql(signup("closed","이름")),/NAVER_SIGNUP_CLOSED/);
    await sql("update naver_signup_settings set enabled=true");
    assert.equal(await sql("select naver_signup_duplicate('홍 길동','01012345678',null)"),"t");
    await assert.rejects(sql(signup("c"," 홍  길동 ","+82 10 1234 5678")),/NAVER_SIGNUP_DUPLICATE/);
    await assert.rejects(sql(signup("missing","이름","")),/NAVER_SIGNUP_PROFILE_REQUIRED/);
    await sql(signup("d","홍 길동","01077778888")+signup("e","김이름"));
    const results=await Promise.allSettled(["f","g"].map(id=>session("begin;"+signup(id,"동시가입")+"select pg_sleep(0.2);commit;")));
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    assert.match(results.find(r=>r.status==="rejected").reason.message,/NAVER_SIGNUP_DUPLICATE/);
    assert.equal(await sql("select count(*) from auth.users where email like 'naver-%'"),"5");
    assert.equal(await sql("select has_function_privilege('authenticated','public.naver_signup_duplicate(text,text,text)','execute')"),"f");
  } finally {
    if (containerStarted) docker(["rm","--force",container]);
    if (server && server.exitCode === null) {
      try { run("pg_ctl",["-D",data,"-m","fast","-w","stop"]); }
      catch { server.kill(); }
      await closed;
    }
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

const chrome = process.env.TEST_CHROMIUM_PATH;
test("PC and mobile Chromium: save before navigation, preserve input, refresh on return", {
  skip: !chrome || !fs.existsSync(chrome), timeout: 45000,
}, async () => {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: chrome, headless: true, timeout: 15000 });
  const source = fs.readFileSync(new URL("../lib/smartstore-config.js", import.meta.url),"utf8")
    .replace(/^import .+;\r?\n/gm,"").replaceAll("export ","");
  const policy = fs.readFileSync(new URL("../lib/smartstore/purchase-policy.js", import.meta.url),"utf8").replaceAll("export ","");
  const productUrl = fs.readFileSync(new URL("../lib/smartstore/product-url.js", import.meta.url),"utf8").replaceAll("export ","");
  const target = "https://smartstore.naver.com/mock/products/300";
  try {
    for (const width of [1366,390]) {
      const context = await browser.newContext({viewport:{width,height:800},isMobile:width===390,hasTouch:width===390});
      const events = [];
      let confirmed = false;
      let followUp = false;
      let attempts = 0;
      let retryAfter = 30000;
      const lookup = () => ({enabled:true,orders:[],pending:false,purchaseTicket:"fixture-ticket",
        purchaseReturned:attempts>0,purchaseAutomaticDone:attempts>0,purchaseRetryAfterMs:retryAfter,purchaseConfirmed:confirmed,
        purchaseExpiresAt:Date.now()+1800000});
      await context.route("**/*", route => {
        const req = route.request(), url = req.url();
        if (url === target) { events.push("purchase"); return route.fulfill({body:"isolated checkout"}); }
        if (url.endsWith("/api/smartstore/purchase")) {
          if (req.method()==="POST") events.push("entry");
          return route.fulfill({json:{url:target,syncEnabled:true,ticket:req.method()==="POST"?"fixture-ticket":null}});
        }
        if (url.endsWith("/api/smartstore/orders")) {
          if(req.method()==="GET"){events.push("read");return route.fulfill({json:{...lookup(),
            ...(followUp ? {followUpTicket:"fixture-ticket"} : {})}});}
          assert.equal(req.method(),"POST");
          assert.equal(req.postDataJSON().ticket,"fixture-ticket");
          events.push("refresh");
          attempts++;
          return route.fulfill({json:{...lookup(),sync:{status:confirmed?"granted":"checked"}}});
        }
        if (!url.startsWith("http://fixture.local/")) return route.abort();
        return route.fulfill({contentType:"text/html; charset=utf-8",body:
          '<meta name="viewport" content="width=device-width"><input value="draft"><button>Buy</button>'});
      });
      const page = await context.newPage();
      await page.clock.install();
      await page.goto("http://fixture.local/");
      await page.exposeFunction("recordSave",()=>events.push("save"));
      await page.addScriptTag({content:
        'const sessionFetch=fetch;function getSupabaseBrowserClient(){return {auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}}};'+policy+productUrl+source+
        '; window.saveSucceeds=false; window.refreshCount=0; window.purchaseState=""; window.addEventListener("dearday:smartstore-refresh",()=>refreshCount++);'+
        'window.addEventListener("dearday:smartstore-purchase",e=>purchaseState=e.detail);'+
        'document.querySelector("button").onclick=()=>openSmartstorePurchase({save:async()=>{await recordSave();return window.saveSucceeds;}});'
      });
      page.on("dialog", dialog=>dialog.accept());
      const buy=page.getByRole("button",{name:"Buy",exact:true});
      const confirm=page.getByRole("button",{name:"N 이용권 구매하기"});
      await buy.click();
      await page.getByRole("dialog",{name:"이용권 구매 안내"}).waitFor();
      await page.getByRole("button",{name:"취소"}).click();
      await page.locator("#dd-purchase").waitFor({state:"detached"});
      assert.equal(context.pages().length,1);
      assert.deepEqual(events,[]);
      const failure = page.waitForEvent("dialog",{timeout:8000,predicate:dialog=>dialog.type()==="alert"});
      await buy.click();await confirm.click();
      await failure;
      assert.deepEqual(events,["save"]);
      await page.evaluate(()=>window.saveSucceeds=true);
      await buy.click();
      const [popup] = await Promise.all([page.waitForEvent("popup",{timeout:8000}),confirm.click()]);
      await popup.waitForURL(target,{timeout:8000});
      assert.deepEqual(events.slice(0,4),["save","save","entry","purchase"]);
      assert.equal(await popup.evaluate(()=>window.opener),null);
      await popup.close();
      await page.evaluate(()=>{window.dispatchEvent(new Event("focus"));document.dispatchEvent(new Event("visibilitychange"));});
      await page.waitForFunction(()=>window.refreshCount===1,undefined,{timeout:8000});
      assert.equal(events.filter(event=>event==="refresh").length,1);
      await page.waitForFunction(()=>window.purchaseState==="waiting",undefined,{timeout:8000});
      await page.evaluate(()=>{
        Object.defineProperty(document,"hidden",{configurable:true,value:true});
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.clock.fastForward(31000);
      assert.equal(events.filter(event=>event==="refresh").length,1);
      retryAfter = 15000;
      await page.evaluate(()=>{
        Object.defineProperty(document,"hidden",{configurable:true,value:false});
        document.dispatchEvent(new Event("visibilitychange"));
      });
      assert.equal(await page.evaluate(()=>window.purchaseState),"waiting");
      assert.equal(events.filter(event=>event==="refresh").length,1);
      await page.evaluate(()=>{
        history.pushState(null,"","/main");
        pauseSmartstorePurchaseOnNavigation();
      });
      await page.clock.fastForward(20000);
      assert.equal(events.filter(event=>event==="refresh").length,1);
      await page.evaluate(async()=>{
        history.pushState(null,"","/my-profile");
        await checkSmartstoreOnVisit();
      });
      assert.equal(await page.evaluate(()=>window.purchaseState),"waiting");
      await page.clock.fastForward(10000);
      assert.equal(events.filter(event=>event==="refresh").length,1);
      confirmed = true;
      await page.clock.fastForward(6000);
      assert.equal(events.filter(event=>event==="refresh").length,1);
      await page.evaluate(()=>manuallyRefreshSmartstoreOrders("fixture-ticket"));
      await page.waitForFunction(()=>window.purchaseState==="confirmed",undefined,{timeout:8000});
      await page.evaluate(()=>checkSmartstoreOnVisit());
      assert.equal(events.filter(event=>event==="read").length,2);
      assert.equal(events.filter(event=>event==="refresh").length,2);
      followUp = true;
      await page.evaluate(()=>checkSmartstoreOnVisit());
      assert.equal(events.filter(event=>event==="refresh").length,3);
      assert.equal(await page.evaluate(()=>window.purchaseState),"confirmed");
      assert.equal(await page.locator("input").inputValue(),"draft");
      assert.equal(page.url(),"http://fixture.local/my-profile");
      await context.close();
    }
  } finally { await browser.close(); }
});

const esbuildDir = process.env.TEST_ESBUILD_DIR;
test("purchase falls back only after a failed new tab and reuses checkout on return", {
  skip: !chrome || !fs.existsSync(chrome), timeout: 45000,
}, async () => {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: chrome, headless: true, timeout: 15000 });
  const scripts = ["smartstore/purchase-policy.js", "smartstore/product-url.js", "smartstore-config.js"]
    .map(file => fs.readFileSync(new URL("../lib/" + file, import.meta.url), "utf8")
      .replace(/^import .+;\r?\n/gm, "").replaceAll("export ", "")).join("\n");
  const origin = "http://fixture.local";
  const target = "https://smartstore.naver.com/mock/products/300";
  const ticket = "fixture-ticket";
  const slug = "invite-saved";
  try {
    for (const scenario of ["blocked", "replace-failed", "closed", "denied", "naver-android"]) {
      const editor = scenario === "replace-failed" || scenario === "naver-android";
      const context = await browser.newContext({
        ...(scenario === "naver-android" && { userAgent: "Android 17 NAVER(inapp; search; 100; 15.0)" }),
      });
      const purchases = [];
      const lookups = [];
      let returned = false;
      await context.route("**/*", route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.href === target) return route.fulfill({ body: "isolated checkout" });
        if (url.pathname === "/api/smartstore/purchase") {
          purchases.push(request.method());
          return route.fulfill({ status: scenario === "denied" ? 403 : 200,
            json: { url: target, syncEnabled: true, ticket } });
        }
        if (url.pathname === "/api/smartstore/orders") {
          if (request.method() === "POST") {
            const entry = request.postDataJSON();
            assert.equal(entry.ticket, ticket);
            lookups.push(entry.mode);
            returned = true;
          }
          return route.fulfill({ json: { enabled: true, purchaseTicket: ticket, purchaseReturned: returned,
            purchaseAutomaticDone: returned, purchaseExpiresAt: Date.now() + 1800000,
            purchaseRetryAfterMs: 0, sync: { status: "checked" } } });
        }
        if (url.origin !== origin) return route.abort();
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<input value="draft"><button>Buy</button>' });
      });
      const page = await context.newPage();
      await page.addInitScript({ content: `
        if (location.origin === ${JSON.stringify(origin)}) {
          const scenario = ${JSON.stringify(scenario)};
          const sessionFetch = fetch;
          function getSupabaseBrowserClient() { return {auth:{getSession:async()=>({data:{session:{access_token:"fixture",user:{id:"fixture-user"}}}})}} }
          window.openedUrls = [];
          window.open = url => {
            openedUrls.push(url);
            if (scenario === "replace-failed" || scenario === "closed") {
              return {closed:scenario === "closed",close(){this.closed=true;},location:{replace(){throw Error("mock blocked navigation");}}};
            }
            return null;
          };
          ${scripts}
          window.resumePurchase = checkSmartstoreOnVisit;
          window.manualPurchase = manuallyRefreshSmartstoreOrders;
          window.purchaseSnapshot = smartstorePurchaseSnapshot;
          document.addEventListener("DOMContentLoaded", () => {
            const input = document.querySelector("input");
            input.value = sessionStorage.getItem("saved-fixture-draft") || input.value;
            document.querySelector("button").onclick = () => openSmartstorePurchase({
              ${editor ? `save: async () => { sessionStorage.setItem("saved-fixture-draft",input.value); return "${slug}"; },` : ""}
            });
            if (hasBrowserPurchaseReturn()) void checkSmartstoreOnVisit();
          });
        }` });
      page.on("dialog", dialog => dialog.accept());
      await page.goto(origin + (editor ? "/create?resume=draft" : "/templates/fixture"));
      await page.locator("input").fill("edited draft");
      await page.getByRole("button", { name: "Buy", exact: true }).click();
      await page.getByRole("button", { name: "N 이용권 구매하기" }).click();
      if (scenario === "denied") {
        await page.locator("#dd-purchase").waitFor({ state: "detached" });
        assert.deepEqual(purchases, ["GET"]);
        assert.equal(page.url(), origin + "/templates/fixture");
        await context.close();
        continue;
      }
      if (scenario === "naver-android") {
        assert.deepEqual(await page.evaluate(() => window.openedUrls), []);
        await page.getByRole("button", { name: "스마트스토어 열기", exact: true }).click();
        assert.deepEqual(await page.evaluate(() => window.openedUrls), [target]);
      } else {
        assert.deepEqual(await page.evaluate(() => window.openedUrls), ["about:blank"]);
      }
      await Promise.all([page.waitForURL(target), page.getByRole("button", { name: "현재 탭에서 열기" }).click()]);
      assert.deepEqual(purchases, ["GET", "POST"]);
      await page.goBack();
      if (editor) {
        assert.equal(page.url(), origin + "/create?slug=" + slug);
        assert.equal(await page.locator("input").inputValue(), "edited draft");
      } else {
        assert.equal(page.url(), origin + "/templates/fixture");
      }
      await page.waitForFunction(() => window.purchaseSnapshot?.().data?.purchaseReturned);
      await page.evaluate(() => window.manualPurchase("fixture-ticket"));
      assert.deepEqual(lookups, ["automatic", "manual"]);
      assert.deepEqual(purchases, ["GET", "POST"]);
      await context.close();
    }
  } finally { await browser.close(); }
});

test("customer purchase controls share countdown, support and paid states across profile and editor", {
  skip: !chrome || !esbuildDir, timeout: 30000,
}, async () => {
  const { chromium } = await import("playwright-core");
  const esbuild = createRequire(import.meta.url)(esbuildDir);
  const bundle = await esbuild.build({
    stdin:{contents:`
      import {createRoot} from "react-dom/client";
      import CreditBalance from "./components/credit-balance";
      import SmartstorePurchases from "./components/smartstore-purchases";
      import {refreshSmartstoreOrders} from "./lib/smartstore-config";
      window.readPurchase=()=>refreshSmartstoreOrders();
      createRoot(document.querySelector("main")).render(location.pathname==="/editor"
        ? <CreditBalance variant="editor"/> : <SmartstorePurchases/>);
    `,loader:"jsx",resolveDir:process.cwd()},
    bundle:true,write:false,jsx:"automatic",loader:{".js":"jsx"},
    plugins:[{name:"customer-auth-fixture",setup(build) {
      build.onResolve({filter:/\/supabase\/browser$/},()=>({path:"browser",namespace:"fixture"}));
      build.onLoad({filter:/browser/,namespace:"fixture"},()=>({contents:`
        export const sessionFetch=(...args)=>fetch(...args);
        export const requestLogin=()=>{};
        export const getSupabaseBrowserClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}});
      `}));
    }}],
  });
  const browser = await chromium.launch({executablePath:chrome,headless:true});
  try {
    for (const [name,width] of [["profile",1366],["editor",390]]) {
      const page=await browser.newPage({viewport:{width,height:780}});
      page.setDefaultTimeout(6000);
      await page.clock.install();
      const errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      const state={purchaseManualAttempts:2,purchaseReturned:false,purchaseRetryAfterMs:1500,purchaseConfirmed:false};
      const purchaseExpiresAt=Date.now()+7*86400000;
      let requests=0;
      await page.route("**/*",route=>{
        const request=route.request(), url=new URL(request.url());
        if (url.origin!=="http://fixture.local") return route.abort();
        if (url.pathname==="/api/credits") return route.fulfill({json:{balance:0}});
        if (url.pathname==="/api/smartstore/orders") {
          if (request.method()==="POST") {
            assert.equal(request.postDataJSON().ticket,"fixture-ticket");
            assert.equal(request.postDataJSON().mode,"manual");
            requests++;
            Object.assign(state,{purchaseManualAttempts:2+requests,purchaseRetryAfterMs:1500});
          }
          return route.fulfill({json:{enabled:true,orders:[],purchaseTicket:"fixture-ticket",
            purchaseExpiresAt,...state}});
        }
        if (url.pathname===`/${name}`) return route.fulfill({contentType:"text/html",body:"<main></main>"});
        return route.abort();
      });
      const boot=async()=>{
        await page.addScriptTag({content:bundle.outputFiles[0].text});
        await page.evaluate(()=>window.readPurchase());
      };
      await page.goto(`http://fixture.local/${name}`);
      await boot();
      assert.deepEqual(errors,[]);
      const button=page.getByRole("button",{name:/구매 내역 확인/});
      assert.equal(await button.count(),0);
      state.purchaseReturned=true;
      state.purchaseVisibleUntil=await page.evaluate(()=>Date.now()+30*60000);
      await page.evaluate(()=>window.readPurchase());
      await button.waitFor();
      assert.match(await button.innerText(),/[12]초/);
      assert.equal(await button.isDisabled(),true);
      await page.evaluate(()=>window.dispatchEvent(new CustomEvent("dearday:smartstore-purchase",{detail:"checking"})));
      await page.getByText("구매 내역을 확인 중이에요. 초대장은 계속 편집할 수 있어요.").waitFor();
      assert.equal(await button.count(),0);
      await page.reload();
      await boot();
      await button.waitFor();
      assert.equal(await button.isDisabled(),true);
      await button.click();
      assert.equal(requests,1);
      const support=page.getByRole("link",{name:"문의하기"});
      await support.waitFor();
      assert.equal(await support.getAttribute("href"),"/my-inquiries");
      await button.click(); // A fourth manual check is allowed after the countdown.
      assert.equal(requests,2);
      await page.clock.fastForward(30*60000);
      await button.waitFor({state:"detached"});
      await support.waitFor({state:"detached"});
      assert.equal(await page.getByText(/결제 완료 후 30초 정도/).count(),0);
      await page.reload();
      await boot();
      assert.equal(await button.count(),0);
      assert.equal(await support.count(),0);
      state.purchaseVisibleUntil=await page.evaluate(()=>Date.now()+30*60000);
      state.purchaseManualAttempts=0;
      state.purchaseRetryAfterMs=0;
      await page.evaluate(()=>window.readPurchase());
      await button.waitFor();
      state.purchaseConfirmed=true;
      await page.evaluate(()=>window.readPurchase());
      await button.waitFor({state:"detached"});
      await page.close();
    }
  } finally { await browser.close(); }
});

test("administrator page: actual JSX with isolated product and order endpoints", {
  skip: !chrome || !esbuildDir, timeout: 30000,
}, async () => {
  const { chromium } = await import("playwright-core");
  const esbuild = createRequire(import.meta.url)(esbuildDir);
  const bundle = await esbuild.build({
    stdin:{contents:'import React from "react"; import {createRoot} from "react-dom/client"; import Page from "./app/admin/smartstore/page.js"; import CreditBalance from "./components/credit-balance.js"; createRoot(document.getElementById("root")).render(location.pathname==="/credits"?<CreditBalance variant="editor"/>:<Page/>);',loader:"jsx",resolveDir:process.cwd()},
    bundle:true,write:false,jsx:"automatic",loader:{".js":"jsx"},
    plugins:[{name:"local-auth-fixture",setup(build) {
      build.onResolve({filter:/lib\/supabase\/browser$/},()=>({path:"local-auth",namespace:"fixture"}));
      build.onLoad({filter:/local-auth/,namespace:"fixture"},()=>({contents:'export const sessionFetch=(...args)=>fetch(...args); export const getSupabaseBrowserClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}});'}));
    }}],
  });
  const browser = await chromium.launch({executablePath:chrome,headless:true});
  try {
    const page = await browser.newPage();
    const requests = [];
    const product = { channel_id:"300",origin_id:"400",seller_code:"FIXTURE",name:"Fixture 상품",event_kind:"wedding",
      purchase_url:"https://smartstore.naver.com/mock/products/300",credits_per_unit:1,sale_price:1000,active:true };
    const order = { order_id:"700",product_order_id:"800",snapshot:{name:product.name,paidAmount:1000,quantity:1,grantQuantity:1},
      order_status:"PAYED",match_status:"candidate",candidate_user_id:"fixture-user",approved_user_id:"fixture-user" };
    const batch = {batch_enabled:false,batch_interval_minutes:360,last_batch_started_at:null};
    await page.route("**/*",route=>{
      const request=route.request(), url=new URL(request.url());
      if (url.origin!=="http://fixture.local") return route.abort();
      if (url.pathname!=="/api/admin/smartstore") return route.fulfill({contentType:"text/html",body:"<div id=root></div>"});
      assert.equal(request.headers().authorization,"Bearer fixture");
      if (request.method()==="POST") {
        const body=request.postDataJSON(); requests.push(body);
        if(body.action==="sync") return route.fulfill({json:{status:"synced",segments:3,remainingSeconds:0,from:"2026-12-10T04:00:00Z",to:"2026-12-13T03:55:55Z",created:1,refreshed:2,held:0,grants:1,units:1,sent:1,dispatchFailed:0}});
        if(body.action==="product") Object.assign(product,body.product);
        if(body.action==="batch") Object.assign(batch,{batch_enabled:body.enabled,batch_interval_minutes:body.intervalMinutes});
        if(body.action==="retry"){
          Object.assign(order,{granted_at:"2026-12-10T04:45:15Z",grant_id:"fixture-grant",grant_method:"recipient",
            used:0,remaining:1,dispatch_status:"failed",dispatch_error:"DISPATCH_COMMERCE_HTTP_403"});
          order.snapshot.deliveryMethod="NOTHING";
        }
        if(body.action==="refund_lock" || body.action==="refund_unlock"){
          order.refundLocked = body.action==="refund_lock";
          return route.fulfill({json:{status:order.refundLocked?"refund_locked":"refund_unlocked"}});
        }
        if(body.action==="dispatch_retry"){
          Object.assign(order,{dispatch_status:"sent",dispatch_error:null});
          return route.fulfill({json:{status:"dispatch_sent"}});
        }
        if(body.action==="refund_settle"){
          Object.assign(order,{refundLocked:false,refunded_at:"2026-12-10T05:00:00Z",remaining:0});
          return route.fulfill({json:{status:"refund_revoked"}});
        }
        return route.fulfill({json:{status:body.action==="retry"?"granted":body.action==="product"?"saved":body.action==="batch"?"batch_saved":"synced"}});
      }
      requests.push(Object.fromEntries(url.searchParams));
      return route.fulfill({json:{products:[product],orders:[order],batch,dispatchEnabled:true,usage:{month:"2026-12",calls:4,limit:450,reserve:100}}});
    });
    await page.goto("http://fixture.local/");
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.getByRole("button",{name:/Fixture 상품.*· 활성/}).click();
    assert.equal(await page.getByLabel("원상품번호").inputValue(),"400");
    assert.equal(await page.getByLabel("채널상품번호").inputValue(),"300");
    assert.equal(await page.getByRole("checkbox",{name:"결혼식",exact:true}).isChecked(),true);
    await page.getByRole("checkbox",{name:"결혼식",exact:true}).uncheck();
    assert.equal(await page.getByRole("button",{name:"연동 설정 저장"}).isDisabled(),true);
    await page.getByRole("checkbox",{name:"모임·행사",exact:true}).check();
    await page.getByRole("checkbox",{name:"개업·오픈",exact:true}).check();
    await page.getByRole("checkbox",{name:"생일",exact:true}).check();
    await page.getByLabel("단위당 지급량").fill("2");
    await page.getByRole("button",{name:"연동 설정 저장"}).click();
    await page.getByRole("status").filter({hasText:"연동 설정 저장 완료"}).waitFor();
    const update=requests.find(r=>r.action==="product").product;
    assert.equal(update.event_kind,"gathering");
    assert.deepEqual(update.event_kinds,["gathering","opening","birthday"]);
    assert.equal(update.credits_per_unit,2);
    assert.equal(update.purchase_url,product.purchase_url);
    await page.setViewportSize({width:390,height:740});
    await page.getByRole("button",{name:/Fixture 상품.*· 활성/}).click();
    for(const name of ["모임·행사","개업·오픈","생일"])assert.equal(await page.getByRole("checkbox",{name,exact:true}).isChecked(),true);
    await page.getByRole("dialog",{name:"상품 연동 설정"}).getByRole("button",{name:/닫기/}).click();
    await page.setViewportSize({width:1280,height:800});
    await page.getByRole("button",{name:"+ 연동 상품 등록"}).click();
    assert.equal(await page.getByLabel("채널상품번호").inputValue(),"");
    await page.getByRole("dialog",{name:"상품 연동 설정"}).getByRole("button",{name:/닫기/}).click();
    await page.getByLabel("주문번호 또는 상품주문번호").fill("800");
    await page.getByLabel("처리 상태").selectOption("pending");
    await page.getByRole("button",{name:"검색"}).click();
    await page.getByRole("button",{name:"변경 주문 동기화"}).click();
    await page.getByRole("status").filter({hasText:"동기화 완료"}).waitFor();
    assert.ok(requests.some(r=>r.id==="800"&&r.filter==="pending"));
    assert.ok(requests.some(r=>r.action==="sync"));
    const report = page.getByLabel("동기화 상세 결과");
    await report.getByText(/3개 구간 처리 · 남은 범위 0분/).waitFor();
    const captures = process.env.TEST_SMARTSTORE_SCREENSHOT_DIR;
    if (captures) {
      await report.screenshot({path:captures+"/smartstore-admin-sync.png"});
      const mobile = await browser.newPage({viewport:{width:390,height:620},isMobile:true,hasTouch:true});
      await mobile.route("**/*",route=>{
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === "/api/credits") return route.fulfill({json:{balance:0}});
        if (pathname === "/naver-smartstore-icon.svg") return route.fulfill({path:"public/naver-smartstore-icon.svg"});
        if (pathname === "/credits") return route.fulfill({contentType:"text/html; charset=utf-8",body:'<meta name="viewport" content="width=device-width"><div id="root"></div>'});
        return route.abort();
      });
      await mobile.goto("http://fixture.local/credits");
      await mobile.addScriptTag({content:bundle.outputFiles[0].text});
      await mobile.getByText("발행 가능 0회").waitFor();
      await mobile.evaluate(()=>window.dispatchEvent(new CustomEvent("dearday:smartstore-purchase",{detail:"checking"})));
      await mobile.getByRole("status").filter({hasText:"구매 내역을 확인 중이에요."}).waitFor();
      await mobile.waitForFunction(()=>document.querySelector(".dd-credit-editor-purchase img").naturalWidth>0);
      await mobile.locator("#my-credits").screenshot({path:captures+"/smartstore-customer-check.png"});
      await mobile.close();
    }
    await page.getByLabel("정기 조회 사용").check();
    await page.getByLabel("실행 간격(분)").fill("120");
    await page.getByRole("button",{name:"정기 조회 설정 저장"}).click();
    await page.getByRole("status").filter({hasText:"정기 조회 설정 저장 완료"}).waitFor();
    assert.ok(requests.some(r=>r.action==="batch"&&r.enabled&&r.intervalMinutes===120));
    await page.getByRole("button",{name:"지급 재처리"}).click();
    await page.getByRole("status").filter({hasText:"지급 완료"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"지급 재처리"}).count(),0);
    assert.ok(requests.some(r=>r.action==="retry"&&r.id==="800"));
    await page.getByText("사용 0개 · 잔여 1개").waitFor();
    page.on("dialog", dialog=>dialog.accept());
    await page.getByText("DISPATCH_COMMERCE_HTTP_403").waitFor();
    await page.getByRole("button",{name:"발송 재처리"}).click();
    await page.getByText("발송 완료",{exact:true}).waitFor();
    assert.ok(requests.some(r=>r.action==="dispatch_retry"&&r.id==="800"));
    assert.equal(await page.getByRole("button",{name:"발송 재처리"}).count(),0);
    await page.getByRole("button",{name:"환불 전 사용 잠금"}).click();
    await page.getByText("환불 처리 중 · 사용 잠금").waitFor();
    await page.getByRole("button",{name:"환불 실패·철회 확인 및 해제"}).click();
    await page.getByRole("button",{name:"환불 전 사용 잠금"}).click();
    await page.getByRole("button",{name:"환불 확인 및 회수"}).click();
    await page.getByText("환불 회수 완료",{exact:true}).waitFor();
    assert.deepEqual(requests.filter(r=>r.action?.startsWith("refund_")).map(r=>[r.action,r.id]),
      [["refund_lock","800"],["refund_unlock","800"],["refund_lock","800"],["refund_settle","800"]]);
  } finally { await browser.close(); }
});





test("review settings enforce KST boundaries and require confirmed operating parameters",()=>{
  const settings={enabled:true,home_banner:true,banner_text:"Fixture",starts_on:"2026-12-10",ends_on:"2026-12-11",
    reward_quantity:1,member_limit:2,validity_days:30};
  assert.deepEqual(reviewSettingsInput(settings),settings);
  assert.equal(reviewSettingsInput({...settings,member_limit:null}),null);
  assert.equal(reviewSettingsInput({...settings,ends_on:"2026-02-30"}),null);
  assert.equal(reviewOpen(settings,new Date("2026-12-09T14:59:59Z")),false);
  assert.equal(reviewOpen(settings,new Date("2026-12-09T15:00:00Z")),true);
  assert.equal(reviewOpen(settings,new Date("2026-12-11T15:00:00Z")),false);
  assert.equal(reviewOpen({...settings,enabled:false},new Date("2026-12-10T15:00:00Z")),false);
});

test("review pages: applicant history stays visible and the admin shows mixed bulk outcomes", {
  skip: !chrome || !esbuildDir, timeout:45000,
},async ()=>{
  const {chromium}=await import("playwright-core");
  const esbuild=createRequire(import.meta.url)(esbuildDir);
  const bundle=await esbuild.build({
    stdin:{contents:'import React from "react"; import {createRoot} from "react-dom/client"; import Admin from "./app/admin/review-events/page.js"; import Customer from "./app/review-event/page.js"; createRoot(document.getElementById("root")).render(location.pathname==="/admin"?<Admin/>:<Customer/>);',
      loader:"jsx",resolveDir:process.cwd()},bundle:true,write:false,jsx:"automatic",loader:{".js":"jsx"},
    outdir:"out",external:["/landing/*"],
    plugins:[{name:"review-auth-fixture",setup(build){
      build.onResolve({filter:/supabase\/browser$/},()=>({path:"fixture-auth",namespace:"fixture"}));
      build.onLoad({filter:/fixture-auth/,namespace:"fixture"},()=>({contents:`
        const client={auth:{
          getSession:async()=>({data:{session:{access_token:"fixture"}}}),
          onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
        }};
        export const sessionFetch=fetch, signOutByUser=async()=>client.auth.signOut(), requestLogin=()=>{throw Error("Unexpected login request")};
        export const getSupabaseBrowserClient=()=>client;`}));
    }}],
  });
  const browser=await chromium.launch({executablePath:chrome,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const settings={enabled:false,home_banner:true,banner_text:"Fixture",starts_on:"2026-12-10",ends_on:"2026-12-11",
      reward_quantity:1,member_limit:2,validity_days:30};
    const applications=["800","801"].map(order=>{
      const proof=randomUUID();
      return {id:randomUUID(),user_id:randomUUID(),product_order_id:order,evidence_key:proof,status:"pending",
        submitted_at:"2026-12-10T04:00:00Z",validity_days:30,reward_quantity:1,
        order:{snapshot:{name:"Fixture 상품",paidAmount:1000},order_status:"PURCHASE_DECIDED",confirmed_at:"2026-12-10T03:00:00Z"},
        evidence:[{id:proof,created_at:"2026-12-10T04:00:00Z",deleted_at:null}],
      };
    });
    let bulk;
    const css=bundle.outputFiles.find(file=>file.path.endsWith(".css")).text;
    await page.route("**/*",route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!=="http://fixture.local")return route.abort();
      if(!url.pathname.startsWith("/api/"))return route.fulfill({contentType:"text/html",body:`<style>${css}</style><div id=root></div>`});
      assert.equal(request.headers().authorization,"Bearer fixture");
      if(url.pathname==="/api/smartstore/reviews")return route.fulfill({json:{open:false,applications:[applications[0]],orders:[],options:[]}});
      if(request.method()==="POST"){
        bulk=request.postDataJSON();
        return route.fulfill({json:{results:[{id:applications[0].id,status:"granted"},{id:applications[1].id,status:"ineligible"}]}});
      }
      return route.fulfill({json:{settings,applications,counts:{pending:2,granted:0,rejected:0}}});
    });
    const openReview=async path=>{
      await page.goto("http://fixture.local/"+path);
      await page.addScriptTag({content:bundle.outputFiles.find(file=>file.path.endsWith(".js")).text});
    };
    await openReview("customer");
    await page.getByText("현재 신규 신청을 받지 않아요.").waitFor();
    await page.getByRole("heading",{name:"내 신청 내역"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"신청하기"}).count(),0);
    await page.locator(".rv-history").filter({hasText:"Fixture 상품"}).getByText("확인 대기",{exact:true}).waitFor();

    await page.setViewportSize({width:1200,height:850});
    await openReview("admin");
    await page.getByRole("button",{name:"상세 보기 · 심사"}).first().click();
    const modal=page.getByRole("dialog",{name:"리뷰 신청 상세"});
    const single=modal.getByRole("button",{name:"승인 및 이용권 지급"});
    await page.waitForFunction(()=>!document.querySelector('[role="dialog"] .re-danger')?.disabled);
    assert.equal(await modal.getByRole("button",{name:"반려"}).isEnabled(),true);
    assert.equal(await modal.getByText("본인 신청은 처리할 수 없음").count(),0);
    assert.equal(await single.isEnabled(),false);
    await modal.getByRole("checkbox").check();
    assert.equal(await single.isEnabled(),true);
    await modal.getByRole("button",{name:/닫기/}).click();
    await page.getByLabel("현재 목록 전체 선택").check();
    const pay=page.getByRole("button",{name:"선택 2건 · 이용권 2개 일괄 지급"});
    assert.equal(await pay.isEnabled(),false);
    await page.getByLabel(/실제 리뷰 작성과 주문 일치를 확인/).check();
    await pay.click();
    await page.getByText(/성공 1건.*실패 1건.*제외 0건/).waitFor();
    await page.getByText("801 · 구매확정·발행·환불 상태 재확인 필요").waitFor();
    assert.deepEqual(bulk,{action:"grant",reason:null,reviewVerified:true,
      targets:applications.map(item=>({id:item.id,revision:item.evidence_key}))});
  } finally {await browser.close();}
});

test("review evidence is decoded and only the owner or verified admin path can sign private objects",async()=>{
  const sharp=(await import("sharp")).default;
  const webp=await sharp({create:{width:16,height:16,channels:3,background:"#e3d3c8"}}).webp().toBuffer();
  const request=bytes=>new Request("http://fixture.local",{method:"POST",body:new Blob([bytes],{type:"image/webp"})});
  assert.ok((await reviewPhoto(request(webp))).length>0);
  await assert.rejects(reviewPhoto(request(new Uint8Array(524289))),/512KB/);
  await assert.rejects(reviewPhoto(request(new Uint8Array([1,2,3,4]))),/WebP/);

  const owner=randomUUID(), id=randomUUID(), other=randomUUID();
  let exists=true, signCalls=0;
  const query={
    select(){return this;},
    eq(key,value){assert.deepEqual([key,value],["id",id]);return this;},
    is(key,value){assert.deepEqual([key,value],["deleted_at",null]);return this;},
    async maybeSingle(){return {data:exists?{id,application:{user_id:owner}}:null};},
  };
  const db={
    from(name){assert.equal(name,"smartstore_review_evidence");return query;},
    storage:{from(bucket){
      assert.equal(bucket,"review-evidence");
      return {async createSignedUrl(path,seconds){
        assert.equal(path,owner+"/"+id+".webp");
        assert.equal(seconds,120);
        signCalls++;
        return {data:{signedUrl:"https://fixture.local/temporary-proof"}};
      }};
    }},
  };
  assert.equal(await reviewEvidenceUrl(db,id,other),null);
  assert.equal(await reviewEvidenceUrl(db,id,owner),"https://fixture.local/temporary-proof");
  assert.equal(await reviewEvidenceUrl(db,id),"https://fixture.local/temporary-proof");
  exists=false;
  assert.equal(await reviewEvidenceUrl(db,id,owner),null);
  assert.equal(signCalls,2);
});

test("commerce writes use official request envelopes and verify the target order acknowledgment",async()=>{
  await confirmProductOrder("200",async(path,body)=>{
    assert.match(path,/\/confirm$/);
    assert.deepEqual(body,{productOrderIds:["200"]});
    return {data:{successProductOrderInfos:[{productOrderId:"200"}],failProductOrderInfos:[]}};
  });
  await dispatchNoDelivery("200",async(path,body)=>{
    assert.match(path,/\/dispatch$/);
    assert.deepEqual(body,{dispatchProductOrders:[{productOrderId:"200",deliveryMethod:"NOTHING",dispatchDate:"2026-12-10T13:45:00.000+09:00"}]});
    return {data:{successProductOrderIds:["200"],failProductOrderInfos:[]}};
  },Date.parse("2026-12-10T04:45:00Z"));
  await assert.rejects(dispatchNoDelivery("200",async()=>({data:{successProductOrderIds:["999"],failProductOrderInfos:[]}})),/WRITE_RESPONSE/);
  await assert.rejects(confirmProductOrder("200",async()=>({data:{successProductOrderInfos:[],failProductOrderInfos:[{productOrderId:"200",code:"101009"}]}})),/101009/);
});

test("dispatch confirms then re-reads, leaves failed or ambiguous writes for retry, and skips completed orders",async()=>{
  const original=process.env.SMARTSTORE_DISPATCH_ENABLED;
  process.env.SMARTSTORE_DISPATCH_ENABLED="true";
  const events=[];
  const order={status:"dispatch_leased",orderId:"100",channelId:"300",snapshot:{originId:"400",sellerCode:"FIXTURE",quantity:1,paidAmount:1000}};
  const fixture=()=>({order:{orderId:"100",paymentDate:"2026-12-10T13:00:00+09:00"},productOrder:{
    productOrderId:"200",productId:"300",originalProductId:"400",sellerProductCode:"FIXTURE",placeOrderStatus:"NOT_YET",
    productOrderStatus:"PAYED",expectedDeliveryMethod:"NOTHING",quantity:1,initialQuantity:1,remainQuantity:1,
    totalPaymentAmount:1000,initialPaymentAmount:1000,remainPaymentAmount:1000,
  }});
  let row=fixture(), writeError, becameCanceled, localReady=true, saved;
  const db={rpc:async(name,args)=>{
    assert.equal(args.p_order,"200");
    if(name==="smartstore_begin_dispatch")return {data:order};
    if(name==="smartstore_dispatch_ready")return {data:localReady};
    if(name==="smartstore_finish_dispatch"){saved=args;return {data:true};}
    throw Error("UNEXPECTED_RPC");
  }};
  const deps={
    read:async ids=>{assert.deepEqual(ids,["200"]);events.push("read");return [row];},
    confirm:async()=>{events.push("confirm");row.productOrder.placeOrderStatus="OK";if(becameCanceled)row.productOrder.productOrderStatus="CANCELED";},
    dispatch:async()=>{events.push("dispatch");if(writeError)throw Error(writeError);row.productOrder.productOrderStatus="DELIVERED";},
  };
  try {
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_sent");
    assert.deepEqual(events.splice(0),["read","confirm","read","dispatch"]);
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_sent");
    assert.deepEqual(events.splice(0),["read"]);
    row=fixture();row.productOrder.placeOrderStatus="OK";writeError="COMMERCE_TRANSPORT";
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_uncertain");
    assert.equal(saved.p_error,"DISPATCH_COMMERCE_TRANSPORT");
    assert.deepEqual(events.splice(0),["read","dispatch"]);
    writeError=null;
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_sent");
    assert.deepEqual(events.splice(0),["read","dispatch"]);
    row=fixture();becameCanceled=true;
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_blocked");
    assert.deepEqual(events.splice(0),["read","confirm","read"]);
    row=fixture();row.productOrder.expectedDeliveryMethod="DELIVERY";
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_blocked");
    assert.deepEqual(events.splice(0),["read"]);
    row=fixture();localReady=false;
    assert.equal((await fulfillNoDelivery(db,"200",deps)).status,"dispatch_blocked");
    assert.deepEqual(events.splice(0),["read"]);
    process.env.SMARTSTORE_DISPATCH_ENABLED="false";
    assert.equal((await fulfillNoDelivery(null,"200",deps)).status,"dispatch_disabled");
  } finally {
    if(original===undefined)delete process.env.SMARTSTORE_DISPATCH_ENABLED;
    else process.env.SMARTSTORE_DISPATCH_ENABLED=original;
  }
});

test("only a newly committed recipient grant reaches the dispatch path",async()=>{
  const user=randomUUID();
  const flags={SMARTSTORE_DISPATCH_ENABLED:"true",SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED:"true",
    SMARTSTORE_IDENTITY_ENABLED:"true",SMARTSTORE_GRANTS_ENABLED:"true",DEARDAY_SMARTSTORE_TEST_USER_IDS:user};
  const previous=Object.fromEntries(Object.keys(flags).map(key=>[key,process.env[key]]));
  Object.assign(process.env,flags);
  const {grantRecipientOrder}=await import("../lib/smartstore/orders.js");
  const order={id:"200",candidateUserId:user,checkedAt:"fixture",snapshot:{deliveryMethod:"NOTHING"}};
  const calls=[];
  let result={error:{message:"ORDER_NOT_PAYABLE"}};
  const db={rpc:async(name)=>{
    calls.push(name);
    return name==="smartstore_begin_dispatch"?{data:{status:"dispatch_sent"}}:result;
  }};
  try {
    assert.equal((await grantRecipientOrder(db,order)).status,"held");
    result={data:{status:"already_granted"}};
    assert.equal((await grantRecipientOrder(db,order)).status,"already_granted");
    assert.deepEqual(calls.splice(0),["smartstore_grant_recipient_order","smartstore_grant_recipient_order"]);
    result={data:{status:"granted"}};
    assert.equal((await grantRecipientOrder(db,order)).status,"granted");
    assert.deepEqual(calls,["smartstore_grant_recipient_order","smartstore_begin_dispatch"]);
  } finally {
    for(const [key,value] of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
});
test("review refresh excludes terminal purchases from the list and from direct rechecks", async () => {
  const {GET,POST}=await import("../app/api/smartstore/reviews/route.js");
  const user=randomUUID();
  const env={NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321",SUPABASE_SERVICE_ROLE_KEY:"fixture-service",
    DEARDAY_SMARTSTORE_TEST_USER_IDS:user,SMARTSTORE_REVIEW_PUBLIC_ENABLED:"false"};
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  const originalFetch=globalThis.fetch;
  Object.assign(process.env,env);
  const purchases=[];
  globalThis.fetch=async input=>{
    const url=new URL(String(input));
    assert.equal(url.origin,env.NEXT_PUBLIC_SUPABASE_URL);
    if(url.pathname==="/auth/v1/user") return Response.json({id:user,app_metadata:{},user_metadata:{}});
    if(url.pathname==="/rest/v1/smartstore_review_settings") return Response.json({
      enabled:true,starts_on:"2020-01-01",ends_on:"2099-12-31",
    });
    if(["/rest/v1/smartstore_review_applications","/rest/v1/rpc/smartstore_review_options"].includes(url.pathname)) return Response.json([]);
    if(url.pathname==="/rest/v1/smartstore_orders"){
      purchases.push(url.searchParams);
      return Response.json([]);
    }
    throw Error("Unexpected request "+url.pathname);
  };
  try {
    const endpoint="http://localhost/api/smartstore/reviews";
    const headers={Authorization:"Bearer fixture"};
    const list=await GET(new Request(endpoint,{headers}));
    assert.equal(list.status,200);
    assert.deepEqual((await list.json()).orders,[]);
    const direct=await POST(new Request(endpoint+"?refresh&order=200",{method:"POST",headers}));
    assert.equal(direct.status,409);
    assert.equal(purchases.length,2);
    for(const query of purchases){
      assert.equal(query.get("refunded_at"),"is.null");
      assert.equal(query.get("order_status"),"not.in.(CANCELED,RETURNED,CANCELED_BY_NOPAYMENT)");
      assert.equal(query.get("user_id"),"eq."+user);
    }
  } finally {
    globalThis.fetch=originalFetch;
    for(const [key,value] of Object.entries(previous)) if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
});
