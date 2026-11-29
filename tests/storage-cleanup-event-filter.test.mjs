import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { countInvitationFolderPhotos, processScopedStorageJob, runScopedStorageCleanup } from "../lib/scoped-invitation-storage-worker.mjs";

const target = "a527a271-5fac-4bb8-b3a4-cf6ed7a44e8c";
const other = "11111111-1111-4111-8111-111111111111";

function fakeDb(rows = [{ id: 1, event_id: target }, { id: 2, event_id: other }, { id: 3, event_id: target, bucket: "invitation-bgm" }]) {
  const jobs = rows
    .map(job => ({ bucket: "invitation-photos", status: "pending", ...job }));
  const state = { filters: [], claims: [], removals: [] };
  const query = {
    select() { return this; },
    or() { return this; },
    in() { return this; },
    like() { return this; },
    lte() { return this; },
    order() { return this; },
    limit() { return this; },
    eq(column, value) {
      state.filters.push([column, value]);
      this.conditions.push([column, value]);
      return this;
    },
    maybeSingle() { return Promise.resolve({ data: jobs.find(j => this.conditions.every(([k,v]) => j[k] === v)) || null, error: null }); },
    then(resolve, reject) {
      const data = jobs.filter(j => this.conditions.every(([k,v]) => j[k] === v));
      return Promise.resolve({ data, count: data.length, error: null }).then(resolve, reject);
    },
  };
  const db = {
    from(name) { assert.equal(name, "invitation_storage_cleanup_jobs"); return { ...query, conditions: [] }; },
    async rpc(name, args) {
      if (name === "count_unqueued_invitation_photo_holds") return { data: 0 };
      if (name === "claim_scoped_invitation_storage_cleanup") {
        state.claims.push(args.p_job_id);
        return { data: [{ bucket: "invitation-photos", storage_path: "test.jpg", attempt: 1 }], error: null };
      }
      assert.equal(name, "settle_scoped_invitation_storage_cleanup");
      return { data: true, error: null };
    },
    storage: { from() { return {
      async info() {
        return state.removals.length ? { error: { status: 404, code: "NoSuchKey" } } : { data: {} };
      },
      async remove(paths) { state.removals.push(...paths); return { error: null }; },
    }; } },
  };
  return { db, state };
}

test("event-scoped worker only claims jobs belonging to the selected event", async () => {
  const { db, state } = fakeDb();
  const result = await runScopedStorageCleanup(db, target);
  assert.ok(state.filters.some(([key]) => key === "event_id"));
  assert.ok(state.filters.filter(([key]) => key === "event_id").every(([,value]) => value === target));
  assert.deepEqual(state.claims, [1]);
  assert.equal(result.removed, 1);
});

test("a scoped run can process more than ten photos and leaves them queued once its deadline expires", async () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({ id: i + 1, event_id: target }));
  const deferred = fakeDb(rows);
  const unfinished = await runScopedStorageCleanup(deferred.db, target, { deadline: 0 });
  assert.equal(unfinished.truncated, true);
  assert.deepEqual(deferred.state.claims, []);
  const ready = fakeDb(rows);
  const finished = await runScopedStorageCleanup(ready.db, target);
  assert.equal(finished.removed, 13);
  assert.deepEqual(ready.state.claims, rows.map(row => row.id));
});

test("folder verification paginates and descends without crossing event scope", async () => {
  const calls = [];
  const prefix = "owner/photo/" + target;
  const bucket = {
    async list(path, { offset }) {
      calls.push([path, offset]);
      if (path === prefix && offset === 0) return { data: Array.from({ length: 100 }, () => ({ id: "object" })) };
      if (path === prefix) return { data: [{ name: "nested", id: null }] };
      if (path === prefix + "/nested") return { data: [{ id: "child" }] };
      return { data: [] };
    },
  };
  assert.equal(await countInvitationFolderPhotos(bucket, "owner", target), 101);
  assert.ok(calls.some(([path, offset]) => path === prefix && offset === 100));
  assert.ok(calls.every(([path]) => path.includes("/" + target)));
});

test("photo cleanup requires an explicit missing-object response before settling success", async () => {
  const missing = { status: 404, code: "NoSuchKey" };
  const cases = [
    { before: missing, succeeds: true, removes: 0 },
    { after: missing, succeeds: true, removes: 1 },
    { after: null, succeeds: false, removes: 1 },
    { after: { status: 404, code: "NoSuchBucket", message: "Bucket not found" }, succeeds: false, removes: 1 },
    { before: { status: 403, code: "AccessDenied" }, succeeds: false, removes: 0 },
    { removeError: new Error("network"), succeeds: false, removes: 1 },
  ];
  for (const { before, after, removeError, succeeds, removes } of cases) {
    let calls = 0;
    let deletes = 0;
    let settled;
    const db = {
      async rpc(name, args) {
        if (name.startsWith("claim")) return { data: [{ bucket: "invitation-photos", storage_path: "object.jpg", attempt: 1 }] };
        settled = args.p_succeeded;
        return { data: true };
      },
      storage: { from: () => ({
        async info() { return { data: {}, error: calls++ === 0 ? before : after }; },
        async remove() { deletes++; return { error: removeError }; },
      }) },
    };
    assert.equal(await processScopedStorageJob(db, 1), succeeds ? "removed" : "failed");
    assert.equal(settled, succeeds);
    assert.equal(deletes, removes);
  }
});

test("production cleanup requires an event ID or a separate global rollout gate", () => {
  const source = readFileSync(new URL("../app/api/retention/storage-cleanup/route.js", import.meta.url), "utf8");
  assert.match(source, /RETENTION_STORAGE_CLEANUP_EVENT_ID/);
  assert.match(source, /RETENTION_STORAGE_GLOBAL_ENABLED/);
  assert.match(source, /Global Storage cleanup not enabled/);
  assert.ok(source.includes("runScopedStorageCleanup(db, validEventId ? eventId : null)"));
});
