import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server.js";
import { createClient } from "@supabase/supabase-js";
import { withdrawalFailureCode } from "./account-withdrawal-monitor.js";

export const withdrawalStateCookie = "dear-day-withdrawal-state";
export const withdrawalStatusCookie = "dear-day-withdrawal-status";
export const withdrawalCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 };
export const newWithdrawalState = () => "wd." + randomBytes(32).toString("base64url");
export const hashWithdrawalState = state => createHash("sha256").update(state).digest("hex");
export const withdrawalEnabled = () => process.env.ACCOUNT_WITHDRAWAL_ENABLED === "true" && Boolean(process.env.CRON_SECRET);
export const protectedWithdrawalIds = () => (process.env.DEARDAY_SUPER_ADMIN_IDS || "").split(",").map(value => value.trim())
  .filter(value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value));

export function withdrawalDb(timeout = 5000) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, options) => fetch(input, { ...options, signal: AbortSignal.timeout(timeout) }) },
  });
}

export function withdrawalRedirect(request, status) {
  const path = status === "processing" ? "/withdrawal/accepted" : "/my-profile?withdrawal=" + status;
  const response = NextResponse.redirect(new URL(path, request.url));
  response.cookies.delete(withdrawalStateCookie);
  return response;
}

export async function finishNaverWithdrawal(request, db, state, naverId, token) {
  const key = randomUUID();
  const { data: userId, error } = await db.rpc("confirm_account_withdrawal", {
    p_hash: hashWithdrawalState(state), p_email: "naver-" + naverId + "@accounts.dear-day.com",
    p_protected: protectedWithdrawalIds(), p_status: key,
  });
  if (error) return withdrawalRedirect(request, "retry");
  if (!userId) return withdrawalRedirect(request, "not-confirmed");
  try {
    const result = await fetch("https://nid.naver.com/oauth2.0/revoke", {
      method: "POST", body: new URLSearchParams({
        client_id: process.env.NAVER_CLIENT_ID, client_secret: process.env.NAVER_CLIENT_SECRET,
        token, token_type_hint: "access_token",
      }), signal: AbortSignal.timeout(4000), cache: "no-store",
    });
    if (result.ok) await db.from("account_withdrawals").update({ provider_revoked: true }).eq("user_id", userId);
  } catch {
    // Continue local removal. The status page links to Naver's account connection controls.
  }
  const response = withdrawalRedirect(request, "processing");
  response.cookies.set(withdrawalStatusCookie, key, { ...withdrawalCookieOptions, maxAge: 7 * 86400 });
  after(async () => {
    try {
      const workerDb = withdrawalDb(3000);
      if (workerDb) await processNewAccountWithdrawal(workerDb, userId);
    } catch {
      // The durable job remains available to Cron after its lease expires.
      console.error("[account-withdrawal] Immediate cleanup interrupted");
    }
  });
  return response;
}

async function required(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function processNewAccountWithdrawal(db, userId, deadline = Date.now() + 20000) {
  if (!userId) throw Error("Withdrawal target required");
  while (Date.now() < deadline) {
    const result = await processAccountWithdrawal(db, userId, deadline);
    if (!result.processed || result.complete || result.pending || result.deferred) return;
  }
}

export async function processAccountWithdrawal(db, target = null, deadline = Infinity) {
  const now = new Date().toISOString();
  const jobs = db.from("account_withdrawals").select("user_id,status_key")
    .is("completed_at", null).or("lease_until.is.null,lease_until.lt." + now);
  if (target) jobs.eq("user_id", target);
  const [job] = await required(jobs.order("started_at").limit(1));
  if (!job) return { processed: false };
  const userId = job.user_id;
  const lease = new Date(Date.now() + 120000).toISOString();
  const [claimed] = await required(db.from("account_withdrawals").update({ lease_until: lease })
    .eq("user_id", userId).is("completed_at", null).or("lease_until.is.null,lease_until.lt." + now).select("user_id"));
  if (!claimed) return { processed: false };
  const progress = fields => required(db.from("account_withdrawals").update(fields).eq("user_id", userId).eq("lease_until", lease));
  const retry = error => progress({ last_error: error, lease_until: new Date(Date.now() + 300000).toISOString() });
  const defer = async () => {
    await progress({ lease_until: null, last_error: null });
    return { processed: true, deferred: true };
  };
  let failureStage = "INVITATION_CLEANUP_FAILED";
  try {
    if (protectedWithdrawalIds().includes(userId)) throw Error("WITHDRAWAL_PROTECTED");
    const events = await required(db.from("events").select("id,updated_at").eq("owner_id", userId).order("id").limit(5));
    for (const event of events) {
      if (Date.now() >= deadline) return await defer();
      const deleted = await required(db.rpc("delete_withdrawn_invitation", {
        p_event: event.id, p_owner: userId, p_expected_updated_at: event.updated_at,
      }));
      if (!deleted) throw Error("WITHDRAWAL_EVENT");
    }
    if (events.length) { await progress({ lease_until: null, last_error: null }); return { processed: true }; }

    failureStage = "STORAGE_CLEANUP_FAILED";
    const files = await required(db.from("account_withdrawal_files").select("bucket,path,retain_until")
      .eq("user_id", userId).order("bucket").order("path").limit(4));
    for (const file of files) {
      if (Date.now() >= deadline) return await defer();
      const params = { p_user: userId, p_bucket: file.bucket, p_path: file.path };
      const action = await required(db.rpc("account_withdrawal_file_action", params));
      if (action === "wait") throw Error("WITHDRAWAL_STORAGE_PENDING");
      if (action === "remove") {
        const storage = db.storage.from(file.bucket);
        if (file.retain_until) {
          const archivedPath = "withdrawn/" + job.status_key + "/" + hashWithdrawalState(file.path) + ".webp";
          const archived = await storage.info(archivedPath);
          if (archived.error) {
            if (Number(archived.error.statusCode) !== 404) throw archived.error;
            await required(storage.copy(file.path, archivedPath));
          }
          await required(db.from("account_withdrawal_retained_files").upsert(
            { path: archivedPath, subject: job.status_key, purge_at: file.retain_until },
            { onConflict: "path", ignoreDuplicates: true },
          ));
        }
        await required(storage.remove([file.path]));
      }
      if (!["remove", "shared"].includes(action)) throw Error("WITHDRAWAL_STORAGE_UNVERIFIED");
      await required(db.rpc("finish_account_withdrawal_file", { ...params, p_removed: action === "remove" }));
    }
    if (files.length) { await progress({ lease_until: null, last_error: null }); return { processed: true }; }

    failureStage = "AUTH_CLEANUP_FAILED";
    if (Date.now() >= deadline) return await defer();
    if (!(await required(db.rpc("prepare_account_withdrawal_auth_delete", { p_user: userId }))))
      throw Error("WITHDRAWAL_AUTH_BLOCKED");
    const { error } = await db.auth.admin.deleteUser(userId);
    if (error && error.code !== "user_not_found") throw error;
    failureStage = "WITHDRAWAL_FINALIZE_FAILED";
    await progress({ completed_at: new Date().toISOString(), lease_until: null, last_error: null });
    return { processed: true, complete: true };
  } catch (error) {
    await retry(withdrawalFailureCode(error, failureStage));
    return { processed: true, pending: true };
  }
}
