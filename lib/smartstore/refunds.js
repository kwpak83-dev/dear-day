import { orderDetails, withCommerceBudget } from "./commerce.js";

const paidStatuses = new Set(["PAYED", "DELIVERING", "DELIVERED", "PURCHASE_DECIDED"]);

export function refundEvidence(row, order, checkedAt) {
  const p = row?.productOrder;
  if (String(p?.productOrderId) !== order.product_order_id || String(row?.order?.orderId) !== order.order_id ||
      String(p.productId) !== order.channel_id || String(p.originalProductId) !== order.snapshot.originId ||
      p.sellerProductCode !== order.snapshot.sellerCode) throw Error("REFUND_ORDER_MISMATCH");

  const evidence = { initialQuantity: p.initialQuantity, initialAmount: p.initialPaymentAmount };
  const cancel = row.currentClaim?.cancel ?? row.cancel;
  const status = cancel?.claimStatus ?? p.claimStatus;
  const completedAt = Date.parse(cancel?.cancelCompletedDate);
  const otherClaim = row.currentClaim?.return || row.currentClaim?.exchange || row.return || row.exchange ||
    row.claim || (p.claimType && p.claimType !== "CANCEL");
  const whole = p.remainQuantity === p.initialQuantity && p.remainPaymentAmount === p.initialPaymentAmount &&
    p.quantity === p.initialQuantity && p.totalPaymentAmount === p.initialPaymentAmount;
  if (!otherClaim && p.productOrderStatus === "CANCELED" && status === "CANCEL_DONE" &&
      (!p.claimStatus || p.claimStatus === status) &&
      typeof cancel?.claimId === "string" && /^\d{1,24}$/.test(cancel.claimId) &&
      completedAt >= Date.parse(order.paid_at) && completedAt <= Date.parse(checkedAt) &&
      p.remainQuantity === 0 && p.remainPaymentAmount === 0) {
    return { ...evidence, state: "full_cancel", claimId: cancel.claimId, completedAt: new Date(completedAt).toISOString() };
  }
  if (!otherClaim && !row.quantityClaims?.length && whole && paidStatuses.has(p.productOrderStatus) &&
      ((!cancel && !p.claimStatus && !p.claimType) ||
       (status === "CANCEL_REJECT" && (!p.claimStatus || p.claimStatus === status)))) {
    return { ...evidence, state: "unchanged" };
  }
  if (!otherClaim && whole && paidStatuses.has(p.productOrderStatus) && ["CANCEL_REQUEST", "CANCELING"].includes(status)) {
    return { ...evidence, state: "pending" };
  }
  return { ...evidence, state: "review" };
}

export async function manageRefund(db, { id, actor, action }) {
  const args = { p_order: id, p_actor: actor, p_action: action };
  if (action !== "lock") {
    const { data: order, error } = await db.from("smartstore_orders")
      .select("product_order_id,order_id,channel_id,paid_at,snapshot,refunded_at,grant:credit_grants(refund_lock_id)")
      .eq("product_order_id", id).maybeSingle();
    if (error) throw Error("REFUND_ORDER_READ");
    if (!order?.grant) return { status: "refund_no_grant" };
    if (order.refunded_at) return { status: "already_refunded" };

    const checkedAt = new Date().toISOString();
    const [row] = await withCommerceBudget(db, false, () => orderDetails([id]));
    Object.assign(args, { p_lock: order.grant.refund_lock_id, p_checked_at: checkedAt,
      p_evidence: refundEvidence(row, order, checkedAt) });
  }
  const { data, error } = await db.rpc("smartstore_manage_refund", args);
  if (error) throw Error("REFUND_PROCESS");
  return data;
}
