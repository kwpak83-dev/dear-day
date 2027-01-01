import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { smartstoreAllowed } from "../lib/smartstore/audience.js";
import { grantObservedOrders } from "../lib/smartstore/orders.js";
import { recipientKeys } from "../lib/smartstore/recipient.js";
import { reviewAudience } from "../lib/smartstore/reviews.js";

// Next's server bootstrap installs this before loading its request stores.
globalThis.AsyncLocalStorage ??= AsyncLocalStorage;

// Resolve the same extensionless imports as Next, scoped to these route modules.
const hooks = registerHooks({resolve(specifier, context, next) {
  if (specifier === "next/server" || (context.parentURL?.includes("/app/api/") &&
      /^(\.\.\/)+lib\/[\w/-]+$/.test(specifier))) {
    return next(specifier+".js", context);
  }
  return next(specifier, context);
}});
const purchase = await import("../app/api/smartstore/purchase/route.js");
const orders = await import("../app/api/smartstore/orders/route.js");
const callback = await import("../app/api/auth/naver/callback/route.js");
const reviews = await import("../app/api/smartstore/reviews/route.js");
const scheduled = await import("../app/api/smartstore/scheduled/route.js");
hooks.deregister();

const member=randomUUID(), tester=randomUUID(), ticket=randomUUID();
const product="https://smartstore.naver.com/fixture/products/300";
const request=(path,token="member")=>new Request("http://localhost/api/smartstore/"+path,
  {headers:token?{Authorization:"Bearer "+token}:{}});

function fixture(t, access={user_id:member,signup_enabled:false}) {
  const old={...process.env};
  t.after(()=>{
    for(const key of Object.keys(process.env)) if(!(key in old)) delete process.env[key];
    Object.assign(process.env,old);
  });
  Object.assign(process.env,{
    NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:55453",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",
    SUPABASE_SERVICE_ROLE_KEY:"fixture-service",NAVER_CLIENT_ID:"fixture",NAVER_CLIENT_SECRET:"fixture",
    SMARTSTORE_RECIPIENT_HMAC_KEY:"fixture-".repeat(5),DEARDAY_SMARTSTORE_TEST_USER_IDS:tester,
    SMARTSTORE_PUBLIC_ENABLED:"true",SMARTSTORE_SYNC_ENABLED:"true",SMARTSTORE_GRANTS_ENABLED:"true",
    SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED:"true",SMARTSTORE_IDENTITY_ENABLED:"true",
    SMARTSTORE_DISPATCH_ENABLED:"true", SMARTSTORE_REVIEW_PUBLIC_ENABLED:"true",
  });
  delete process.env.SMARTSTORE_BATCH_SECRET;
  const calls=[];
  calls.identity={recipient_key:"a".repeat(64),phone_key:"b".repeat(64),profile_set_at:new Date().toISOString(),observed_at:new Date().toISOString()};
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const req=new Request(input,init), url=new URL(req.url), path=url.pathname;
    const body=req.body && req.headers.get("content-type")?.includes("application/json") ? await req.json():null;
    calls.push({path,method:req.method,body,query:url.searchParams});
    const json=data=>Response.json(data);
    if(url.hostname==="nid.naver.com")return path.endsWith("/revoke") ? new Response(null,{status:200}) : json({access_token:"fixture"});
    if(url.hostname==="openapi.naver.com")return json(path.endsWith("agreement")?
      {result:"success",agreementInfos:[]}:{response:{id:"fixture",name:"수신자",mobile:"010-0000-0001",...calls.profile}});
    assert.equal(url.origin,process.env.NEXT_PUBLIC_SUPABASE_URL);
    const user={id:member,user_metadata:{mobile_manually_updated:true,mobile:"01000000002"}};
    if(path==="/rest/v1/rpc/naver_login_access")return access ? json(access) : Response.json({message:"offline"},{status:503});
    if(path==="/rest/v1/rpc/confirm_account_withdrawal"){
      if(calls.withdrawalError)return Response.json({code:"55P03",message:"fixture lock conflict"},{status:409});
      if(calls.withdrawalTarget)calls.withdrawalStatusKey=body.p_status;
      return json(calls.withdrawalTarget ?? null);
    }
    if(path==="/rest/v1/account_withdrawals" && calls.withdrawalTarget){
      if(req.method==="GET")return json([{user_id:calls.withdrawalTarget,status_key:calls.withdrawalStatusKey}]);
      if(req.method==="PATCH" && url.searchParams.get("select")==="user_id")return json([{user_id:calls.withdrawalTarget}]);
    }
    if(path==="/rest/v1/account_withdrawals")return json([]);
    if(calls.withdrawalTarget && ["/rest/v1/events","/rest/v1/account_withdrawal_files"].includes(path))return json([]);
    if(calls.withdrawalTarget && path==="/rest/v1/rpc/prepare_account_withdrawal_auth_delete")return json(true);
    if(path==="/rest/v1/rpc/naver_signup_duplicate")return json(Boolean(calls.duplicate));
    if(path==="/rest/v1/smartstore_recipient_identities")return json(calls.identity?[calls.identity]:[]);
    if(path==="/rest/v1/rpc/smartstore_record_recipient")calls.identity={recipient_key:calls.at(-1).body.p_key,phone_key:calls.at(-1).body.p_phone_key,observed_at:new Date().toISOString(),profile_set_at:new Date().toISOString()};
    if(path==="/auth/v1/user")return req.headers.get("authorization")==="Bearer member"?
      json(user):Response.json({message:"expired"},{status:401});
    if(path==="/auth/v1/admin/generate_link")return json({...user,action_link:"http://localhost/verified"});
    if(path.startsWith("/auth/v1/admin/users"))return json(user);
    if(path==="/rest/v1/smartstore_products")return json(calls.products??[{channel_id:"300",event_kind:"wedding",purchase_url:product}]);
    if(path==="/rest/v1/rpc/smartstore_open_purchase_v3")return json(ticket);
    if(path==="/rest/v1/smartstore_purchase_intents" && calls.intent)return json([calls.intent]);
    if(path==="/rest/v1/rpc/smartstore_begin_priority_v2" && calls.intent)return json({status:"waiting"});
    if(path==="/rest/v1/rpc/smartstore_begin_customer_lookup" && calls.intent)return json({status:"waiting"});
    if(path==="/rest/v1/rpc/smartstore_begin_discovery_v2")return json({status:"waiting"});
    if(path==="/rest/v1/smartstore_review_settings")return json({enabled:true,starts_on:"2020-01-01",ends_on:"2099-01-01",...calls.settings});
    if(path==="/rest/v1/rpc/smartstore_review_options")return json(calls.options??[{product_order_id:"200"}]);
    if(path==="/rest/v1/smartstore_orders" && url.searchParams.has("recipient_key") && calls.purchaseMatch)
      return json([calls.purchaseMatch]);
    if(path==="/rest/v1/smartstore_orders" && calls.purchases){
      const filter=url.searchParams.get("product_order_id");
      return json(calls.purchases.filter(o=>!filter||filter==="eq."+o.product_order_id));
    }
    if(path==="/rest/v1/smartstore_review_applications" && calls.history)return json(calls.history);
    if(["/rest/v1/rpc/smartstore_record_recipient","/rest/v1/rpc/smartstore_reconcile_recipient"].includes(path))return json(true);
    if(["/rest/v1/smartstore_orders","/rest/v1/smartstore_purchase_intents","/rest/v1/smartstore_review_applications"].includes(path))return json([]);
    throw Error("Unexpected fixture endpoint "+path);
  });
  return calls;
}

test("public checkout requires verified auth, records only the member's intent and never starts a batch",async t=>{
  const calls=fixture(t);
  assert.equal(smartstoreAllowed(null),false);
  for(const route of [purchase.GET,purchase.POST,orders.GET,reviews.POST]){
    assert.equal((await route(request("purchase",""))).status,401);
    assert.equal((await route(request("purchase","expired"))).status,401);
  }
  assert.equal((await scheduled.GET(request("scheduled"))).status,404);
  assert.ok(calls.every(c=>c.path==="/auth/v1/user"));
  assert.equal((await purchase.GET(request("purchase"))).status,200);
  assert.equal(calls.some(c=>c.path.includes("/rpc/")),false);
  process.env.DEARDAY_SMARTSTORE_TEST_USER_IDS="";
  const result=await purchase.POST(request("purchase?kind=wedding"));
  assert.deepEqual(await result.json(),{url:product,syncEnabled:true,ticket});
  assert.deepEqual(calls.at(-1).body,{p_user:member,p_channel:"300"});
  assert.equal((await (await orders.GET(request("orders"))).json()).enabled,true);
  assert.deepEqual(calls.filter(c=>c.path.includes("/rpc/")).map(c=>c.path),["/rest/v1/rpc/smartstore_open_purchase_v3"]);
  assert.equal(calls.find(c=>c.path.endsWith("smartstore_orders")).query.get("user_id"),"eq."+member);
});

test("public checkout selects all six mapped kinds and preserves the wedding fallback",async t=>{
  const calls=fixture(t);
  const row=(channel_id,event_kinds)=>({channel_id,event_kind:event_kinds[0],event_kinds,purchase_url:"https://smartstore.naver.com/mock/products/"+channel_id});
  calls.products=[row("300",["wedding"]),row("301",["gathering","opening"]),row("302",["first_birthday","birthday","milestone_birthday"])];
  for(const [kind,channel] of [["wedding","300"],["gathering","301"],["opening","301"],["first_birthday","302"],["birthday","302"],["milestone_birthday","302"],["unknown","300"],["","300"]]){
    const result=await purchase.POST(request("purchase?kind="+kind));
    assert.equal(result.status,200);
    assert.ok((await result.json()).url.endsWith("/"+channel));
    assert.equal(calls.at(-1).body.p_channel,channel);
  }
  assert.equal(calls.filter(c=>c.path==="/rest/v1/smartstore_products").length,8);
  assert.ok(calls.filter(c=>c.path==="/rest/v1/smartstore_products").every(c=>c.query.get("active")==="eq.true"));
  calls.products=[row("301",["gathering","opening"])];
  assert.ok((await (await purchase.GET(request("purchase?kind=birthday"))).json()).url.endsWith("/301"));
  calls.products=[row("301",["gathering","opening"]),row("302",["birthday"])];
  assert.equal((await purchase.GET(request("purchase?kind=wedding"))).status,404);
  calls.products=[];
  assert.equal((await purchase.GET(request("purchase?kind=wedding"))).status,404);
});

test("DEV resumes one late purchase follow-up and uses a server-selected RPC",async t=>{
  const calls=fixture(t);
  calls.intent={opened_at:new Date(Date.now()-86400000).toISOString(),channel_id:"300",ticket,attempts:3,follow_up_at:null};
  const read = async () => (await orders.GET(request("orders"))).json();
  const refresh = async () => (await orders.POST(new Request("http://localhost/api/smartstore/orders",{
    method:"POST",headers:{Authorization:"Bearer member","Content-Type":"application/json"},
    body:JSON.stringify({ticket,mode:"follow_up"}),
  }))).json();
  assert.equal((await read()).followUpTicket,ticket);
  assert.equal((await refresh()).sync.status,"waiting");
  const callsToLease = () => calls.filter(c=>/\/rpc\/smartstore_begin_priority/.test(c.path));
  assert.deepEqual(callsToLease().map(c=>[c.path,c.body.p_ticket]),[["/rest/v1/rpc/smartstore_begin_priority_v2",ticket]]);
  calls.intent.follow_up_at=new Date().toISOString();
  assert.equal((await read()).followUpTicket,undefined);
  calls.intent.follow_up_at=null;
  calls.intent.opened_at=new Date(Date.now()-8*86400000).toISOString();
  assert.equal((await read()).followUpTicket,undefined);
  calls.intent.opened_at=new Date(Date.now()-86400000).toISOString();
  calls.purchaseMatch={match_status:"ambiguous"};
  assert.equal((await read()).followUpTicket,undefined);
  assert.equal((await refresh()).sync.status,"held");
  calls.purchaseMatch={user_id:member,grant_id:randomUUID(),granted_at:new Date().toISOString()};
  assert.equal((await read()).followUpTicket,undefined);
  assert.equal((await refresh()).sync.status,"granted");
  assert.equal(callsToLease().length,1);
});

test("customer purchase state restores the 30 second countdown and manual failure count",async t=>{
  const calls=fixture(t);
  calls.intent={opened_at:new Date(Date.now()-120000).toISOString(),channel_id:"300",ticket,lookup_v3:true,
    returned_at:new Date().toISOString(),return_auto_at:new Date().toISOString(),manual_attempts:3,
    last_attempt_at:new Date(Date.now()-5000).toISOString()};
  const read = async () => (await orders.GET(request("orders"))).json();
  const post = async body => (await orders.POST(new Request("http://localhost/api/smartstore/orders",{
    method:"POST",headers:{Authorization:"Bearer member","Content-Type":"application/json"},
    body:JSON.stringify(body),
  }))).json();
  const first = await read();
  assert.equal(first.purchaseTicket,ticket);
  assert.equal(first.purchaseManualAttempts,3);
  assert.equal(first.purchaseReturned,true);
  assert.equal(first.purchaseAutomaticDone,true);
  assert.equal(first.purchaseVisibleUntil,Date.parse(calls.intent.returned_at)+30*60000);
  assert.equal(first.purchaseExpiresAt,Date.parse(calls.intent.opened_at)+7*86400000);
  assert.ok(first.purchaseRetryAfterMs>23000 && first.purchaseRetryAfterMs<=25000);
  assert.equal((await read()).purchaseManualAttempts,3);
  assert.equal((await post({ticket,mode:"manual"})).sync.status,"waiting");
  assert.equal(calls.find(c=>c.path.endsWith("/smartstore_begin_customer_lookup")).body.p_automatic,false);
  assert.equal((await read()).resumeTicket,undefined);
  const discover = await post({discover:true});
  assert.equal(discover.purchaseManualAttempts,3);
  assert.equal(discover.purchaseVisibleUntil,first.purchaseVisibleUntil);
  assert.equal(discover.sync.status,"waiting");
  assert.equal(calls.filter(c=>c.path.endsWith("/smartstore_reserve_api_call")).length,0);
  calls.intent.returned_at=new Date(Date.parse(calls.intent.returned_at)+60000).toISOString();
  assert.equal((await read()).purchaseVisibleUntil,first.purchaseVisibleUntil+60000);
});

function naverLogin(){
  const req=new Request("http://localhost/api/auth/naver/callback?code=fixture&state=ok");
  req.cookies={get:key=>key==="dear-day-naver-state"?{value:"ok"}:undefined};
  return callback.GET(req);
}

test("withdrawal OAuth stays separate from account creation and revokes only after approval",async t=>{
  const calls=fixture(t);
  process.env.ACCOUNT_WITHDRAWAL_ENABLED="true";
  process.env.CRON_SECRET="fixture";
  delete process.env.DEARDAY_SUPER_ADMIN_IDS;

  const { NextRequest } = await import("next/server.js");
  const { AppRouteRouteModule } = await import("next/dist/server/route-modules/app-route/module.js");
  const pathname = "/api/auth/naver/callback";
  const route = new AppRouteRouteModule({
    userland: () => callback,
    definition: { kind: "APP_ROUTE", page: pathname + "/route", pathname, bundlePath: "app" + pathname + "/route", filename: "" },
    distDir: ".next",
    relativeProjectDir: "",
    resolvedPagePath: "app" + pathname + "/route.js",
  });
  const runCallback = async (query, cookie = "wd.fixture") => {
    const closeHandlers = [];
    const pending = [];
    const taskErrors = [];
    const response = await route.handle(new NextRequest("http://localhost" + pathname + "?" + query, {
      headers: { Cookie: "dear-day-withdrawal-state=" + cookie },
    }), {
      renderOpts: {
        supportsDynamicResponse: true,
        experimental: {},
        onClose: handler => closeHandlers.push(handler),
        waitUntil: promise => pending.push(promise),
        onAfterTaskError: error => taskErrors.push(error),
      },
      sharedContext: { buildId: "fixture" },
      previewProps: {},
    });
    // The server closes the response before draining Next's registered work.
    return {
      response,
      scheduled: pending.length,
      finish: async () => {
        for (const close of closeHandlers) close();
        await Promise.all(pending);
        assert.deepEqual(taskErrors, []);
      },
    };
  };
  const code = "code=fixture&state=wd.fixture";
  const cleanupLookups = () => calls.filter(c => c.method === "GET" && c.path === "/rest/v1/account_withdrawals");
  const rejectsWithoutCleanup = async (query, expected, cookie) => {
    const result = await runCallback(query, cookie);
    assert.equal(result.response.status, 307);
    assert.match(result.response.headers.get("location"), expected);
    assert.equal(result.scheduled, 0);
    await result.finish();
    assert.equal(calls.some(c => c.path.endsWith("/revoke")), false);
    assert.equal(cleanupLookups().length, 0);
    assert.equal(calls.some(c => c.path.startsWith("/auth/")), false);
  };
  await rejectsWithoutCleanup("error=access_denied&state=wd.fixture", /not-confirmed/);
  await rejectsWithoutCleanup(code, /not-confirmed/, "wd.other");
  assert.equal(calls.length, 0);
  await rejectsWithoutCleanup(code, /not-confirmed/);
  calls.withdrawalError = true;
  await rejectsWithoutCleanup(code, /withdrawal=retry/);
  calls.withdrawalError = false;
  calls.withdrawalTarget = member;

  const accepted = await runCallback(code);
  assert.equal(accepted.response.status, 307);
  assert.match(accepted.response.headers.get("location"), /\/withdrawal\/accepted$/);
  assert.match(accepted.response.headers.get("set-cookie"), /dear-day-withdrawal-status=/);
  assert.equal(calls.filter(c => c.path.endsWith("/revoke")).length, 1);
  assert.equal(calls.some(c => c.path.includes("naver_login_access") || c.path.startsWith("/auth/")), false);
  assert.equal(accepted.scheduled, 1);
  assert.equal(cleanupLookups().length, 0);
  await accepted.finish();

  const [lookup] = cleanupLookups();
  assert.equal(cleanupLookups().length, 1);
  assert.equal(lookup.query.get("user_id"), "eq." + member);
  assert.deepEqual(calls.filter(c => c.path.startsWith("/auth/")).map(c => [c.method, c.path]), [
    ["DELETE", "/auth/v1/admin/users/" + member],
  ]);
  assert.equal(calls.filter(c => c.method === "PATCH" && c.path === "/rest/v1/account_withdrawals" && c.body?.completed_at).length, 1);
  assert.equal(calls.some(c => c.path.includes("naver_login_access")), false);
});

test("public OAuth records the Naver profile, never the manually edited contact",async t=>{
  const calls=fixture(t);
  const response=await naverLogin();
  assert.equal(calls.some(c=>c.path==="/auth/v1/admin/users"),false);
  assert.equal(response.headers.get("location"),"http://localhost/verified");
  const keys=recipientKeys("수신자","01000000001");
  assert.deepEqual(calls.find(c=>c.path.endsWith("smartstore_record_recipient")).body,
    {p_user:member,p_key:keys.recipientKey,p_phone_key:keys.recipientPhoneKey});
  assert.deepEqual(calls.at(-1).body,{p_user:member});
});

test("signup OFF stops new Naver accounts before any Auth, consent or recipient write",async t=>{
  const calls=fixture(t,{user_id:null,signup_enabled:false});
  const response=await naverLogin();
  assert.equal(response.headers.get("location"),"http://localhost/signup/closed");
  assert.deepEqual(calls.filter(c=>c.path.startsWith("/auth/")||c.path.startsWith("/rest/")).map(c=>c.path),
    ["/rest/v1/rpc/naver_login_access"]);
  assert.deepEqual(calls.at(-1).body,{p_email:"naver-fixture@accounts.dear-day.com"});
});

test("signup ON creates one new account before issuing its session",async t=>{
  const calls=fixture(t,{user_id:null,signup_enabled:true});
  assert.equal((await naverLogin()).headers.get("location"),"http://localhost/verified");
  assert.deepEqual(calls.filter(c=>c.path.startsWith("/auth/")).map(c=>c.path),
    ["/auth/v1/admin/users","/auth/v1/admin/generate_link","/auth/v1/admin/users/"+member]);
  assert.equal(calls.find(c=>c.path==="/auth/v1/admin/users").body.email,"naver-fixture@accounts.dear-day.com");
});

test("signup access lookup errors never create an account or a login link",async t=>{
  const calls=fixture(t,null);
  assert.match((await naverLogin()).headers.get("location"),/reason=login-access/);
  assert.equal(calls.some(c=>c.path.startsWith("/auth/")),false);
});

test("public recipient grant and dispatch work outside the tester list; held orders stay blocked",async t=>{
  fixture(t);
  const calls=[];
  const db={rpc:async(name,args)=>{
    calls.push([name,args.p_order,args.p_user]);
    return {data:{status:name==="smartstore_begin_dispatch"?"dispatch_sent":"granted"}};
  }};
  const order={id:"200",payable:true,candidateUserId:member,snapshot:{deliveryMethod:"NOTHING"}};
  assert.equal(await grantObservedOrders(db,[order,{...order,id:"201",payable:false},{...order,id:"202",candidateUserId:null}],member),true);
  assert.deepEqual(calls,[["smartstore_grant_recipient_order","200",member],["smartstore_begin_dispatch","200",undefined]]);
});

test("public reviews respect event eligibility and the independent review switch",async t=>{
  fixture(t);
  const res=await reviews.GET(request("reviews"));
  const data=await res.json();
  assert.equal(data.open,true);
  assert.deepEqual(data.options,[{product_order_id:"200"}]);
  process.env.SMARTSTORE_REVIEW_PUBLIC_ENABLED="false";
  assert.equal(reviewAudience(member),false);
  assert.equal(reviewAudience(tester),true);
  assert.equal((await reviews.POST(request("reviews?order=200"))).status,403);
  assert.equal(smartstoreAllowed(member),true);
  delete process.env.SMARTSTORE_PUBLIC_ENABLED;
  assert.equal((await purchase.POST(request("purchase"))).status,403);
  assert.equal(smartstoreAllowed(tester),true);
});

test("new Naver ID cannot duplicate a pair or bypass missing profile fields",async t=>{
  const calls=fixture(t,{user_id:null,signup_enabled:true});
  calls.duplicate=true;
  calls.profile={id:"another",email:"new@example.org",name:" 수신자 ",mobile:"+82 10-0000-0001"};
  assert.equal((await naverLogin()).headers.get("location"),"http://localhost/signup/duplicate");
  assert.deepEqual(calls.find(c=>c.path.endsWith("naver_signup_duplicate")).body,
    {p_name:"수신자",p_mobile:"01000000001",p_key:recipientKeys("수신자","01000000001").recipientKey});
  for (const profile of [{mobile:null},{name:"  "},{mobile:"010-****-0001"}]) {
    calls.profile=profile;
    assert.match((await naverLogin()).headers.get("location"),/duplicate\?missing=1/);
  }
  assert.equal(calls.some(c=>c.path.startsWith("/auth/")),false);
});

test("missing, invalid or stale identity blocks GET and POST before checkout until existing member signs in",async t=>{
  const calls=fixture(t);
  const good=calls.identity;
  for (const identity of [null,{...good,phone_key:null},{...good,profile_set_at:null},{...good,observed_at:"2000-01-01"}]){
    calls.identity=identity;
    for(const method of [purchase.GET,purchase.POST]){
      const response=await method(request("purchase"));
      assert.equal(response.status,409);
      assert.deepEqual(await response.json(),{code:"RECIPIENT_LOGIN_REQUIRED"});
    }
  }
  assert.ok(calls.every(c=>c.path==="/auth/v1/user"||(c.path.endsWith("recipient_identities")&&c.query.get("user_id")==="eq."+member)));
  calls.duplicate=true;
  assert.equal((await naverLogin()).headers.get("location"),"http://localhost/verified");
  assert.ok(!calls.some(c=>c.path.endsWith("naver_signup_duplicate")));
  assert.equal((await purchase.POST(request("purchase"))).status,200);
  assert.equal(calls.filter(c=>c.path.endsWith("smartstore_open_purchase_v3")).length,1);
});

test("review selection filters claims, keeps history and distinguishes purchase conditions",async t=>{
  const calls=fixture(t);
  const grant={source:"smartstore",user_id:member,credit_ledger:[{user_id:member,action:"spend"}]};
  const row=(product_order_id,extra={})=>({product_order_id,grant,order_status:"DELIVERED",checked_at:"2026-12-11",paid_at:"2026-12-10",...extra});
  const withdrawn={claim_seen:true,claim_type:"RETURN",claim_status:"RETURN_REJECT"};
  calls.purchases=[
    row("1"),row("2",{grant:{...grant,credit_ledger:[]}}),row("3",{checked_at:null}),
    row("4",{claim_type:"RETURN",claim_status:"RETURN_REQUEST"}),row("5",{claim_status:"CANCEL_REQUEST"}),
    row("6",{order_status:"RETURNED"}),row("7",{order_status:"CANCELED"}),row("8",withdrawn),
    row("9",{...withdrawn,grant:{...grant,refund_lock_id:"locked"}}),
    row("10",{...withdrawn,order_status:"PURCHASE_DECIDED",confirmed_at:"2026-12-11"}),
    row("11",{grant:{...grant,credit_ledger:[{action:"revoke"}]}}),row("12")
  ];
  calls.options=["4","9","10"].map(product_order_id=>({product_order_id}));
  calls.history=[{product_order_id:"12",status:"pending"},{product_order_id:"6",status:"granted"}];
  const list=async()=> (await reviews.GET(request("reviews"))).json();
  const data=await list();
  assert.deepEqual(data.orders.map(o=>[o.product_order_id,o.state]),[
    ["1","confirm"],["2","publish"],["3","unknown"],["8","confirm"],["10","eligible"],["12","submitted"]]);
  assert.deepEqual(data.options,[{product_order_id:"10"}]);
  assert.deepEqual(data.applications,calls.history);
  for(const id of ["4","5","6","7","9","11"])for(const suffix of ["","&refresh"]){
    assert.equal((await reviews.POST(request("reviews?order="+id+suffix))).status,409);
  }
  calls.settings={member_limit:2};
  assert.equal((await list()).orders[0].state,"limit");
  calls.settings={enabled:false};
  assert.equal((await list()).ended,false);
  calls.settings={ends_on:"2020-01-02"};
  assert.equal((await list()).ended,true);
});

test("review decisions trust only verified super-admin sessions for self grant and rejection",async t=>{
  const calls=fixture(t);
  const own={id:randomUUID(),revision:randomUUID()}, other={id:randomUUID(),revision:randomUUID()};
  const decisions=[];
  let admin=true, verified=true;
  const fallback=globalThis.fetch;
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const req=new Request(input,init), url=new URL(req.url);
    assert.equal(url.origin,process.env.NEXT_PUBLIC_SUPABASE_URL);
    if(url.pathname==="/rest/v1/rpc/is_admin")return Response.json(admin);
    if(url.pathname==="/rest/v1/smartstore_review_applications"){
      const target=url.searchParams.get("id")==="eq."+own.id?own:other;
      return Response.json([{id:target.id,user_id:target===own?member:tester,status:"pending",
        order:{verified},evidence_key:target.revision}]);
    }
    if(url.pathname==="/rest/v1/rpc/smartstore_review_decide"){
      const body=await req.json();
      decisions.push(body);
      return Response.json(body.p_action==="grant"?"granted":"rejected");
    }
    return fallback(req);
  });
  // Replace only the outbound order recheck. Auth, target lookup and RPC arguments stay real.
  const source=new URL("../lib/smartstore/reviews.js",import.meta.url).href;
  const hook=registerHooks({resolve(specifier,context,next){
    if(context.parentURL?.includes("/admin/review-events/")&&specifier.endsWith("/smartstore/reviews.js")){
      const code='export * from '+JSON.stringify(source)+'; export async function recheckReviewPurchase(db,order){return order.verified?"2026-12-11T00:00:00Z":null}';
      return {url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true};
    }
    return next(specifier,context);
  }});
  let route;
  try{route=await import("../app/api/admin/review-events/route.js");}finally{hook.deregister();}
  const act=(action,targets=[own],reviewVerified=true)=>route.POST(new Request("http://localhost/api/admin/review-events",{
    method:"POST",headers:{Authorization:"Bearer member"},body:JSON.stringify({action,targets,reviewVerified,
      reason:"fixture",isSuperAdmin:true,p_allow_self:true,p_actor:tester})}));
  process.env.DEARDAY_SUPER_ADMIN_IDS=tester;
  assert.equal((await act("grant")).status,403);
  assert.equal((await act("reject")).status,403);
  process.env.DEARDAY_SUPER_ADMIN_IDS=member;
  admin=false;
  assert.equal((await act("grant")).status,403);
  admin=true;
  assert.equal((await act("grant",[own],false)).status,400);
  const statuses=async response=>(await response.json()).results.map(r=>r.status);
  assert.deepEqual(await statuses(await act("revoke")),["self_review"]);
  verified=false;
  assert.deepEqual(await statuses(await act("grant")),["ineligible"]);
  assert.equal(decisions.length,0);
  verified=true;
  assert.deepEqual(await statuses(await act("grant")),["granted"]);
  assert.deepEqual(await statuses(await act("reject")),["rejected"]);
  assert.deepEqual(await statuses(await act("grant",[own,other])),["granted","granted"]);
  assert.deepEqual(await statuses(await act("reject",[other])),["rejected"]);
  assert.ok(decisions.every(d=>d.p_actor===member && d.p_allow_self===(d.p_id===own.id)));
  assert.equal(decisions.length,5);
});

test("manual review refresh reserves before commerce, returns remaining time and never bills blocked retries",async t=>{
  const calls=fixture(t);
  calls.purchases=[{product_order_id:"200",order_status:"DELIVERED",checked_at:new Date().toISOString()}];
  const fallback=globalThis.fetch;
  let charged=0, reservations=0;
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url);
    assert.equal(url.origin,process.env.NEXT_PUBLIC_SUPABASE_URL);
    if(url.pathname==="/rest/v1/rpc/smartstore_reserve_review_refresh"){
      reservations++;
      assert.deepEqual(await req.json(),{p_user:member,p_order:"200"});
      const row=calls.purchases[0];
      const allowed=!(Date.parse(row.review_refresh_until)>Date.now());
      if(allowed)row.review_refresh_until=new Date(Date.now()+30000).toISOString();
      return Response.json({allowed,until:row.review_refresh_until});
    }
    if(url.pathname==="/rest/v1/rpc/smartstore_reserve_api_call"){
      charged++;
      return Response.json(true);
    }
    return fallback(req);
  });
  const source=new URL("../lib/smartstore/reviews.js",import.meta.url).href;
  const hook=registerHooks({resolve(specifier,context,next){
    if(context.parentURL?.includes("route.js?cooldown")&&specifier.endsWith("/smartstore/reviews.js")){
      const code='export * from '+JSON.stringify(source)+'; export async function recheckReviewPurchase(db){await db.rpc("smartstore_reserve_api_call");return null}';
      return {url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true};
    }
    return next(specifier,context);
  }});
  let route;
  try{route=await import("../app/api/smartstore/reviews/route.js?cooldown");}finally{hook.deregister();}
  const post=()=>route.POST(request("reviews?refresh&order=200"));
  const list=async()=> (await (await route.GET(request("reviews"))).json()).orders[0];
  assert.equal((await list()).retryAfterMs,0);
  const first=await post();
  assert.equal(first.status,200);
  assert.ok((await first.json()).retryAfterMs>0);
  assert.equal(charged,1);
  const again=await post();
  assert.equal(again.status,429);
  const ms=(await again.json()).retryAfterMs;
  assert.ok(ms>0 && ms<=30000);
  assert.ok((await list()).retryAfterMs>0);
  assert.equal(charged,1);
  calls.purchases[0].review_refresh_until=new Date(Date.now()-1).toISOString();
  assert.equal((await post()).status,200);
  assert.equal(charged,2);
  assert.equal(reservations,3);
});
