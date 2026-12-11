import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { GET, POST } from "../app/api/admin/members/signup/route.js";

test("signup setting requires both super-admin allowlist and DB permission; only boolean writes persist",async t=>{
  const id=randomUUID(), other=randomUUID();
  const env={NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:55453",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",
    SUPABASE_SERVICE_ROLE_KEY:"fixture-service",DEARDAY_SUPER_ADMIN_IDS:id};
  const before=Object.entries(env).map(([key])=>[key,process.env[key]]);
  Object.assign(process.env,env);
  t.after(()=>{ for (const [key,value] of before) if(value===undefined)delete process.env[key];else process.env[key]=value; });
  let enabled=false, writes=0;
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const req=new Request(input,init), url=new URL(req.url), auth=req.headers.get("authorization");
    assert.equal(url.origin,env.NEXT_PUBLIC_SUPABASE_URL);
    if(url.pathname==="/auth/v1/user")return Response.json({id:auth==="Bearer other"?other:id});
    if(url.pathname==="/rest/v1/rpc/is_admin")return Response.json(auth==="Bearer admin");
    assert.equal(url.pathname,"/rest/v1/naver_signup_settings");
    assert.equal(url.searchParams.get("singleton"),"eq.true");
    if(req.method==="PATCH"){
      const body=await req.json();
      assert.deepEqual(Object.keys(body),["enabled"]);
      enabled=body.enabled;writes++;
    }
    return Response.json({enabled});
  });
  const call=(token,value)=> {
    const method=value===undefined?"GET":"POST";
    return (method==="GET"?GET:POST)(new Request("http://localhost/api/admin/members/signup",{
      method,headers:token?{Authorization:"Bearer "+token}:{},
      body:method==="POST"?JSON.stringify({enabled:value}):undefined,
    }));
  };
  for(const value of [undefined,true]){
    assert.equal((await call("",value)).status,401);
    assert.equal((await call("other",value)).status,403);
    assert.equal((await call("not-admin",value)).status,403);
  }
  assert.equal((await call("admin","true")).status,400);
  assert.equal(writes,0);
  assert.deepEqual(await (await call("admin")).json(),{enabled:false});
  for(const value of [true,false]){
    assert.deepEqual(await (await call("admin",value)).json(),{enabled:value});
    const result=await call("admin");
    assert.match(result.headers.get("cache-control"),/no-store/);
    assert.deepEqual(await result.json(),{enabled:value});
  }
  assert.equal(writes,2);
});

test("signup migration defaults closed and preserves existing users across toggles",{
  skip:!process.env.TEST_PGLITE_MODULE,timeout:60000,
},async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.TEST_PGLITE_MODULE).href);
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key,email text,deleted_at timestamptz);
      insert into auth.users values (gen_random_uuid(),'naver-Existing@accounts.dear-day.com',null),
        (gen_random_uuid(),'naver-removed@accounts.dear-day.com',now());`);
    await db.exec(await readFile(new URL("../supabase/migrations/202612110001_naver_signup_settings.sql",import.meta.url),"utf8"));
    const scalar=async sql=>(await db.query(sql)).rows[0].v;
    const original=await scalar("select id v from auth.users where deleted_at is null");
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(db.exec("update public.naver_signup_settings set enabled=true"),/permission denied/);
      await assert.rejects(db.exec("select public.naver_login_access('test')"),/permission denied/);
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    const check=name=>scalar("select public.naver_login_access('naver-"+name+"@accounts.dear-day.com') v");
    for(const enabled of [false,true,false]){
      assert.deepEqual(await check("existing"),{user_id:original,signup_enabled:enabled});
      for(const name of ["new","removed"])assert.deepEqual(await check(name),{user_id:null,signup_enabled:enabled});
      await db.exec("update public.naver_signup_settings set enabled=not enabled where singleton");
    }
    await db.exec("reset role");
    assert.equal(await scalar("select count(*)::int v from auth.users"),2);
  }finally{await db.close();}
});
