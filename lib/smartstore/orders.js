import { randomUUID } from "node:crypto";
import { changedOrders, orderDetails, withCommerceBudget } from "./commerce.js";
import { fulfillNoDelivery } from "./dispatch.js";
import { recipientKeys } from "./recipient.js";

import { smartstoreAllowed } from "./audience.js";
export const testUser = smartstoreAllowed;
export const recipientAutoEnabled = () => process.env.SMARTSTORE_RECIPIENT_AUTO_GRANTS_ENABLED === "true" &&
  process.env.SMARTSTORE_IDENTITY_ENABLED === "true" && process.env.SMARTSTORE_GRANTS_ENABLED === "true";
const payableStatuses = ["PAYED", "DELIVERING", "DELIVERED", "PURCHASE_DECIDED"];
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
const date = value => typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
const code = value => typeof value === "string" && /^[A-Z][A-Z_0-9]{0,79}$/.test(value) ? value : null;

export function projectOrder(row, products, checkedAt, change) {
  const order = row?.order;
  const p = row?.productOrder;
  const product = products.get(String(p?.productId));
  if (!product || String(p.originalProductId) !== product.origin_id || p.sellerProductCode !== product.seller_code) return null;
  if (!/^\d{1,24}$/.test(String(order?.orderId)) || typeof p.productOrderStatus !== "string" ||
      !integer(p.quantity, 1, 10000) || !integer(p.totalPaymentAmount) || !integer(product.credits_per_unit, 1, 1000) ||
      !integer(p.quantity * product.credits_per_unit, 1, 10000)) throw Error("SMARTSTORE_ORDER_FIELDS");

  const claimSeen = Boolean(change?.claimSeen || p.claimType || p.claimStatus || row.cancel || row.return || row.exchange ||
    row.claim || row.currentClaim?.cancel || row.currentClaim?.return || row.currentClaim?.exchange || (Array.isArray(row.quantityClaims) && row.quantityClaims.length) ||
    ["CANCELED", "RETURNED", "CANCELED_BY_NOPAYMENT"].includes(p.productOrderStatus));
  const recipient = p.shippingAddress || {};
  const keys = recipientKeys(recipient.name, recipient.tel1);
  const paidAt = date(order.paymentDate);
  const confirmedAt = date(p.decisionDate) ?? date(p.purchaseDecisionDate);
  const whole = p.initialQuantity === p.quantity && p.remainQuantity === p.quantity &&
    p.initialPaymentAmount === p.totalPaymentAmount && p.remainPaymentAmount === p.totalPaymentAmount;
  const returned = row.currentClaim?.return ?? row.return;
  const onlyWithdrawnReturns = row.completedClaims == null || (Array.isArray(row.completedClaims) &&
    row.completedClaims.every(claim => claim?.claimType === "RETURN" && claim.claimStatus === "RETURN_REJECT"));
  const returnWithdrawalVerified = p.productOrderStatus === "PURCHASE_DECIDED" && !!confirmedAt && !!paidAt &&
    Date.parse(paidAt) <= Date.parse(confirmedAt) && Date.parse(confirmedAt) <= Date.parse(checkedAt) &&
    whole && p.totalPaymentAmount > 0 && p.claimType === "RETURN" && p.claimStatus === "RETURN_REJECT" &&
    returned?.claimStatus === "RETURN_REJECT" && !returned.refundStandbyStatus &&
    (!row.return || row.return.claimStatus === "RETURN_REJECT") &&
    !row.currentClaim?.cancel && !row.currentClaim?.exchange && !row.cancel && !row.exchange && !row.claim &&
    (row.quantityClaims == null || (Array.isArray(row.quantityClaims) && !row.quantityClaims.length)) &&
    onlyWithdrawnReturns && (!change?.claimStatus || change.claimStatus === "RETURN_REJECT");
  return {
    id: String(p.productOrderId), orderId: String(order.orderId), channel: product.channel_id,
    status: p.productOrderStatus, claimSeen, returnWithdrawalVerified, checkedAt, paidAt, confirmedAt, ...keys,
    claimType: code(p.claimType ?? change?.claimType), claimStatus: code(p.claimStatus ?? change?.claimStatus),
    payable: !claimSeen && whole && payableStatuses.includes(p.productOrderStatus) && !!paidAt &&
      Date.parse(paidAt) <= Date.parse(checkedAt) && p.totalPaymentAmount > 0 &&
      !p.productOption && !p.optionCode && integer(p.optionPrice) && p.optionPrice === 0,
    snapshot: {
      name: product.name, originId: product.origin_id, channelId: product.channel_id, sellerCode: product.seller_code,
      eventKind: product.event_kind, quantity: p.quantity, paidAmount: p.totalPaymentAmount,
      unitPrice: integer(p.unitPrice) ? p.unitPrice : null, grantQuantity: p.quantity * product.credits_per_unit,
      ordererPresent: Boolean(order.ordererName && order.ordererTel), recipientPresent: Boolean(keys.recipientKey),
      deliveryMethod: p.expectedDeliveryMethod === "NOTHING" ? "NOTHING" : null,
    },
  };
}

export async function activeProducts(db) {
  const { data, error } = await db.from("smartstore_products").select("*").eq("active", true);
  if (error) throw Error("SMARTSTORE_PRODUCTS");
  return new Map(data.map(product => [product.channel_id, product]));
}

async function observe(db, rows, products, changes, checkedAt) {
  const observed = [];
  for (const row of rows) {
    const id = String(row.productOrder.productOrderId);
    const order = projectOrder(row, products, checkedAt, changes?.get(id));
    if (!order) continue;
    order.matchStatus = "missing_recipient";
    if (order.recipientKey) {
      const { data, error } = await db.from("smartstore_recipient_identities").select("user_id")
        .eq("recipient_key", order.recipientKey).limit(2);
      if (error) throw Error("SMARTSTORE_IDENTITY_READ");
      order.matchStatus = data.length === 1 ? "candidate" : data.length ? "ambiguous" : "unmatched";
      order.candidateUserId = data.length === 1 ? data[0].user_id : null;
    }
    const { error } = await db.rpc("smartstore_observe_recipient_order", { p_order: order });
    if (error) throw Error("SMARTSTORE_ORDER_STORE");
    observed.push(order);
  }
  return observed;
}

export async function grantObservedOrders(db, orders, requester = null, onGrant = () => {}, deadline = Infinity) {
  if (process.env.SMARTSTORE_GRANTS_ENABLED !== "true") return false;
  const auto = recipientAutoEnabled();
  let granted = false;
  for (const order of orders) {
    if (Date.now() >= deadline) throw Error("SMARTSTORE_SYNC_DEADLINE");
    if (!order.payable || !testUser(order.candidateUserId) || (!auto && requester && order.candidateUserId !== requester)) continue;
    const outcome = auto ? await grantRecipientOrder(db, order) : await grantApprovedOrder(db, order);
    if (outcome.status === "granted") onGrant(order, outcome);
    // A buyer-facing refresh only reports a credit issued to the caller.
    if (outcome.status === "granted" && (!requester || order.candidateUserId === requester)) granted = true;
  }
  return granted;
}

let currentSync;
let currentManualSync;
const prioritySyncs = new Map();
export function syncOrders(db, intent, { scheduled = false, manual = false } = {}) {
  if (process.env.SMARTSTORE_SYNC_ENABLED !== "true") return Promise.resolve({ status: "disabled" });
  if (intent) {
    const key = intent.userId + ":" + (intent.ticket || "discovery") + ":" + (intent.mode || "");
    if (!prioritySyncs.has(key)) {
      prioritySyncs.set(key, withCommerceBudget(db, Boolean(intent.ticket), () => runSync(db, intent))
        .finally(() => prioritySyncs.delete(key)));
    }
    return prioritySyncs.get(key);
  }
  if (manual) {
    currentManualSync ||= (async () => {
      await currentSync?.catch(() => {});
      return withCommerceBudget(db, false, () => runSync(db, null, "smartstore_begin_manual_sync", true));
    })().finally(() => { currentManualSync = null; });
    return currentManualSync;
  }
  const begin = scheduled ? "smartstore_begin_scheduled" : "smartstore_begin_sync";
  currentSync ||= withCommerceBudget(db, false, () => runSync(db, null, begin)).finally(() => { currentSync = null; });
  return currentSync;
}

async function runSync(db, intent, begin, manual = false) {
  const lease = randomUUID();
  let leaseResult;
  if (intent?.ticket && ["automatic", "manual"].includes(intent.mode)) {
    leaseResult = await db.rpc("smartstore_begin_customer_lookup", {
      p_lease: lease, p_user: intent.userId, p_ticket: intent.ticket, p_automatic: intent.mode === "automatic",
    });
  } else if (intent?.ticket) leaseResult = await db.rpc("smartstore_begin_priority_v2", { p_lease: lease, p_user: intent.userId, p_ticket: intent.ticket });
  else if (intent) leaseResult = await db.rpc("smartstore_begin_discovery_v2", { p_lease: lease, p_user: intent.userId });
  else leaseResult = await db.rpc(begin, { p_lease: lease });
  const { data, error } = leaseResult;
  if (error) throw Error("SMARTSTORE_SYNC_LOCK");
  if (!data) return { status: "cached" };
  const recoveryOnly = Boolean(intent && !intent.ticket && data.status === "recovery" && data.recoveryBefore);
  if (intent && data.status !== "leased" && !recoveryOnly) return { status: data.status };
  let cursor = null;
  const report = { from: null, to: null, segments: 0, remainingSeconds: null, count: 0,
    created: 0, refreshed: 0, grants: 0, units: 0, held: 0, sent: 0, dispatchFailed: 0 };
  const reported = new Set();
  try {
    const products = await activeProducts(db);
    if (!products.size) return { status: "no_products" };
    const now = Date.parse(data.startedAt);
    let saved = data.cursor ? Date.parse(data.cursor) : now - 86400000 + 120000;
    const latest = Math.min(now - 5000, data.windowEnd ? Date.parse(data.windowEnd) : Infinity);
    const deadline = Date.now() + 45000;
    for (let segment = 0; segment < (manual ? 3 : 1); segment++) {
      if (segment && Date.now() >= deadline) break;
      const from = intent ? Date.parse(data.from) : saved - 120000;
      const to = Math.min(latest, from + 86400000);
      if (manual) {
        report.from ??= new Date(from).toISOString();
        report.remainingSeconds = Math.max(0, Math.ceil((latest - saved) / 1000));
      }
      const changes = recoveryOnly ? new Map() : await changedOrders(from, to);
      const ids = [...changes.keys()];
      // Previously observed orders may have gained a recipient on a later OAuth
      // login without emitting another Naver order-change event.
      if (intent && recipientAutoEnabled()) {
        const candidates = db.from("smartstore_orders").select("product_order_id")
          .eq("candidate_user_id", intent.userId).eq("payable", true).eq("claim_seen", false)
          .is("granted_at", null).is("auto_review_reason", null);
        if (recoveryOnly) candidates.lt("paid_at", data.recoveryBefore);
        if (intent.ticket) candidates.gte("paid_at", new Date(from + 120000).toISOString())
          .lt("paid_at", new Date(to).toISOString());
        const existing = await candidates.order("paid_at", { ascending: false }).limit(10);
        if (existing.error) throw Error("SMARTSTORE_PENDING_READ");
        const seen = new Set(ids);
        for (const order of existing.data) {
          if (ids.length === 200) break;
          if (!seen.has(order.product_order_id)) ids.push(order.product_order_id);
        }
      }
      const checkedAt = new Date().toISOString();
      const rows = await orderDetails(ids);
      const before = manual ? await syncOrderStates(db, ids) : new Map();
      const results = await observe(db, rows, products, changes, checkedAt);
      const granted = await grantObservedOrders(db, results, intent?.userId, (order, outcome) => {
        report.grants++;
        report.units += order.snapshot.grantQuantity;
        if (outcome.dispatch === "dispatch_sent") report.sent++;
        if (["dispatch_failed", "dispatch_uncertain", "dispatch_error"].includes(outcome.dispatch)) report.dispatchFailed++;
      }, manual ? deadline : Infinity);
      if (!manual && !intent) cursor = new Date(to).toISOString();
      if (intent) return { status: granted ? "granted" : "checked" };
      if (!manual) return { status: "synced", count: results.length };
      const after = await syncOrderStates(db, results.map(order => order.id));
      for (const [id, state] of after) {
        if (reported.has(id)) continue;
        reported.add(id);
        if (state.checked_at !== before.get(id)?.checked_at) {
          if (before.has(id)) report.refreshed++;
          else report.created++;
        }
        if (!state.granted_at && (state.match_status === "ambiguous" || state.auto_review_reason)) report.held++;
      }
      cursor = new Date(to).toISOString();
      report.segments++;
      report.count = reported.size;
      report.to = cursor;
      report.remainingSeconds = Math.ceil((latest - to) / 1000);
      saved = to;
      if (to >= latest) break;
    }
    return { status: report.remainingSeconds ? "partial" : "synced", ...report };
  } catch (error) {
    if (error.message === "COMMERCE_MONTHLY_LIMIT") return { status: "capacity", ...(manual ? report : {}) };
    if (manual && error.message === "SMARTSTORE_SYNC_DEADLINE") return { status: "partial", ...report };
    if (manual) return { status: "sync_failed", ...report };
    throw error;
  } finally {
    const { error: releaseError } = await db.rpc("smartstore_finish_sync", { p_lease: lease, p_cursor: cursor });
    if (releaseError) throw Error("SMARTSTORE_SYNC_CHECKPOINT");
  }
}

async function syncOrderStates(db, ids) {
  if (!ids.length) return new Map();
  const { data, error } = await db.from("smartstore_orders")
    .select("product_order_id,checked_at,granted_at,match_status,auto_review_reason").in("product_order_id", ids);
  if (error) throw Error("SMARTSTORE_SYNC_REPORT");
  return new Map(data.map(row => [row.product_order_id, row]));
}

export async function refreshOrder(db, id, productSnapshot) {
  if (!/^\d{1,24}$/.test(id || "")) throw Error("SMARTSTORE_ORDER_ID");
  const products = productSnapshot
    ? new Map([[productSnapshot.channelId, {
        channel_id:productSnapshot.channelId, origin_id:productSnapshot.originId, seller_code:productSnapshot.sellerCode,
        name:productSnapshot.name, event_kind:productSnapshot.eventKind, credits_per_unit:productSnapshot.grantQuantity/productSnapshot.quantity,
      }]])
    : await activeProducts(db);
  const checkedAt = new Date().toISOString();
  const rows = await withCommerceBudget(db, false, () => orderDetails([id]));
  const [order] = await observe(db, rows, products, null, checkedAt);
  if (!order) throw Error("SMARTSTORE_PRODUCT_NOT_REGISTERED");
  return order;
}

export async function grantApprovedOrder(db, order) {
  return grantOrder(db, order, "smartstore_grant_order");
}

export async function grantRecipientOrder(db, order) {
  if (!recipientAutoEnabled()) return { status: "disabled" };
  const result = await grantOrder(db, order, "smartstore_grant_recipient_order");
  if (result?.status === "granted" && order.snapshot?.deliveryMethod === "NOTHING") {
    try { return { ...result, dispatch: (await fulfillNoDelivery(db, order.id)).status }; }
    catch {
      console.error("[smartstore] dispatch state could not be saved", order.id);
      return { ...result, dispatch: "dispatch_error" };
    }
  }
  return result;
}

async function grantOrder(db, order, rpc) {
  if (process.env.SMARTSTORE_GRANTS_ENABLED !== "true" || !testUser(order.candidateUserId)) return { status: "disabled" };
  const { data, error } = await db.rpc(rpc, {
    p_order: order.id, p_user: order.candidateUserId, p_checked_at: order.checkedAt,
  });
  if (!error) return data;
  if (["OWNERSHIP_REVIEW_REQUIRED", "ORDER_NOT_PAYABLE", "RECIPIENT_NOT_VERIFIED", "ORDER_ALREADY_ASSIGNED"].includes(error.message)) {
    return { status: "held" };
  }
  throw Error("SMARTSTORE_GRANT_FAILED");
}
