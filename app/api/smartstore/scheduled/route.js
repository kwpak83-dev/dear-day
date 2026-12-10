import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { syncOrders } from "../../../../lib/smartstore/orders.js";

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request) {
  const secret = process.env.SMARTSTORE_BATCH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32 || process.env.SMARTSTORE_SYNC_ENABLED !== "true") return reply({}, 404);
  const expected = Buffer.from("Bearer " + secret);
  const supplied = Buffer.from(request.headers.get("authorization") || "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return reply({}, 401);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !service) return reply({ status: "unavailable" }, 503);
  try {
    const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    return reply(await syncOrders(db, null, { scheduled: true }));
  } catch { return reply({ status: "unavailable" }, 503); }
}
