import test from "node:test";
import assert from "node:assert/strict";
import { getSupabaseBrowserClient, sessionFetch } from "../lib/supabase/browser.js";

test("only rejected tokens trigger recovery, concurrent requests refresh once and cannot switch accounts", async t => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:55453";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "fixture";
  const client = getSupabaseBrowserClient();
  const session = {access_token:"old",user:{id:"one"}};
  const notices = [];
  globalThis.window = {dispatchEvent: e => notices.push(e.detail.reason)};
  t.after(()=>{ delete globalThis.window; });
  let refresh = 0, signouts = 0, status = 503, retry = 0;
  let result = {data:{session:{access_token:"new",user:{id:"one"}}}};
  t.mock.method(client.auth,"getSession",async()=>({data:{session}}));
  t.mock.method(client.auth,"refreshSession",async()=>{refresh++;return result;});
  t.mock.method(client.auth,"signOut",async options=>{assert.equal(options.scope,"local");signouts++;});
  t.mock.method(globalThis,"fetch",async(_,options)=>{
    if(new Headers(options.headers).get("authorization")==="Bearer new"){retry++;return new Response();}
    return new Response(null,{status});
  });
  const run=()=>sessionFetch("/api/events",{headers:{Authorization:"Bearer old"}});
  assert.equal((await run()).status,503);
  assert.equal(refresh,0);
  status=401;
  assert.deepEqual((await Promise.all([run(),run()])).map(r=>r.status),[200,200]);
  assert.equal(refresh,1);
  assert.equal(retry,2);
  result={data:{session:{access_token:"new",user:{id:"two"}}}};
  await run();
  assert.equal(retry,2);
  result={data:{session:null},error:{status:503}};
  assert.equal((await run()).status,503);
  assert.equal(signouts,0);
  assert.deepEqual(notices,[]);
  result.error={status:400,code:"refresh_token_not_found"};
  await run();
  assert.equal(signouts,1);
  assert.deepEqual(notices,["expired"]);
});
