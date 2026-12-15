import assert from "node:assert/strict";
import test from "node:test";
import { reviewPhotoHolds } from "../lib/invitation-photo-hold-review.mjs";

test("rechecks 133 historical holds, preserves audit rows, and uses dry-run for the remaining photo", async () => {
  const jobs = Array.from({ length: 133 }, (_, id) => ({
    id, event_id: "event", owner_id: "owner", storage_path: "owner/photo/event/" + id,
    updated_at: "2026-11-23T00:00:00Z",
  }));
  const audits = [{
    event_id: "event", owner_id: "owner", event_title: "원래 초대장", recorded_at: "2026-11-23T00:00:00Z",
    photo_cleanup_holds: [{ path: jobs[0].storage_path }],
  }];
  const rpc = [];
  const db = {
    from(table) {
      const rows = table === "invitation_deletion_audit" ? audits : jobs;
      const query = {
        select: () => query, eq: () => query, or: () => query, order: () => query,
        range: async (from, to) => ({ data: rows.slice(from, to + 1) }),
      };
      return query;
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://example.test/signed" } }),
      info: async path => path === jobs[132].storage_path
      ? { data: { size: 1 } }
      : { error: { statusCode: "404", message: "Object not found" } } }) },
    async rpc(name, args) {
      rpc.push([name, args]);
      return { data: { mode: "dry-run", eligible: 1, excluded: {} } };
    },
  };
  const result = await reviewPhotoHolds(db, { since: "2026-12-08T00:00:00Z" });
  assert.deepEqual(result.overall, { missing: 132, remaining: 1, unconfirmed: 0 });
  assert.deepEqual(result.selected, { missing: 0, remaining: 0, unconfirmed: 0 });
  assert.equal(result.jobStates[132].safety.eligible, 1);
  assert.deepEqual(result.remaining, [{
    eventId: "event", title: "원래 초대장", heldAt: jobs[132].updated_at,
    path: jobs[132].storage_path, previewUrl: "https://example.test/signed",
  }]);
  assert.deepEqual(rpc, [["recover_deleted_invitation_photos", { p_event: "event", p_apply: false }]]);
  const timedOut = await reviewPhotoHolds(db, { deadline: 0 });
  assert.deepEqual(timedOut.overall, { missing: 0, remaining: 0, unconfirmed: 133 });
  db.storage.from = () => ({ info: async () => ({ error: { status: 403, message: "Forbidden" } }) });
  assert.equal((await reviewPhotoHolds(db, {})).overall.unconfirmed, 133);
});
