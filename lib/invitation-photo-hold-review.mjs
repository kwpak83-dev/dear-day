import { objectMissing } from "./scoped-invitation-storage-worker.mjs";

const PHOTO = "invitation-photos";
const keyOf = row => JSON.stringify([row.event_id, row.owner_id, row.storage_path]);

async function pages(query) {
  const rows = [];
  for (let offset = 0;; offset += 500) {
    const { data, error } = await query().range(offset, offset + 499);
    if (error || !Array.isArray(data)) throw Error("Photo hold inventory unavailable");
    rows.push(...data);
    if (data.length < 500) return rows;
  }
}

export async function reviewPhotoHolds(db, { since, eventId, deadline = Date.now() + 35000 }) {
  const withEvent = q => eventId ? q.eq("event_id", eventId) : q;
  const [jobs, audits] = await Promise.all([
    pages(() => withEvent(db.from("invitation_storage_cleanup_jobs")
      .select("id,event_id,owner_id,storage_path,updated_at").eq("bucket", PHOTO)
      .or("and(status.eq.failed,last_error.like.Preserved:*),and(status.in.(pending,retry),last_error.eq.Storage reference or ownership requires review)")
      .order("id"))),
    pages(() => withEvent(db.from("invitation_deletion_audit")
      .select("id,event_id,owner_id,event_title,recorded_at,photo_cleanup_holds")
      .eq("outcome", "completed").eq("storage_cleanup_eligible", true)
      .order("recorded_at", { ascending: false }).order("id", { ascending: false }))),
  ]);
  const items = new Map();
  for (const job of jobs) items.set(keyOf(job), {
    ...job, selected: !since || Date.parse(job.updated_at) >= Date.parse(since),
  });
  const seen = new Set();
  const titles = new Map();
  for (const audit of audits) {
    const event = JSON.stringify([audit.event_id, audit.owner_id]);
    if (seen.has(event)) continue;
    seen.add(event);
    titles.set(event, audit.event_title || null);
    for (const hold of audit.photo_cleanup_holds || []) {
      const item = { ...audit, id: null, storage_path: hold?.path };
      const key = keyOf(item);
      const existing = items.get(key);
      const selected = !since || Date.parse(audit.recorded_at) >= Date.parse(since);
      items.set(key, existing ? { ...existing, selected: existing.selected || selected } : { ...item, selected });
    }
  }

  const rows = [...items.values()];
  const bucket = db.storage.from(PHOTO);
  const inspections = new Map();
  const overall = { missing: 0, remaining: 0, unconfirmed: 0 };
  const selected = { ...overall };
  const jobStates = {};
  const remaining = [];
  for (let offset = 0; offset < rows.length; offset += 10) {
    await Promise.all(rows.slice(offset, offset + 10).map(async row => {
      let status = "unconfirmed";
      let safety = null;
      try {
        if (Date.now() < deadline && row.owner_id && row.storage_path?.startsWith(row.owner_id + "/")) {
          const { data, error } = await bucket.info(row.storage_path);
          if (objectMissing(error)) status = "missing";
          if (!error && data) {
            status = "remaining";
            if (!inspections.has(row.event_id)) {
              inspections.set(row.event_id, db.rpc("recover_deleted_invitation_photos", {
                p_event: row.event_id, p_apply: false,
              }));
            }
            const result = await inspections.get(row.event_id);
            if (!result.error && result.data?.mode === "dry-run") {
              safety = { eligible: result.data.eligible, excluded: result.data.excluded };
            }
          }
        }
      } catch {
        // Transport and permission failures do not establish absence.
      }
      if (row.id !== null) jobStates[row.id] = { status, safety };
      if (status === "remaining") {
        let previewUrl = null;
        try {
          const preview = await bucket.createSignedUrl(row.storage_path, 300);
          previewUrl = preview.data?.signedUrl || null;
        } catch {
          // Existence and preview access are independent.
        }
        remaining.push({
          eventId: row.event_id,
          title: titles.get(JSON.stringify([row.event_id, row.owner_id])) || null,
          heldAt: row.updated_at || row.recorded_at,
          path: row.storage_path,
          previewUrl,
        });
      }
      overall[status]++;
      if (row.selected) selected[status]++;
    }));
  }
  return { overall, selected, jobStates, remaining };
}
