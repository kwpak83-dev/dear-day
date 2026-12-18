async function purgeScope(db, scope) {
  try {
    const { data, error } = await db.rpc("purge_analytics_raw", { p_scope: scope }).abortSignal(AbortSignal.timeout(3000));
    if (error) {
      // Older schemas can continue running the existing withdrawal Cron.
      if (["PGRST202", "42883"].includes(error.code)) return { status: "not_installed" };
      return { status: "failed" };
    }
    return data?.status === "finished" || data?.status === "busy" ? data : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

export async function runAnalyticsRetention(db) {
  // Independent transactions avoid holding session and event-child locks
  // in opposite order to existing Auth/event cascades.
  const sessions = await purgeScope(db, "sessions");
  if (sessions.status === "not_installed") return sessions;
  const hits = await purgeScope(db, "hits");
  const statuses = [sessions.status, hits.status];
  const status = statuses.some(value => !["finished", "busy"].includes(value)) ? "failed"
    : statuses.includes("busy") ? "busy" : "finished";
  return { status, sessions: sessions.removed ?? 0, hits: hits.removed ?? 0 };
}
