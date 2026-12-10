import { randomUUID } from "node:crypto";
import { confirmProductOrder, dispatchNoDelivery, orderDetails, withCommerceBudget } from "./commerce.js";

const shipped = new Set(["DELIVERING","DELIVERED","PURCHASE_DECIDED"]);
const partialOrClaim = row => Boolean(row.productOrder.claimType || row.productOrder.claimStatus || row.currentClaim?.cancel ||
  row.currentClaim?.return || row.currentClaim?.exchange || row.cancel || row.return || row.exchange ||
  row.claim || row.quantityClaims?.length || row.completedClaims?.length);

export const dispatchEnabled = () => process.env.SMARTSTORE_DISPATCH_ENABLED === "true";

export function dispatchStep(row, id, order) {
  const p = row?.productOrder;
  const { snapshot } = order;
  if (!p || String(p.productOrderId) !== id || String(row.order?.orderId) !== order.orderId ||
      String(p.productId) !== order.channelId || String(p.originalProductId) !== snapshot.originId ||
      p.sellerProductCode !== snapshot.sellerCode) return "MISMATCH";
  if (shipped.has(p.productOrderStatus) || Number.isFinite(Date.parse(row.delivery?.sendDate))) return "SENT";
  if (p.productOrderStatus !== "PAYED" || partialOrClaim(row) || p.expectedDeliveryMethod !== "NOTHING" ||
      (row.delivery?.deliveryMethod && row.delivery.deliveryMethod !== "NOTHING") ||
      p.quantity !== snapshot.quantity || p.initialQuantity !== snapshot.quantity || p.remainQuantity !== snapshot.quantity ||
      p.totalPaymentAmount !== snapshot.paidAmount || p.initialPaymentAmount !== snapshot.paidAmount ||
      p.remainPaymentAmount !== snapshot.paidAmount || !Number.isFinite(Date.parse(row.order?.paymentDate))) return "NOT_ELIGIBLE";
  if (p.placeOrderStatus === "NOT_YET") return "CONFIRM";
  if (p.placeOrderStatus === "OK") return "DISPATCH";
  return "PLACE_STATUS";
}

export async function fulfillNoDelivery(db, id, {
  read = orderDetails, confirm = confirmProductOrder, dispatch = dispatchNoDelivery,
} = {}) {
  if (!dispatchEnabled()) return { status: "dispatch_disabled" };
  const lease = randomUUID();
  const scope = { p_order: id, p_lease: lease };
  const begin = await db.rpc("smartstore_begin_dispatch", scope);
  if (begin.error) throw Error("DISPATCH_LOCK");
  if (begin.data?.status !== "dispatch_leased") return { status: begin.data?.status ?? "dispatch_ineligible" };

  const ready = async () => {
    const result = await db.rpc("smartstore_dispatch_ready", scope);
    if (result.error) throw Error("DISPATCH_READY");
    return result.data === true;
  };
  const latest = async () => dispatchStep((await read([id]))[0], id, begin.data);
  let stage = "READ";
  let result;
  try {
    result = await withCommerceBudget(db, undefined, async () => {
      let step = await latest();
      if (step === "CONFIRM") {
        if (!await ready()) return { state: "blocked", error: "ORDER_CHANGED" };
        stage = "CONFIRM";
        await confirm(id);
        stage = "READ";
        step = await latest();
        if (step === "CONFIRM") return { state: "uncertain", error: "CONFIRM_NOT_VISIBLE" };
      }
      if (step === "SENT") return { state: "sent" };
      if (step !== "DISPATCH") return { state: "blocked", error: step };
      if (!await ready()) return { state: "blocked", error: "ORDER_CHANGED" };
      stage = "DISPATCH";
      await dispatch(id);
      return { state: "sent" };
    });
  } catch (error) {
    const code = /^[A-Z0-9_]{1,75}$/.test(error.message || "") ? error.message : "UNKNOWN";
    const uncertain = stage !== "READ" && /^(COMMERCE_(TRANSPORT|RESPONSE|WRITE_RESPONSE|HTTP_5\d\d))$/.test(code);
    result = { state: uncertain ? "uncertain" : "failed", error: stage + "_" + code };
  }
  const finish = await db.rpc("smartstore_finish_dispatch", {
    ...scope, p_status: result.state, p_error: result.error ?? null,
  });
  if (finish.error || !finish.data) throw Error("DISPATCH_CHECKPOINT");
  return { status: "dispatch_" + result.state };
}
