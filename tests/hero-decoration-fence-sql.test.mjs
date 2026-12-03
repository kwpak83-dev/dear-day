import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import test from "node:test";

const schema = `
      create role anon; create role authenticated; create role service_role;
      create schema storage;
      create table storage.objects(bucket_id text, name text, primary key(bucket_id,name));
      create table hero_presets(id int generated always as identity primary key,name text,config jsonb);
      create table template_versions(id int generated always as identity primary key,config jsonb);
      create table events(id int generated always as identity primary key,status text,settings jsonb,cover_image_url text);
      create table completed_templates(id int generated always as identity primary key,name text,sample_content jsonb);
      create table completed_template_sample_defaults(id int generated always as identity primary key,sample_content jsonb);
      create table template_assets(id int generated always as identity primary key,storage_bucket text,storage_path text);
      create table hero_preset_assets(id int generated always as identity primary key,storage_bucket text,storage_path text);
    `;
const sqlFixture = new URL("../supabase/migrations/202612030001_fence_hero_decoration_deletion.sql", import.meta.url);
const preflight = new URL("../docs/DEARDAY_HERO_DECORATION_PREFLIGHT.sql", import.meta.url);
const postcheck = new URL("../docs/DEARDAY_HERO_DECORATION_POSTCHECK.sql", import.meta.url);
const used = "10000000-0000-4000-8000-000000000001";
const unused = "10000000-0000-4000-8000-000000000002";
const other = "10000000-0000-4000-8000-000000000003";
const missing = "10000000-0000-4000-8000-000000000004";
const path = (id, suffix = ".png") => "hero-decoration-library/" + id + suffix;

test("PostgreSQL fence protects all references and keeps partial deletes fenced across retries", {
  skip: !process.env.TEST_PGLITE_MODULE, timeout: 60_000,
}, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.TEST_PGLITE_MODULE).href);
  const db = new PGlite();
  try {
    await db.exec(schema);
    const query = async (sql, params) => (await db.query(sql, params)).rows[0]?.result;
    const record = (id, suffix) => db.query("insert into storage.objects values ('template-assets',$1)", [path(id, suffix)]);
    for (const id of [used, unused, other]) await record(id);
    await record(unused, "-mobile.webp");
    const layer = id => ({ assetId: id, visible: false });
    const config = id => ({ decorLayers: [layer(id), layer(id)], photoLayers: [{ sampleAssetId: id }] });
    await db.query("insert into hero_presets(name,config) values ('Hidden HERO',$1)", [config(used)]);
    await db.exec("insert into hero_presets(name,config) select 'Fixture','{}'::jsonb from generate_series(1,1001)");
    await db.query("insert into hero_presets(name,config) values ('Page boundary',$1)", [config(used)]);
    await db.query("insert into template_versions(config) values ($1)", [{ decorations: [layer(used)] }]);
    await db.query("insert into events(status,settings,cover_image_url) values ('published',$1,null),('draft','{}',$2)", [
      { assetPath: path(used) }, "https://fixture.invalid/storage/v1/object/public/template-assets/" + path(used),
    ]);
    await db.query("insert into completed_templates(name,sample_content) values ('Sample',$1)", [{ photo: path(used) }]);
    await db.query("insert into completed_template_sample_defaults(sample_content) values ($1)", [{ photo: path(used) }]);
    await db.query("insert into template_assets(storage_bucket,storage_path) values ('template-assets',$1)", [path(used)]);
    await db.query("insert into hero_preset_assets(storage_bucket,storage_path) values ('template-assets',$1)", [path(used)]);

    const migration = await readFile(sqlFixture, "utf8");
    const preflightSql = await readFile(preflight, "utf8");
    const checks = async () => {
      const results = await db.exec(preflightSql);
      assert.equal(results.length, 1);
      const { rows } = results[0];
      assert.equal(rows.at(-1).check_item, "종합 판정");
      return new Map(rows.map(row => [row.check_item, row.status]));
    };
    const clean = await checks();
    assert.equal(clean.get("storage.objects · 전체 행 조회"), "PASS");
    assert.equal(clean.get("storage.objects · 트리거 생성"), "PASS");
    assert.equal(clean.get("종합 판정"), "PASS");
    await db.exec("begin; select pg_advisory_xact_lock(20261203,1)");
    assert.equal((await checks()).get("Advisory lock (20261203, 1) · 현재 보유·대기"), "FAIL");
    await db.exec("rollback");
    await db.exec("create role fixture_restricted; grant usage on schema storage to fixture_restricted; grant select on storage.objects to fixture_restricted; alter table storage.objects enable row level security; set role fixture_restricted");
    const restricted = await checks();
    assert.equal(restricted.get("storage.objects · 전체 행 조회"), "FAIL");
    assert.equal(restricted.get("storage.objects · 트리거 생성"), "FAIL");
    await db.exec("reset role; alter table storage.objects disable row level security; grant service_role to authenticated");
    assert.equal((await checks()).get("권한 상속 · authenticated"), "FAIL");
    await db.exec("revoke service_role from authenticated");
    await db.exec("create role fixture_reader; alter default privileges grant execute on functions to fixture_reader;");
    const badAcl = await checks();
    assert.equal(badAcl.get("기본 ACL · 마이그레이션 처리 가능 여부"), "FAIL");
    assert.equal(badAcl.get("종합 판정"), "FAIL");
    await assert.rejects(() => db.exec(migration), /Unexpected HERO decoration privileges/);
    await db.exec("rollback; alter default privileges revoke execute on functions from fixture_reader;");
    assert.equal(await query("select to_regclass('public.hero_decoration_deletions') result"), null);
    await db.exec(migration);
    assert.equal((await checks()).get("기존 객체 이름 충돌"), "FAIL");
    const postcheckSql = await readFile(postcheck, "utf8");
    const afterChecks = async () => {
      const results = await db.exec(postcheckSql);
      assert.equal(results.length, 1);
      assert.equal(results[0].rows.at(-1).check_item, "종합 판정");
      return new Map(results[0].rows.map(row => [row.check_item, row.status]));
    };
    assert.equal((await afterChecks()).get("종합 판정"), "FAIL");
    await db.exec(`
      create function enforce_event_start_edit_lock() returns trigger language plpgsql as $$begin return new; end$$;
      create function set_updated_at() returns trigger language plpgsql as $$begin return new; end$$;
      create function guard_expiration_photo_namespace() returns trigger language plpgsql as $$begin return new; end$$;
      create trigger enforce_event_start_edit_lock before insert or update on events for each row execute function enforce_event_start_edit_lock();
      create trigger template_assets_set_updated_at before update on template_assets for each row execute function set_updated_at();
      create trigger template_versions_set_updated_at before update on template_versions for each row execute function set_updated_at();
      create trigger guard_expiration_photo_namespace before insert or update on storage.objects for each row execute function guard_expiration_photo_namespace();
    `);
    assert.equal((await afterChecks()).get("종합 판정"), "PASS");
    await db.exec("alter table storage.objects enable always trigger guard_hero_decoration_storage");
    assert.equal((await afterChecks()).get("종합 판정"), "WARNING");
    await db.exec("alter table storage.objects enable trigger guard_hero_decoration_storage; grant execute on function begin_hero_decoration_deletion(uuid) to authenticated");
    assert.equal((await afterChecks()).get("종합 판정"), "FAIL");
    await db.exec("revoke execute on function begin_hero_decoration_deletion(uuid) from authenticated");
    await assert.rejects(() => db.exec(migration), /already exists/);
    await db.exec("rollback;");
    const begin = id => query("select begin_hero_decoration_deletion($1) result", [id]);
    const finish = id => query("select finish_hero_decoration_deletion($1) result", [id]);
    const usage = await query("select hero_decoration_usage($1) result", [[used,unused]]);
    assert.deepEqual(usage.usage[used].filter(ref => ref.kind === "hero").map(ref => ref.name), ["Hidden HERO", "Page boundary"]);
    assert.equal(usage.usage[used].length, 9);
    assert.equal(usage.usage[unused], undefined);
    assert.equal((await begin(used)).status, "used");
    await db.exec("set role authenticated");
    await assert.rejects(() => begin(unused), /permission denied/);
    await db.exec("reset role; set role service_role");
    assert.equal((await begin(missing)).status, "missing");
    const first = await begin(unused);
    assert.equal(first.status, "fenced");
    assert.deepEqual(first.paths.sort(), [path(unused),path(unused,"-mobile.webp")].sort());
    assert.deepEqual(await begin(unused), first);
    await db.exec("reset role");

    const addHero = id => db.query("insert into hero_presets(name,config) values ('Stale',$1)", [config(id)]);
    const afterFence = [
      () => addHero(unused),
      () => db.query("insert into hero_presets(name,config) values ('Slot only',$1)", [{photoLayers:[{sampleAssetId:unused}]}]),
      () => db.query("insert into template_versions(config) values ($1)", [{decorations:[layer(unused)]}]),
      () => db.query("insert into events(settings) values ($1)", [{photo:path(unused)}]),
      () => db.query("insert into completed_templates(sample_content) values ($1)", [{photo:path(unused)}]),
      () => db.query("insert into completed_template_sample_defaults(sample_content) values ($1)", [{photo:path(unused)}]),
      () => db.query("insert into template_assets(storage_bucket,storage_path) values ('template-assets',$1)", [path(unused)]),
      () => db.query("insert into hero_preset_assets(storage_bucket,storage_path) values ('template-assets',$1)", [path(unused)]),
      () => db.query("insert into events(settings) values ($1)", [{photo:path(unused).replace("/", "%2F")}]),
      () => addHero(missing),
      () => record(unused, ".jpg"),
    ];
    for (const attempt of afterFence) await assert.rejects(attempt, {code:"DD001"});
    // Ordinary invitation writes must not need the decoration lock.
    await db.exec("begin isolation level repeatable read; insert into events(status,settings) values ('draft','{}'); update events set status='published' where status='draft'; update events set settings='{\"message\":\"Edited\"}' where settings='{}'; commit;");
    // A BEFORE trigger may populate a reference absent from the submitted row.
    await db.exec(`
      create function fixture_derive_decoration() returns trigger language plpgsql as $$
      begin new.settings := jsonb_build_object('photo', '${path(unused)}'); return new; end $$;
      create trigger fixture_derive_decoration before insert on events for each row execute function fixture_derive_decoration();
    `);
    await assert.rejects(() => db.exec("insert into events(status,settings) values ('draft','{}')"), {code:"DD001"});
    assert.equal(await finish(unused), false);
    const deleteFixtureObject = suffix => db.query("delete from storage.objects where bucket_id='template-assets' and name=$1", [path(unused,suffix)]);
    await deleteFixtureObject(".png");
    assert.equal(await finish(unused), false);
    assert.deepEqual((await begin(unused)).paths, [path(unused,"-mobile.webp")]);
    await deleteFixtureObject("-mobile.webp");
    assert.equal(await finish(unused), true);
    assert.equal(await finish(unused), true);
    assert.deepEqual((await begin(unused)).paths, []);
    await assert.rejects(() => addHero(unused), {code:"DD001"});
    assert.equal(await query("select count(*)::int result from storage.objects"), 2);

    // Reverse order: a committed reference blocks a subsequent deletion.
    await addHero(other);
    assert.equal((await begin(other)).status,"used");
    await db.exec("update hero_presets set config='{}' where name='Stale'");
    assert.deepEqual((await begin(other)).paths,[path(other)]);
  } finally { await db.close(); }
});



const postgresBin = process.env.TEST_DECOR_POSTGRES_BIN || process.env.TEST_POSTGRES_BIN || "C:/Program Files/PostgreSQL/17/bin";
const exe = name => join(postgresBin,name+(process.platform==="win32"?".exe":""));
const psql = process.env.TEST_DECOR_PSQL || exe("psql");

test("independent PostgreSQL sessions serialize deletion against saves, copies and slot registration", {
  skip: !existsSync(exe("initdb")) || !existsSync(psql) || !existsSync(join(postgresBin,"../share/postgres.bki")),
  timeout: 60_000,
}, async () => {
  const root = mkdtempSync(join(tmpdir(),"dearday-decor-fence-"));
  const cluster = join(root,"postgres");
  const port = "55459";
  const env = Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^PG/i.test(name)));
  const run = (name,args,input) => execFileSync(exe(name),args,{env,input,encoding:"utf8",windowsHide:true,stdio:["pipe","pipe","pipe"]});
  const args = ["-h","127.0.0.1","-p",port,"-U","postgres","-d","postgres","-w","-X","-v","ON_ERROR_STOP=1","-Atq"];
  const sql = query => execFileSync(psql,args,{env,input:query,encoding:"utf8",windowsHide:true}).trim();
  const peers = [];
  function session(query) {
    const peer = spawn(psql,args,{env,windowsHide:true});
    let output="", errors="";
    peer.stdout.on("data",chunk=>{output+=chunk;});
    peer.stderr.on("data",chunk=>{errors+=chunk;});
    const result = new Promise(resolve=>peer.on("close",code=>resolve({code,output,errors})));
    peers.push(peer);
    peer.stdin.write(query+"\n");
    return {peer,result,output:()=>output};
  }
  async function waitFor(check) {
    for(let i=0;i<100;i++){
      if(check())return;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    assert.fail("Could not observe the database lock");
  }
  let started=false;
  try {
    // This test only sends ASCII. Windows bootstrap can supply an ANSI user path.
    run("initdb",["-D",cluster,"-U","postgres","-A","trust","--no-locale","-E",process.platform==="win32"?"SQL_ASCII":"UTF8"]);
    execFileSync(exe("pg_ctl"),["-D",cluster,"-l",join(root,"server.log"),"-o","-h 127.0.0.1 -p "+port,"-w","start"],
      {env,windowsHide:true,stdio:"ignore",timeout:30_000});
    started=true;
    sql(schema);
    sql(await readFile(sqlFixture,"utf8"));
    for(const [index,save] of [
      [0,id=>"update hero_presets set config='"+JSON.stringify({decorLayers:[{assetId:id}]})+"' where name='Existing'"],
      [1,id=>"insert into hero_presets(name,config) select 'Copy','"+JSON.stringify({decorLayers:[{assetId:id}]})+"'"],
      [2,id=>"insert into hero_presets(name,config) values ('Slot','"+JSON.stringify({photoLayers:[{sampleAssetId:id}]})+"')"],
    ]){
      const asset="20000000-0000-4000-8000-00000000000"+index;
      sql("insert into storage.objects values ('template-assets','"+path(asset)+"'); insert into hero_presets(name,config) values ('Existing','{}');");
      const holder=session("begin; select begin_hero_decoration_deletion('"+asset+"');\n\\echo READY");
      await waitFor(()=>holder.output().includes("READY"));
      const competing=session(save(asset)+";");
      competing.peer.stdin.end();
      await waitFor(()=>sql("select count(*) from pg_locks where locktype='advisory' and not granted;")==="1");
      holder.peer.stdin.end("commit;\n");
      assert.equal((await holder.result).code,0);
      assert.match((await competing.result).errors,/being deleted or has been deleted/);
      sql("delete from hero_presets where name='Existing';");
    }
    // The opposite lock order must see the new reference after it commits.
    sql("insert into storage.objects values ('template-assets','"+path(other)+"');");
    const writer=session("begin; insert into hero_presets(name,config) values ('Winner','"+JSON.stringify({decorLayers:[{assetId:other}]})+"');\n\\echo READY");
    await waitFor(()=>writer.output().includes("READY"));
    const deletion=session("select begin_hero_decoration_deletion('"+other+"');");
    deletion.peer.stdin.end();
    await waitFor(()=>sql("select count(*) from pg_locks where locktype='advisory' and not granted;")==="1");
    writer.peer.stdin.end("commit;\n");
    assert.equal((await writer.result).code,0);
    assert.equal(JSON.parse((await deletion.result).output).status,"used");

    sql("insert into storage.objects values ('template-assets','"+path(unused)+"');");
    const first=session("begin; select begin_hero_decoration_deletion('"+unused+"');\n\\echo READY");
    await waitFor(()=>first.output().includes("READY"));
    const duplicate=session("select begin_hero_decoration_deletion('"+unused+"');");
    duplicate.peer.stdin.end();
    await waitFor(()=>sql("select count(*) from pg_locks where locktype='advisory' and not granted;")==="1");
    first.peer.stdin.end("commit;\n");
    assert.equal((await first.result).code,0);
    assert.deepEqual(JSON.parse((await duplicate.result).output),{ status:"fenced",paths:[path(unused)] });
    assert.equal(sql("select count(*) from hero_decoration_deletions where id='"+unused+"';"),"1");
  } finally {
    for(const peer of peers)if(peer.exitCode===null)peer.kill();
    if(started)run("pg_ctl",["-D",cluster,"-m","immediate","-w","stop"]);
    if(dirname(root)===resolve(tmpdir())&&basename(root).startsWith("dearday-decor-fence-"))rmSync(root,{recursive:true,force:true});
  }
});

