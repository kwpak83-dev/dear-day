import { createClient } from "@supabase/supabase-js";
import { classifySource, DEFAULT_CHANNELS, isBot } from "../../../lib/analytics.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actions = new Set(["visit", "start", "authenticated", "complete", "view", "kakao", "copy"]);
const done = () => new Response(null, { status: 204 });

export async function POST(request) {
  // Local development and preview deployments share the database configuration.
  // Only the actual public site may contribute production analytics.
  if (!["dearday.kr", "www.dearday.kr"].includes(new URL(request.url).hostname)) return done();
  if (isBot(request.headers.get("user-agent")) || request.headers.get("sec-fetch-site") === "cross-site") return done();
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return done();
  if (Number(request.headers.get("content-length")) > 4096) return done();
  try {
    const raw = await request.text();
    if (raw.length > 4096) return done();
    const body = JSON.parse(raw);
    if (!uuid.test(body.visitor || "") || !actions.has(body.action)) return done();
    const invitationAction = ["view", "kakao", "copy"].includes(body.action);
    if (invitationAction && !uuid.test(body.eventId || "")) return done();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !service) return done();
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    let user = null;
    const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") || "")?.[1];
    if (!invitationAction && token) {
      const { data, error } = await db.auth.getUser(token);
      if (error || data?.user?.app_metadata?.withdrawal_started) return done();
      user = data?.user?.id || null;
    }
    let source = "direct";
    if (!invitationAction) {
      const { data } = await db.from("analytics_settings").select("channels").eq("singleton", true).maybeSingle();
      source = classifySource(body, data?.channels?.length ? data.channels : DEFAULT_CHANNELS);
    }
    await db.rpc("record_analytics_signal", { p_visitor: body.visitor, p_action: body.action, p_source: source,
      p_event: invitationAction ? body.eventId : null, p_user: user });
  } catch {}
  return done();
}
