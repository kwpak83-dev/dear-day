import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import test from "node:test";

const hooks = registerHooks({resolve(specifier,context,next) {
  if (specifier === "next/server" || (context.parentURL?.includes("/app/api/") &&
      /^(\.\.\/)+lib\/[\w/-]+$/.test(specifier))) return next(specifier+".js",context);
  return next(specifier,context);
}});
const members = await import("../app/api/admin/members/route.js");
const cron = await import("../app/api/retention/account-withdrawals/route.js");
hooks.deregister();

const uid = "10000000-0000-4000-8000-000000000001";
const runId = "10000000-0000-4000-8000-000000000002";
const origin = "http://127.0.0.1:55491";
const membersRequest = token => new Request("http://fixture.local/api/admin/members?withdrawals=1", {
  headers: token ? {Authorization:"Bearer "+token} : {},
});
const cronRequest = (scheduled, authorized = true) => new Request("http://fixture.local/api/retention/account-withdrawals", {
  headers:{Authorization:"Bearer "+(authorized?"fixture-secret":"invalid"),"User-Agent":scheduled?"vercel-cron/1.0":"curl",
    ...(scheduled ? {"x-vercel-cron-schedule":"20 16 * * *"} : {})},
});

function fixture(t) {
  const previous={...process.env};
  t.after(()=>{
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env,previous);
  });
  Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:origin,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"anon",
    SUPABASE_SERVICE_ROLE_KEY:"server",DEARDAY_SUPER_ADMIN_IDS:uid,CRON_SECRET:"fixture-secret"});
  const state={admin:true,lastRun:null,failures:[],failPurge:false,jobPending:false,analyticsInstalled:false,analyticsFailure:false,calls:[]};
  t.mock.method(globalThis,"fetch",async (input,init)=>{
    const request=new Request(input,init);
    const url=new URL(request.url);
    assert.equal(url.origin,origin);
    const path=url.pathname;
    const method=request.method;
    const body=method==="POST"||method==="PATCH"?await request.json():null;
    state.calls.push({path,method,body});
    if(path==="/auth/v1/user")return Response.json({id:request.headers.get("authorization")==="Bearer admin"?uid:runId});
    if(path.endsWith("/rpc/is_admin"))return Response.json(state.admin);
    if(path.endsWith("/account_withdrawal_cron_runs")){
      assert.equal(request.headers.get("apikey"),"server");
      if(method==="POST") return Response.json({id:runId});
      if(method==="PATCH") return new Response(null,{status:204});
      return Response.json(state.lastRun?[state.lastRun]:[]);
    }
    if(path.endsWith("/account_withdrawals")){
      assert.equal(request.headers.get("apikey"),"server");
      if(method==="PATCH"){
        if(url.searchParams.has("select")) return Response.json([{user_id:uid}]);
        return new Response(null,{status:204});
      }
      if(method==="HEAD"){
        const count=url.searchParams.get("completed_at")==="not.is.null"?7:
          url.searchParams.get("last_error")==="not.is.null"?state.failures.length:2;
        return new Response(null,{headers:{"Content-Range":`*/${count}`}});
      }
      if(state.jobPending && url.searchParams.has("or")){
        state.jobPending=false;
        return Response.json([{user_id:uid,status_key:runId}]);
      }
      return Response.json(url.searchParams.get("last_error")==="not.is.null"?state.failures:[]);
    }
    if(path.endsWith("/rpc/purge_anonymous_invitation_deletion_history"))return new Response(null,{status:204});
    if(path.endsWith("/rpc/purge_analytics_raw")){
      if(!state.analyticsInstalled)return Response.json({code:"PGRST202",message:"missing"},{status:404});
      if(state.analyticsFailure)return Response.json({code:"57014",message:"timeout"},{status:500});
      return Response.json({status:"finished",removed:0});
    }
    if(path.endsWith("/events"))return Response.json({message:"fixture error"},{status:500});
    if(method==="DELETE")return state.failPurge
      ?Response.json({message:"fixture error"},{status:500}):new Response(null,{status:204});
    if(path.endsWith("/account_withdrawal_retained_files"))return Response.json([]);
    assert.fail(`Unexpected ${method} ${path}`);
  });
  return state;
}

test("withdrawal status is restricted to the existing verified member-management administrator",async t=>{
  const state=fixture(t);
  assert.equal((await members.GET(membersRequest())).status,401);
  assert.equal((await members.GET(membersRequest("member"))).status,403);
  state.admin=false;
  assert.equal((await members.GET(membersRequest("admin"))).status,403);
  assert.ok(state.calls.every(call=>!call.path.includes("account_withdrawal")));
});

test("withdrawal status separates current failures and reports a missing scheduled run",async t=>{
  const state=fixture(t);
  state.failures=[{user_id:uid,last_error:"STORAGE_CLEANUP_FAILED"},
    {user_id:runId,last_error:"fixture raw details must stay private"}];
  const response=await members.GET(membersRequest("admin"));
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const data=await response.json();
  assert.deepEqual([data.pending,data.complete,data.failed],[2,7,2]);
  assert.equal(data.scheduledKst,"매일 01:20 KST");
  assert.equal(data.lastRun,null);
  assert.equal(data.runUnavailable,false);
  assert.equal(data.failures[0].code,"STORAGE_CLEANUP_FAILED");
  assert.equal(data.failures[1].code,null);
  assert.ok(!JSON.stringify(data).includes("fixture raw details"));
  state.lastRun={started_at:"2026-12-13T16:20:00Z",finished_at:null,status:"running",
    processed_steps:0,completed_jobs:0,retry_jobs:0};
  assert.deepEqual((await (await members.GET(membersRequest("admin"))).json()).lastRun,state.lastRun);
});

test("only authenticated scheduled cleanup writes the cron start and actual result",async t=>{
  const state=fixture(t);
  const records=()=>state.calls.filter(call=>call.path.endsWith("/account_withdrawal_cron_runs"));
  assert.equal((await cron.GET(cronRequest(true,false))).status,401);
  assert.equal(state.calls.length,0);
  assert.equal((await cron.GET(cronRequest(false))).status,200);
  assert.equal(records().length,0);
  assert.deepEqual(await (await cron.GET(cronRequest(true))).json(),{processed:0});
  assert.ok(state.calls.some(call=>call.path.endsWith("/rpc/purge_anonymous_invitation_deletion_history")));
  assert.deepEqual(records().map(call=>call.method),["POST","PATCH"]);
  assert.equal(records().at(-1).body.status,"finished");
  assert.equal(records().at(-1).body.completed_jobs,0);
  state.analyticsInstalled=true;
  state.analyticsFailure=true;
  state.jobPending=true;
  assert.deepEqual(await (await cron.GET(cronRequest(true))).json(),{processed:1});
  assert.equal(records().at(-1).body.status,"retry_required");
  assert.equal(records().at(-1).body.retry_jobs,1);
  assert.ok(state.calls.some(call=>call.path.endsWith("/rpc/purge_analytics_raw")&&call.body.p_scope==="sessions"));
  assert.ok(state.calls.some(call=>call.path.endsWith("/rpc/purge_analytics_raw")&&call.body.p_scope==="hits"));
  state.failPurge=true;
  assert.equal((await cron.GET(cronRequest(true))).status,503);
  assert.equal(records().at(-1).body.status,"failed");
});

test("withdrawal cron records are server-only with an unfinished default", {
  skip:!process.env.TEST_PGLITE_MODULE,
},async ()=>{
  const {PGlite}=await import(pathToFileURL(process.env.TEST_PGLITE_MODULE).href);
  const db=new PGlite();
  try{
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    await db.exec(await readFile(new URL("../supabase/migrations/202612140008_account_withdrawal_cron_runs.sql",import.meta.url),"utf8"));
    const rows=await db.query(`select has_table_privilege('anon','account_withdrawal_cron_runs','select') as anon_allowed,
      has_table_privilege('authenticated','account_withdrawal_cron_runs','select') as client_allowed,
      (has_table_privilege('service_role','account_withdrawal_cron_runs','select')
       and has_table_privilege('service_role','account_withdrawal_cron_runs','insert')
       and has_table_privilege('service_role','account_withdrawal_cron_runs','update')) as service_allowed`);
    assert.deepEqual(rows.rows,[{anon_allowed:false,client_allowed:false,service_allowed:true}]);
    await db.exec("set role service_role; insert into account_withdrawal_cron_runs default values;");
    assert.deepEqual((await db.query("select status,finished_at from account_withdrawal_cron_runs")).rows,
      [{status:"running",finished_at:null}]);
  }finally{await db.close();}
});

test("member-management panel displays unavailable history and expands failure details", {
  skip:!process.env.TEST_CHROMIUM_PATH || !process.env.TEST_ESBUILD_DIR,timeout:20000,
},async ()=>{
  const {chromium}=await import("playwright-core");
  const esbuild=createRequire(import.meta.url)(process.env.TEST_ESBUILD_DIR);
  const bundle=await esbuild.build({
    stdin:{contents:`import {createRoot} from "react-dom/client"; import Page from "./app/admin/members/page.js";
      createRoot(document.querySelector("main")).render(<Page/>);`,loader:"jsx",resolveDir:process.cwd()},
    bundle:true,write:false,jsx:"automatic",loader:{".js":"jsx"},
    plugins:[{name:"isolated-member-management",setup(build){
      build.onResolve({filter:/supabase\/browser$/},()=>({path:"auth",namespace:"fixture"}));
      build.onResolve({filter:/admin-design-nav$|member-invitations$/},()=>({path:"component",namespace:"fixture"}));
      build.onLoad({filter:/auth/,namespace:"fixture"},()=>({contents:`
        export const getSupabaseBrowserClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}})`}));
      build.onLoad({filter:/component/,namespace:"fixture"},()=>({contents:"export default function Component(){return null;}"}));
    }}],
  });
  const browser=await chromium.launch({executablePath:process.env.TEST_CHROMIUM_PATH,headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:800}});
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!=="http://fixture.local")return route.abort();
      if(url.pathname==="/api/admin/members" && url.searchParams.has("withdrawals"))
        return route.fulfill({json:{scheduledKst:"매일 01:20 KST",pending:2,complete:7,failed:1,
          lastRun:null,runUnavailable:false,failures:[{userId:uid,code:"AUTH_CLEANUP_FAILED",message:"Auth 계정 삭제 단계 실패"}]}});
      if(url.pathname==="/api/admin/members/signup")return route.fulfill({json:{enabled:true}});
      if(url.pathname==="/api/admin/members")return route.fulfill({json:{users:[]}});
      return route.fulfill({contentType:"text/html",body:"<main></main>"});
    });
    await page.goto("http://fixture.local/admin/members");
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const panel=page.getByRole("region",{name:"회원탈퇴 처리 현황"});
    await panel.getByText("기록된 정기 실행이 없습니다.").waitFor();
    assert.equal(await panel.getByText("매일 01:20 KST").count(),1);
    assert.equal(await panel.getByText("AUTH_CLEANUP_FAILED").isVisible(),false);
    await panel.getByText(/실패 건 오류 확인/).click();
    await panel.getByText("AUTH_CLEANUP_FAILED").waitFor();
  }finally{await browser.close();}
});
