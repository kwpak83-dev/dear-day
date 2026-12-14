import { timingSafeEqual } from "node:crypto";
import { processAccountWithdrawal, withdrawalDb } from "../../../../lib/account-withdrawal";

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
  try {
    const now = new Date().toISOString();
    const results = await Promise.all([
      db.from("account_withdrawal_records").delete().lte("purge_at", now),
      db.from("account_withdrawal_requests").delete().lte("expires_at", now),
    ]);
    if (results.some(result => result.error)) throw Error("WITHDRAWAL_PURGE");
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
    let processed = 0;
    while (processed < 4 && Date.now() < deadline) {
      const result = await processAccountWithdrawal(db);
      if (!result.processed) break;
      processed++;
    }
    return Response.json({ processed }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Withdrawal retry required" }, { status: 503 });
  }
}
