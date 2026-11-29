import { inspectStorageReferences } from "../../../../lib/invitation-storage-references";
import { cleanupFailureCategory } from "../../../../lib/storage-cleanup-diagnostics";
import { hasInvitationScopedUpload } from "../../../../lib/invitation-storage-cleanup-scope";
import { createClient } from "@supabase/supabase-js";
import { withRetentionRunLog } from "../../../../lib/retention-run-log.mjs";
import { timingSafeEqual } from "node:crypto";
import { countPhotoCleanupStatuses, runScopedStorageCleanup } from "../../../../lib/scoped-invitation-storage-worker.mjs";
import { retentionTestScope } from "../../../../lib/retention-test-scope.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request, cronOnly = false) {
  const authorization = Buffer.from(request.headers.get("authorization") || "");
  // Keep Vercel Cron authentication unchanged. A separate secret permits
  // manual, event-scoped verification without rotating the shared CRON_SECRET.
  const secrets = cronOnly ? [process.env.CRON_SECRET] : [process.env.CRON_SECRET, process.env.RETENTION_STORAGE_TEST_SECRET];
  return secrets.some((secret) => {
    if (!secret) return false;
    const expected = Buffer.from(`Bearer ${secret}`);
    return authorization.length === expected.length && timingSafeEqual(authorization, expected);
  });
}

async function handleRetentionRequest(request) {
  const testEventId = retentionTestScope(request, process.env);
  if (testEventId === false || (!testEventId && !authorized(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (process.env.RETENTION_SCHEMA_READY !== "true") {
    return Response.json({ mode: "disabled", reason: "Schema not enabled", removed: 0 });
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return Response.json({ error: "Configuration missing" }, { status: 503 });
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000) }) } });
  const report = { mode: "dry-run", scanned: 0, referenced: 0, unreferenced: 0, scopedUnreferenced: 0, inFlight: 0, staleReservations: 0, priorErrors: 0, retries: 0, totals: { pending: 0, retry: 0, failed: 0, done: 0 }, failedJobs: [], errors: [], removed: 0 };
  try {
    if (testEventId && process.env.RETENTION_STORAGE_DELETE_ENABLED === "true") {
      // Explicitly authenticated test requests are scoped to this single event.
      // Do not require the production-wide inventory verification flag.
      return Response.json(await runScopedStorageCleanup(db, testEventId), { headers: { "Cache-Control": "no-store" } });
    }
    if (process.env.RETENTION_STORAGE_DELETE_ENABLED === "true" &&
        process.env.RETENTION_STORAGE_INVENTORY_VERIFIED === "true") {
      // Production-wide cleanup requires a separate explicit rollout gate.
      // A scoped test ID always takes precedence over the global switch.
      const eventId = testEventId || process.env.RETENTION_STORAGE_CLEANUP_EVENT_ID;
      const validEventId = typeof eventId === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId);
      if (eventId && !validEventId) {
        return Response.json({ error: "Invalid scoped cleanup event ID" }, { status: 503 });
      }
      if (!validEventId && process.env.RETENTION_STORAGE_GLOBAL_ENABLED !== "true") {
        return Response.json({ error: "Global Storage cleanup not enabled" }, { status: 503 });
      }
      if (!validEventId && !authorized(request, true)) return Response.json({ error: "Unauthorized" }, { status: 401 });
      return Response.json(await runScopedStorageCleanup(db, validEventId ? eventId : null), { headers: { "Cache-Control": "no-store" } });
    }
    if (testEventId) return Response.json({ mode: "disabled", removed: 0 });
    // Count every status, including terminal failures excluded from the 20-item
    // due-work inspection. Head-only exact counts avoid downloading object paths.
    for (const status of ["pending", "retry", "failed", "done"]) {
      const { count, error: countError } = await db
        .from("invitation_storage_cleanup_jobs")
        .select("id", { count: "exact", head: true })
        .eq("bucket", "invitation-photos").eq("status", status);
      if (countError || !Number.isInteger(count)) {
        throw new Error("Storage cleanup status count failed");
      }
      report.totals[status] = count;
    }
    // Show a bounded sample of terminal failures, even though they are not
    // eligible for the due-work scan. Do not expose owner IDs or Storage paths.
    const { data: failedJobs, error: failedError } = await db
      .from("invitation_storage_cleanup_jobs")
      .select("id,bucket,attempts,last_error,updated_at")
      .eq("bucket", "invitation-photos").eq("status", "failed")
      .order("updated_at", { ascending: false })
      .limit(20);
    if (failedError || !Array.isArray(failedJobs)) {
      throw new Error("Storage cleanup failure inspection failed");
    }
    report.failedJobs = failedJobs.map((job) => ({
      id: job.id,
      bucket: job.bucket,
      attempts: job.attempts,
      updatedAt: job.updated_at,
      hasError: Boolean(job.last_error),
      category: cleanupFailureCategory(job.last_error),
      // Diagnostic messages can contain object names or URLs; keep them server-side.
    }));
    const { data: jobs, error } = await db.from("invitation_storage_cleanup_jobs")
      .select("id,event_id,owner_id,bucket,storage_path,status,attempts,last_error,next_attempt_at")
      .eq("bucket", "invitation-photos").in("status", ["pending", "retry"])
      .lte("next_attempt_at", new Date().toISOString())
      .order("id", { ascending: true }).limit(20);
    if (error) throw error;
    for (const job of jobs || []) {
      report.scanned++;
      if (job.status === "retry") report.retries++;
      if (job.last_error) report.priorErrors++;
      try {
        if (job.bucket !== "invitation-photos" ||
            typeof job.storage_path !== "string" ||
            !job.storage_path.startsWith(job.owner_id + "/")) {
          throw new Error("Invalid object ownership");
        }
        // A reserved upload may still be writing to Storage after its event
        // was deleted. Do not label its cleanup object unreferenced.
        const { data: reservations, error: reservationError } = await db
          .from("invitation_upload_reservations")
          .select("id,event_id,owner_id,status,created_at")
          .eq("bucket", job.bucket)
          .eq("storage_path", job.storage_path)
          .limit(1);
        if (reservationError || !Array.isArray(reservations)) {
          throw new Error("Upload reservation inspection failed");
        }
        if (reservations.some((reservation) => reservation.status === "reserved")) {
          report.inFlight++;
          const staleBefore = Date.now() - 24 * 60 * 60 * 1000;
          if (reservations.some((reservation) =>
            reservation.status === "reserved" &&
            (!reservation.created_at || !Number.isFinite(Date.parse(reservation.created_at)) ||
              Date.parse(reservation.created_at) < staleBefore)
          )) report.staleReservations++;
          // This branch reports reservation age only. The photo claim RPC checks the fenced namespace.
          continue;
        }
        const result = await inspectStorageReferences(db, {
          supabaseUrl: url, bucket: job.bucket, path: job.storage_path,
        });
        if (result.referenced) report.referenced++;
        else {
          report.unreferenced++;
          if (hasInvitationScopedUpload(job, reservations[0])) report.scopedUnreferenced++;
        }
      } catch (err) {
        report.errors.push({ id: job.id, category: cleanupFailureCategory(String(err.message || err)) });
      }
    }
    const counts = await countPhotoCleanupStatuses(db);
    const auditHolds = await db.rpc("count_unqueued_invitation_photo_holds", { p_since: null, p_event: null });
    return Response.json({ ...report,
      photoPendingTotal: counts.pending, photoRetryTotal: counts.retry,
      photoFailedTotal: counts.failed, photoReviewTotal: auditHolds.error ? null : counts.held + (Number(auditHolds.data) || 0),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Storage cleanup inspection failed", err);
    return Response.json({ error: "Storage cleanup inspection failed" }, { status: 500 });
  }
}

export async function GET(request) {
  return withRetentionRunLog("storage-cleanup",request,handleRetentionRequest);
}
