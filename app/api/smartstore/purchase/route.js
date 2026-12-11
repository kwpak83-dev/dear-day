import { smartstoreAllowed, publicSmartstore } from "../../../../lib/smartstore/audience";
import { createClient } from "@supabase/supabase-js";
import { productUrl } from "../../../../lib/smartstore/product-url";

function response(status, body = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function purchase(request, record) {
  const catalog = process.env.SMARTSTORE_SYNC_ENABLED === "true";
  const allowedUsers = (process.env.DEARDAY_SMARTSTORE_TEST_USER_IDS || "").split(",").map(id => id.trim()).filter(Boolean);
  let url = productUrl(process.env.SMARTSTORE_PRODUCT_URL);
  if ((!catalog && !url) || (!publicSmartstore() && !allowedUsers.length)) return response(404);

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  if (!token) return response(401);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !key) return response(503);

  const auth = createClient(supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } }).auth;
  const { data, error } = await auth.getUser(token);
  if (error || !data?.user) return response(401);
  if (!smartstoreAllowed(data.user.id)) return response(403);
  let ticket;
  if (catalog) {
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!service) return response(503);
    const db = createClient(supabaseUrl, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const products = await db.from("smartstore_products").select("channel_id,event_kind,purchase_url")
      .eq("active", true).order("channel_id");
    if (products.error) return response(503);
    const kind = new URL(request.url).searchParams.get("kind");
    const selection = products.data.find(p => p.event_kind === kind) ||
      (products.data.length === 1 ? products.data[0] : products.data.find(p => p.event_kind === "wedding"));
    url = productUrl(selection?.purchase_url);
    if (record && url) {
      const intent = await db.rpc("smartstore_open_purchase", { p_user: data.user.id, p_channel: selection.channel_id });
      if (intent.error) return response(503);
      // An existing entry for another product still permits checkout; the ordinary
      // sync and administrator lookup can pick it up without issuing a second ticket.
      ticket = intent.data;
    }
  }
  return url ? response(200, { url, syncEnabled: catalog, ticket }) : response(404);
}

export const GET = request => purchase(request, false);
export const POST = request => purchase(request, true);
