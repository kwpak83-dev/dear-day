import { authenticateInquiry, inquiryJson as json } from "../../../../lib/inquiry-auth";
import { recipientAutoEnabled, syncOrders, testUser } from "../../../../lib/smartstore/orders";
import { PURCHASE_LOOKUP_INTERVAL_MS, PURCHASE_LOOKUP_LIMIT } from "../../../../lib/smartstore/purchase-policy";

async function purchaseState(db, userId, ticket) {
  const query = db.from("smartstore_purchase_intents").select("opened_at,channel_id,ticket,attempts,last_attempt_at,follow_up_at")
    .eq("user_id", userId);
  if (ticket) query.eq("ticket", ticket);
  const { data: purchase, error } = await query.maybeSingle();
  if (error) throw Error("SMARTSTORE_PURCHASE_READ");
  if (!purchase) return {};
  const openedAt = Date.parse(purchase.opened_at);
  const expiresAt = openedAt + 30 * 60000;
  const late = Date.now() >= expiresAt;
  const { data: identity, error: identityError } = await db.from("smartstore_recipient_identities")
    .select("recipient_key").eq("user_id", userId).maybeSingle();
  if (identityError) throw Error("SMARTSTORE_PURCHASE_IDENTITY");
  if (!identity?.recipient_key) return { purchase, expiresAt, late };
  const orders = await db.from("smartstore_orders").select("user_id,grant_id,granted_at,match_status,auto_review_reason")
    .eq("recipient_key", identity.recipient_key).eq("channel_id", purchase.channel_id)
    .gte("paid_at", purchase.opened_at).lt("paid_at", new Date(late ? openedAt + 60 * 60000 : expiresAt).toISOString()).limit(2);
  if (orders.error) throw Error("SMARTSTORE_PURCHASE_READ");
  const [order] = orders.data;
  const confirmed = orders.data.length === 1 && order.user_id === userId && Boolean(order.grant_id && order.granted_at);
  const held = orders.data.length > 1 || Boolean(order && !confirmed &&
    (order.match_status === "ambiguous" || order.auto_review_reason || order.granted_at));
  return { purchase, expiresAt, late, confirmed, held };
}

async function handle(request, refresh) {
  if (process.env.SMARTSTORE_SYNC_ENABLED !== "true") return json({ enabled: false });
  const auth = await authenticateInquiry(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  if (!testUser(auth.user.id)) return json({ enabled: false });
  let intent;
  let readOnly = false;
  if (refresh && request.headers.get("content-type")?.includes("application/json")) {
    const body = await request.json().catch(() => null);
    const ticket = body?.ticket;
    if (body?.discover === true && ticket == null) {
      intent = { userId: auth.user.id };
    } else if (typeof ticket !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ticket)) {
      return json({ error: "구매 확인 요청이 올바르지 않아요." }, 400);
    } else {
      intent = { userId: auth.user.id, ticket };
    }
    readOnly = body.readOnly === true;
  }
  try {
    let sync;
    if (intent && !readOnly) {
      try {
        const state = intent.ticket && await purchaseState(auth.db, auth.user.id, intent.ticket);
        if (state?.confirmed || state?.held) sync = { status: state.confirmed ? "granted" : "held" };
        else {
          if (!intent.ticket) {
            const match = await auth.db.rpc("smartstore_reconcile_recipient", { p_user: auth.user.id });
            if (match.error) throw Error("SMARTSTORE_RECONCILE");
          }
          sync = await syncOrders(auth.db, intent);
        }
      }
      catch { sync = { status: "unavailable" }; }
    }
    const orders = await auth.db.from("smartstore_orders").select("snapshot,paid_at,grant_id,order_status,refunded_at")
      .eq("user_id", auth.user.id).order("paid_at", { ascending: false }).limit(100);
    const pending = await auth.db.from("smartstore_orders").select("product_order_id", { count: "exact", head: true })
      .eq("candidate_user_id", auth.user.id).is("granted_at", null).eq("payable", true).eq("claim_seen", false);
    if (orders.error || pending.error) throw Error("SMARTSTORE_CUSTOMER_READ");
    const state = await purchaseState(auth.db, auth.user.id, intent?.ticket);
    let resumeRecipient = false;
    if (!intent && recipientAutoEnabled() && pending.count > 0) {
      const candidates = auth.db.from("smartstore_orders").select("product_order_id")
        .eq("candidate_user_id", auth.user.id).is("granted_at", null).eq("payable", true)
        .eq("claim_seen", false).is("auto_review_reason", null).limit(1);
      if (state.purchase) candidates.lt("paid_at", state.purchase.opened_at);
      const awaitable = await candidates;
      if (awaitable.error) throw Error("SMARTSTORE_CUSTOMER_READ");
      resumeRecipient = awaitable.data.length > 0;
    }
    const grantIds = orders.data.map(order => order.grant_id).filter(Boolean);
    const grants = grantIds.length ? await auth.db.from("credit_grants").select("id,quantity,remaining,expires_at,refund_lock_id")
      .eq("user_id", auth.user.id).in("id", grantIds) : { data: [] };
    if (grants.error) throw Error("SMARTSTORE_CUSTOMER_CREDITS");
    const spends = grantIds.length ? await auth.db.from("credit_ledger").select("grant_id,amount")
      .eq("user_id", auth.user.id).eq("action", "spend").in("grant_id", grantIds) : { data: [] };
    if (spends.error) throw Error("SMARTSTORE_CUSTOMER_LEDGER");
    let purchaseConfirmed = false;
    let purchaseHeld = false;
    let resumeTicket;
    let followUpTicket;
    let purchaseExpiresAt;
    let purchaseRetryAfterMs;
    let purchaseTicket;
    let purchaseAttempts;
    {
      const { purchase, expiresAt } = state;
      if (purchase) {
        const now = Date.now();
        purchaseConfirmed = Boolean(state.confirmed);
        purchaseHeld = Boolean(state.held);
        purchaseExpiresAt = expiresAt;
        purchaseTicket = purchase.ticket;
        purchaseAttempts = purchase.attempts;
        purchaseRetryAfterMs = purchase.last_attempt_at ? Math.max(0, Date.parse(purchase.last_attempt_at) + PURCHASE_LOOKUP_INTERVAL_MS - now) : 0;
        if (intent?.ticket && !state.late && !purchaseConfirmed && !purchaseHeld && purchase.attempts >= PURCHASE_LOOKUP_LIMIT &&
            !["capacity", "expired"].includes(sync?.status)) sync = { status: "exhausted" };
        if (!intent && !purchaseConfirmed && !purchaseHeld && now < expiresAt && purchase.attempts > 0 &&
            purchase.attempts < PURCHASE_LOOKUP_LIMIT) resumeTicket = purchase.ticket;
        if (!intent && !purchaseConfirmed && !purchaseHeld && state.late && !purchase.follow_up_at &&
            now - Date.parse(purchase.opened_at) <= 7 * 86400000) followUpTicket = purchase.ticket;
      }
    }
    const byId = new Map(grants.data.map(grant => [grant.id, grant]));
    return json({ enabled: true, pending: pending.count > 0, purchaseConfirmed, purchaseHeld, purchaseExpiresAt,
      purchaseTicket, purchaseAttempts, purchaseRetryAfterMs, resumeTicket, followUpTicket, resumeRecipient, sync, orders: orders.data.map(order => {
      const grant = byId.get(order.grant_id);
      return { name: order.snapshot.name, amount: order.snapshot.paidAmount, purchasedAt: order.paid_at,
        granted: grant?.quantity, remaining: grant?.remaining, used: spends.data.filter(row => row.grant_id === order.grant_id)
          .reduce((sum, row) => sum - row.amount, 0), expiresAt: grant?.expires_at, status: order.order_status, refunded: Boolean(order.refunded_at), refundLocked: Boolean(grant?.refund_lock_id) };
    }) });
  } catch { return json({ error: "구매 내역을 불러오지 못했어요." }, 503); }
}

export const GET = request => handle(request, false);
export const POST = request => handle(request, true);
