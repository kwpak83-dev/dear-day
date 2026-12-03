import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import test from "node:test";

const id = "10000000-0000-4000-8000-000000000001";
const folder = "hero-decoration-library";
const original = folder + "/" + id + ".png";
const mobile = folder + "/" + id + "-mobile.webp";
const code = (await readFile(new URL("../app/api/admin/hero-decoration-library/route.js", import.meta.url), "utf8"))
  .replace(/^import .*$/gm, "").replace(/^export /gm, "");

function fixture({ admin = true, validToken = true, failPage, missingFence = false, foreignPath, failedVerification = false } = {}) {
  const files = new Set([original, mobile]);
  const calls = [];
  let used = false;
  let partial = false;
  let pending = false;
  const storage = {
    getPublicUrl: path => ({ data: { publicUrl: "https://fixture.invalid/" + path } }),
    async list(_folder, { offset }) {
      calls.push(["list", offset]);
      if (offset === failPage) return { error: true };
      const entries = [...files].sort().map(path => ({ name: path.slice(folder.length + 1) }));
      return { data: entries.slice(offset, offset + 100) };
    },
    async remove(paths) {
      calls.push(["remove", ...paths]);
      if (partial) {
        files.delete(original);
        return { error: true };
      }
      for (const path of paths) files.delete(path);
      return { error: null };
    },
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: validToken ? { id: "admin" } : null } }) },
    storage: { from: value => { assert.equal(value, "template-assets"); return storage; } },
    async rpc(name) {
      calls.push([name]);
      if (name === "is_admin") return { data: admin };
      if (missingFence) return { error: { code: "PGRST202" } };
      if (name === "hero_decoration_usage") return { data: { usage: {}, pending: pending ? [id] : [] } };
      if (name === "begin_hero_decoration_deletion") {
        if (used) return { data: { status: "used", usedBy: [{ id, kind: "hero", name: "Fixture HERO" }] } };
        pending = true;
        return { data: { status: "fenced", paths: foreignPath ? [foreignPath] : [original, mobile].filter(path => files.has(path)) } };
      }
      if (name === "finish_hero_decoration_deletion") {
        if (failedVerification || files.has(original) || files.has(mobile)) return { data: false };
        pending = false;
        return { data: true };
      }
      throw new Error("Unexpected RPC " + name);
    },
  };
  const route = runInNewContext(code + "\n({GET, DELETE})", {
    URL, Response, createClient: () => client,
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: "http://fixture.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture" } },
  });
  const request = (query, auth = true) => new Request("https://fixture.invalid/api?" + query, {
    headers: auth ? { Authorization: "Bearer fixture" } : {},
  });
  return { route, files, calls, request, use: () => { used = true; }, partial: value => { partial = value; } };
}

test("a failed partial removal stays pending and only retries the remaining object", async () => {
  const f = fixture();
  f.files.add(folder + "/system.webp");
  f.partial(true);
  assert.equal((await f.route.DELETE(f.request("id=" + id))).status, 502);
  assert.equal(f.files.has(original), false);
  assert.equal(f.files.has(mobile), true);
  const pending = await (await f.route.GET(f.request("usage=1"))).json();
  assert.equal(pending.assets[0].usageStatus, "pending");
  f.partial(false);
  const done = await f.route.DELETE(f.request("id=" + id));
  assert.deepEqual(await done.json(), { id, deleted: true });
  assert.deepEqual(f.calls.filter(([op]) => op === "remove"), [["remove",original,mobile],["remove",mobile]]);
  assert.deepEqual([...f.files], [folder + "/system.webp"]);
  assert.deepEqual(await (await f.route.GET(f.request("usage=1"))).json(), { assets: [] });
});

test("unexpected paths and failed post-delete verification never report success", async () => {
  const foreign = fixture({ foreignPath: "system/" + id + ".png" });
  assert.equal((await foreign.route.DELETE(foreign.request("id=" + id))).status, 503);
  assert.equal(foreign.calls.some(([op]) => op === "remove"), false);
  const uncertain = fixture({ failedVerification: true });
  const failed = await uncertain.route.DELETE(uncertain.request("id=" + id));
  assert.equal(failed.status, 502);
  assert.equal((await failed.json()).deleted, undefined);
});

test("references, missing migration, invalid ID and authorization failures never call Storage remove", async () => {
  const inUse = fixture(); inUse.use();
  const blocked = await inUse.route.DELETE(inUse.request("id=" + id));
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).usedBy[0].name, "Fixture HERO");
  const unavailable = fixture({missingFence:true});
  const deferred = await unavailable.route.DELETE(unavailable.request("id=" + id));
  assert.equal(deferred.status, 503);
  assert.equal((await deferred.json()).physicalDeletionDeferred, true);
  const unknown = await (await unavailable.route.GET(unavailable.request("usage=1"))).json();
  assert.equal(unknown.assets[0].usageStatus,"unknown");
  const visitor = fixture({admin:false});
  const badToken = fixture({validToken:false});
  assert.equal((await visitor.route.DELETE(visitor.request("id=" + id))).status,403);
  assert.equal((await badToken.route.DELETE(badToken.request("id=" + id))).status,401);
  assert.equal((await inUse.route.DELETE(inUse.request("id=" + id,false))).status,401);
  assert.equal((await inUse.route.DELETE(inUse.request("id=../system.webp"))).status,400);
  for (const f of [inUse,unavailable,visitor,badToken]) assert.equal(f.calls.some(([op])=>op==="remove"),false);
});

test("Storage inventory enumerates more than 1000 entries and fails closed after a page error", async () => {
  for (const failPage of [undefined,1000]) {
    const f = fixture({failPage});
    for (let i=0;i<1002;i++) f.files.add(folder + "/system-" + i + ".webp");
    const response = await f.route.GET(f.request("usage=1"));
    assert.ok(f.calls.some(([op,offset])=>op==="list"&&offset===1000));
    if(failPage){assert.equal(response.status,500);continue;}
    const {assets} = await response.json();
    assert.equal(assets.length,1);
    assert.equal(assets[0].mobile_storage_path,mobile);
  }
});

