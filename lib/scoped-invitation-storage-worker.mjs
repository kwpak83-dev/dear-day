const PHOTO = "invitation-photos";
const folders = ["photo", "gallery", "notice"];

export async function processScopedStorageJob(db, id) {
  const { data, error } = await db.rpc("claim_scoped_invitation_storage_cleanup", { p_job_id: id });
  if (error) throw error;
  const claim = data?.[0];
  if (!claim) return "skipped";
  let succeeded = false;
  try {
    if (claim.bucket === PHOTO) succeeded = await removeAndVerify(db.storage.from(PHOTO), claim.storage_path);
  } catch {
    // A transport error does not establish the outcome of a delete.
  }
  const settled = await db.rpc("settle_scoped_invitation_storage_cleanup", {
    p_job_id: id, p_attempt: claim.attempt, p_succeeded: succeeded,
  });
  if (settled.error) throw settled.error;
  if (settled.data !== true) return "unconfirmed";
  return succeeded ? "removed" : "failed";
}

export async function countInvitationFolderPhotos(bucket, ownerId, eventId, deadline = Date.now() + 8000) {
  const prefixes = folders.map(folder => ownerId + "/" + folder + "/" + eventId);
  let count = 0;
  for (const prefix of prefixes) {
    for (let offset = 0;; offset += 100) {
      if (Date.now() >= deadline) throw new Error("Photo inventory deadline reached");
      const { data, error } = await bucket.list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
      if (error || !Array.isArray(data)) throw new Error("Photo folder listing unconfirmed");
      for (const entry of data) {
        if (entry.id) count++;
        else if (entry.name && !entry.name.includes("/") && entry.name !== "." && entry.name !== "..") prefixes.push(prefix + "/" + entry.name);
        else throw new Error("Unexpected Storage listing");
      }
      if (data.length < 100) break;
    }
  }
  return count;
}

export async function countPhotoCleanupStatuses(db, eventId, ownerId) {
  const query = status => {
    const q = db.from("invitation_storage_cleanup_jobs").select("id", { count: "exact", head: true })
      .eq("bucket", PHOTO).eq("status", status);
    if (eventId) q.eq("event_id", eventId);
    if (ownerId) q.eq("owner_id", ownerId);
    return q;
  };
  const [pending, retry, failed, held, blockedPending, blockedRetry, done] = await Promise.all([
    query("pending"), query("retry"), query("failed"), query("failed").like("last_error", "Preserved:%"),
    query("pending").eq("last_error", "Storage reference or ownership requires review"),
    query("retry").eq("last_error", "Storage reference or ownership requires review"), query("done"),
  ]);
  if ([pending, retry, failed, held, blockedPending, blockedRetry, done].some(x => x.error || !Number.isInteger(x.count))) {
    throw new Error("Photo cleanup counts unavailable");
  }
  return { pending: Math.max(0, pending.count - blockedPending.count),
    retry: Math.max(0, retry.count - blockedRetry.count), failed: Math.max(0, failed.count - held.count),
    held: held.count + blockedPending.count + blockedRetry.count, done: done.count };
}

async function verifyDeletedInvitationPhotos(db, eventId) {
  const audit = await db.from("invitation_deletion_audit").select("owner_id,photo_cleanup_holds")
    .eq("event_id", eventId).eq("outcome", "completed").eq("storage_cleanup_eligible", true)
    .order("recorded_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
  if (audit.error) throw audit.error;
  if (!audit.data) return { status: "unverified" };
  const { owner_id: ownerId, photo_cleanup_holds: holds } = audit.data;
  const [counts, remainingCount] = await Promise.all([
    countPhotoCleanupStatuses(db, eventId, ownerId),
    countInvitationFolderPhotos(db.storage.from(PHOTO), ownerId, eventId).catch(() => null),
  ]);
  let verifiedInventory = Array.isArray(holds);
  if (!verifiedInventory && remainingCount === 0 && counts.done > 0 && !counts.pending && !counts.retry && !counts.failed && !counts.held) {
    // Older manual deletions have no snapshot. Preserve a verified result for
    // completed jobs only when every recorded path belongs to the listed folders.
    const paths = await db.from("invitation_storage_cleanup_jobs").select("storage_path")
      .eq("event_id", eventId).eq("owner_id", ownerId).eq("bucket", PHOTO).eq("status", "done").limit(1000);
    verifiedInventory = !paths.error && paths.data?.length === counts.done && paths.data.every(({ storage_path }) =>
      folders.some(folder => storage_path?.startsWith(ownerId + "/" + folder + "/" + eventId + "/")));
  }
  const status = holds?.length || counts.held ? "held"
    : counts.failed ? "failed" : counts.retry ? "retry" : counts.pending ? "pending"
    : remainingCount === null ? "unconfirmed" : remainingCount ? "remaining"
    : !verifiedInventory ? "unverified" : counts.done ? "verified_zero" : "no_photos";
  return { ...counts, status, remainingCount, remaining: remainingCount === null ? null : remainingCount > 0,
    held: Math.max(holds?.length || 0, counts.held) };
}

export async function reportExpiredInvitationPhotos(db, eventIds) {
  if (!eventIds.length) return {};
  const photoCleanup = await Promise.all(eventIds.map(async eventId => {
    try { return { eventId, ...await verifyDeletedInvitationPhotos(db, eventId) }; }
    catch { return { eventId, status: "unconfirmed", remainingCount: null }; }
  }));
  return {
    photoCleanup,
    photoVerifiedZero: photoCleanup.filter(event => ["verified_zero", "no_photos"].includes(event.status)).length,
    photoNeedsReview: photoCleanup.filter(event =>
      ["held", "failed", "remaining", "unconfirmed", "unverified"].includes(event.status)).length,
  };
}

export async function runScopedStorageCleanup(db, eventId = null, { deadline = Date.now() + 35000 } = {}) {
  const report = { mode: "execute", removed: 0, failed: 0, skipped: 0, unconfirmed: 0 };
  const touched = new Set(eventId ? [eventId] : []);
  const query = db.from("invitation_storage_cleanup_jobs").select("id,event_id")
    .eq("bucket", PHOTO).in("status", ["pending", "retry"]).lte("next_attempt_at", new Date().toISOString());
  if (eventId) query.eq("event_id", eventId);
  const { data, error } = await query.order("next_attempt_at").order("id").limit(100);
  if (error) throw error;
  const jobs = data || [];
  let offset = 0;
  for (; offset < jobs.length && Date.now() < deadline; offset += 5) {
    await Promise.all(jobs.slice(offset, offset + 5).map(async job => {
      if (!Number.isSafeInteger(job.id)) { report.skipped++; return; }
      touched.add(job.event_id);
      try { report[await processScopedStorageJob(db, job.id)]++; }
      catch { report.unconfirmed++; }
    }));
  }
  report.truncated = offset < jobs.length || jobs.length === 100;
  try {
    const counts = await countPhotoCleanupStatuses(db, eventId);
    const auditHolds = await db.rpc("count_unqueued_invitation_photo_holds", { p_since: null, p_event: eventId });
    report.photoPendingTotal = counts.pending;
    report.photoRetryTotal = counts.retry;
    report.photoFailedTotal = counts.failed;
    report.photoReviewTotal = auditHolds.error ? null : counts.held + (Number(auditHolds.data) || 0);
  } catch { report.unconfirmed++; }
  return { ...report, ...await reportExpiredInvitationPhotos(db, [...touched].filter(Boolean).slice(0, 10)) };
}

export function objectMissing(error) {
  const status = Number(error?.status ?? error?.statusCode);
  return (status === 404 || (status === 400 && String(error?.statusCode) === "404")) &&
    (error.code === "NoSuchKey" || error.statusCode === "NoSuchKey" ||
      /^Object not found\.?$/i.test(error.message));
}

export async function removeAndVerify(bucket, path) {
  const before = await bucket.info(path);
  if (before.error) return objectMissing(before.error);
  if (!before.data) return false;
  const removed = await bucket.remove([path]);
  if (removed.error) return false;
  return objectMissing((await bucket.info(path)).error);
}
