import { orderDetails, withCommerceBudget } from "./commerce.js";

const paidStatuses = new Set(["PAYED", "DELIVERING", "DELIVERED", "PURCHASE_DECIDED"]);

export function refundEvidence(row, order, checkedAt) {
  const p = row?.productOrder;
  if (String(p?.productOrderId) !== order.product_order_id || String(row?.order?.orderId) !== order.order_id ||
      String(p.productId) !== order.channel_id || String(p.originalProductId) !== order.snapshot.originId ||
      p.sellerProductCode !== order.snapshot.sellerCode) throw Error("REFUND_ORDER_MISMATCH");

  const evidence = { initialQuantity: p.initialQuantity, initialAmount: p.initialPaymentAmount };
  const cancel = row.currentClaim?.cancel ?? row.cancel;
  const returned = row.currentClaim?.return ?? row.return;
  const exchange = row.currentClaim?.exchange ?? row.exchange;
  const status = cancel?.claimStatus ?? p.claimStatus;
  const otherClaim = returned || exchange || row.claim || (p.claimType && p.claimType !== "CANCEL");
  const completed = (claim, completionDate, state) => {
    const completedAt = Date.parse(completionDate);
    if (typeof claim?.claimId !== "string" || !/^\d{1,24}$/.test(claim.claimId) ||
        !(completedAt >= Date.parse(order.paid_at) && completedAt <= Date.parse(checkedAt)) ||
        p.remainQuantity !== 0 || p.remainPaymentAmount !== 0) return null;
    return { ...evidence, state, claimId: claim.claimId, completedAt: new Date(completedAt).toISOString() };
  };
  const whole = p.remainQuantity === p.initialQuantity && p.remainPaymentAmount === p.initialPaymentAmount &&
    p.quantity === p.initialQuantity && p.totalPaymentAmount === p.initialPaymentAmount;
  if (!otherClaim && p.productOrderStatus === "CANCELED" && status === "CANCEL_DONE" &&
      (!p.claimStatus || p.claimStatus === status)) {
    const result = completed(cancel, cancel?.cancelCompletedDate, "full_cancel");
    if (result) return result;
  }
  if (!cancel && !exchange && !row.claim && p.productOrderStatus === "RETURNED" &&
      p.expectedDeliveryMethod === "NOTHING" && p.claimType === "RETURN" &&
      p.claimStatus === "RETURN_DONE" && returned?.claimStatus === "RETURN_DONE" &&
      returned.refundStandbyStatus === "환불처리완료" && returned.requestQuantity === p.initialQuantity) {
    const result = completed(returned, returned.returnCompletedDate, "full_return");
    if (result) return result;
  }
  const withdrawnReturn = claim => claim?.claimStatus === "RETURN_REJECT" &&
    !claim.refundStandbyStatus && !claim.refundExpectedDate && !claim.refundDate &&
    !claim.returnCompletedDate && (claim.refundAmount == null || claim.refundAmount === 0);
  if (whole && p.initialQuantity > 0 && p.initialPaymentAmount > 0 && paidStatuses.has(p.productOrderStatus) &&
      p.claimType === "RETURN" && p.claimStatus === "RETURN_REJECT" && withdrawnReturn(returned) &&
      (!row.return || withdrawnReturn(row.return)) && !cancel && !exchange && !row.claim &&
      (row.quantityClaims == null || (Array.isArray(row.quantityClaims) && row.quantityClaims.length === 0)) &&
      (row.completedClaims == null || (Array.isArray(row.completedClaims) &&
        row.completedClaims.every(claim => claim?.claimType === "RETURN" && withdrawnReturn(claim))))) {
    return { ...evidence, state: "unchanged" };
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
      .select("product_order_id,order_id,channel_id,paid_at,snapshot,refunded_at,auto_review_reason,grant:credit_grants(refund_lock_id)")
      .eq("product_order_id", id).maybeSingle();
    if (error) throw Error("REFUND_ORDER_READ");
    const withdrawn = order?.auto_review_reason === "account_withdrawn";
    if (!order?.grant && !withdrawn) return { status: "refund_no_grant" };
    if (withdrawn && action !== "settle") return { status: "refund_review" };
    if (order.refunded_at) return { status: "already_refunded" };

    const checkedAt = new Date().toISOString();
    const [row] = await withCommerceBudget(db, false, () => orderDetails([id]));
    if (withdrawn) {
      const { data, error: archiveError } = await db.rpc("record_withdrawn_order_refund", {
        p_order: id, p_checked_at: checkedAt, p_evidence: refundEvidence(row, order, checkedAt),
      });
      if (archiveError) throw Error("REFUND_ARCHIVE");
      return data;
    }
    Object.assign(args, { p_lock: order.grant.refund_lock_id, p_checked_at: checkedAt,
      p_evidence: refundEvidence(row, order, checkedAt) });
  }
  const { data, error } = await db.rpc("smartstore_manage_refund", args);
  if (error) throw Error("REFUND_PROCESS");
  return data;
}
