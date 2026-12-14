import config from "../vercel.json" with { type: "json" };

const cron = config.crons.find(job => job.path === "/api/retention/account-withdrawals");
const daily = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron?.schedule ?? "");
const twoDigits = value => String(value).padStart(2, "0");
const scheduledKst = daily ? `매일 ${twoDigits((Number(daily[2]) + 9) % 24)}:${twoDigits(daily[1])} KST` : null;
const table = "account_withdrawal_cron_runs";

const failureLabels = new Map([
  ["RETRY_REQUIRED", "재시도 필요 · 상세 원인 기록 없음"],
  ["WITHDRAWAL_PROTECTED", "탈퇴 보호 계정"],
  ["WITHDRAWAL_EVENT", "초대장 삭제 결과를 확인할 수 없음"],
  ["ACCOUNT_WITHDRAWING", "탈퇴 계정 보호 규칙이 정리 작업을 차단함"],
  ["WITHDRAWAL_STORAGE_PENDING", "Storage 참조 또는 사용 중인 파일 정리 대기"],
  ["WITHDRAWAL_STORAGE_UNVERIFIED", "Storage 파일 소유권 또는 참조 검증 실패"],
  ["WITHDRAWAL_OBJECT_PRESENT", "삭제 확인 시 Storage 파일이 남아 있음"],
  ["WITHDRAWAL_AUTH_BLOCKED", "Auth 삭제 선행 조건 미충족"],
  ["INVITATION_CLEANUP_FAILED", "초대장 정리 단계 실패"],
  ["STORAGE_CLEANUP_FAILED", "Storage 정리 단계 실패"],
  ["AUTH_CLEANUP_FAILED", "Auth 계정 삭제 단계 실패"],
  ["WITHDRAWAL_FINALIZE_FAILED", "탈퇴 완료 기록 저장 실패"],
]);

export function withdrawalFailureCode(error, fallback) {
  return failureLabels.has(error?.message) ? error.message : fallback;
}

export async function readWithdrawalStatus(db) {
  const counts = () => db.from("account_withdrawals").select("user_id", { count: "exact", head: true });
  const [pending, complete, failed, recentFailures, lastRun] = await Promise.all([
    counts().is("completed_at", null).is("last_error", null),
    counts().not("completed_at", "is", null),
    counts().is("completed_at", null).not("last_error", "is", null),
    db.from("account_withdrawals").select("user_id,started_at,lease_until,last_error")
      .is("completed_at", null).not("last_error", "is", null).order("started_at", { ascending: false }).limit(20),
    db.from(table).select("started_at,finished_at,status,processed_steps,completed_jobs,retry_jobs")
      .order("started_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if ([pending, complete, failed,recentFailures].some(result => result.error)) throw Error("WITHDRAWAL_STATUS_READ");
  return {
    scheduledKst,
    pending: pending.count,
    complete: complete.count,
    failed: failed.count,
    failures: recentFailures.data.map(row => ({
      userId: row.user_id, startedAt: row.started_at, retryAfter: row.lease_until,
      code: failureLabels.has(row.last_error) ? row.last_error : null,
      message: failureLabels.get(row.last_error) ?? "상세 원인 기록 없음",
    })),
    lastRun: lastRun.data ?? null,
    runUnavailable: Boolean(lastRun.error),
  };
}

export async function startWithdrawalCronRecord(db, request) {
  // The caller has already verified CRON_SECRET. Direct operator requests to
  // the same endpoint do not replace the scheduled invocation record.
  if (request.headers.get("user-agent") !== "vercel-cron/1.0") return null;
  const schedule = request.headers.get("x-vercel-cron-schedule");
  if (schedule && schedule !== cron?.schedule) return null;
  try {
    const { data, error } = await db.from(table).insert({}).select("id").single();
    if (error) throw error;
    return data.id;
  } catch {
    console.error("[account-withdrawal] Cron start could not be recorded");
    return null;
  }
}

export async function finishWithdrawalCronRecord(db, id, status, processed, completed, retries) {
  if (!id) return;
  try {
    const { error } = await db.from(table).update({
      finished_at: new Date().toISOString(), status,
      processed_steps: processed, completed_jobs: completed, retry_jobs: retries,
    }).eq("id", id);
    if (error) throw error;
  } catch {
    console.error("[account-withdrawal] Cron result could not be recorded");
  }
}
