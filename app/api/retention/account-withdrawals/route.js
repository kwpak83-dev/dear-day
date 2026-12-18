import { timingSafeEqual } from "node:crypto";
import { processAccountWithdrawal, withdrawalDb } from "../../../../lib/account-withdrawal";
import { finishWithdrawalCronRecord, startWithdrawalCronRecord } from "../../../../lib/account-withdrawal-monitor";
import { runAnalyticsRetention } from "../../../../lib/analytics-retention.mjs";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  const received = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || expected.length !== received.length || !timingSafeEqual(expected, received))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const db = withdrawalDb();
  if (!db) return Response.json({ error: "Unavailable" }, { status: 503 });
  const runId = await startWithdrawalCronRecord(db, request);
  // Independent maintenance uses its own bounded requests and keeps the
  // existing withdrawal response, deadline and run status contract.
  const analytics = runAnalyticsRetention(withdrawalDb(3000)).then(result => {
    if (result.status === "failed") console.warn("Analytics retention failed; retry on next daily Cron", result);
    else if (result.status !== "not_installed") console.info("Analytics retention", result);
  });
  let processed = 0, completed = 0, retries = 0;
  try {
    const now = new Date().toISOString();
    const results = await Promise.all([
      db.from("account_withdrawal_records").delete().lte("purge_at", now),
      db.from("account_withdrawal_requests").delete().lte("expires_at", now),
      db.rpc("purge_anonymous_invitation_deletion_history"),
    ]);
    if (results.some((result,index) => result.error &&
      !(index===2 && ["PGRST202","42883"].includes(result.error.code)))) throw Error("WITHDRAWAL_PURGE");
    const retained = await db.from("account_withdrawal_retained_files").select("path").lte("purge_at", now).limit(5);
    if (retained.error) throw retained.error;
    for (const { path } of retained.data) {
      if (!/^withdrawn\/[0-9a-f-]{36}\/[a-f0-9]{64}\.webp$/.test(path)) throw Error("WITHDRAWAL_ARCHIVE_SCOPE");
      const removed = await db.storage.from("inquiry-attachments").remove([path]);
      if (removed.error) throw removed.error;
      const check = await db.storage.from("inquiry-attachments").info(path);
      if (Number(check.error?.statusCode) !== 404) throw Error("WITHDRAWAL_ARCHIVE_VERIFICATION");
      const settled = await db.from("account_withdrawal_retained_files").delete().eq("path", path);
      if (settled.error) throw settled.error;
    }
    const deadline = Date.now() + 22000;
    while (processed < 4 && Date.now() < deadline) {
      const result = await processAccountWithdrawal(db);
      if (!result.processed) break;
      processed++;
      if (result.complete) completed++;
      if (result.pending) retries++;
    }
    await finishWithdrawalCronRecord(db, runId, retries ? "retry_required" : "finished", processed, completed, retries);
    await analytics;
    return Response.json({ processed }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await finishWithdrawalCronRecord(db, runId, "failed", processed, completed, retries);
    await analytics;
    return Response.json({ error: "Withdrawal retry required" }, { status: 503 });
  }
}
