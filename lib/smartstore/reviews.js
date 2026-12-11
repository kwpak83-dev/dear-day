import { createClient } from "@supabase/supabase-js";
import { INQUIRY_MAX_BYTES } from "../inquiry-policy.js";
import { inquiryUuid, validateInquiryPhotos } from "../inquiry-attachments.js";
import { orderDetails, withCommerceBudget } from "./commerce.js";
import { refreshOrder } from "./orders.js";
import { listedTester } from "./audience.js";
import { refundEvidence } from "./refunds.js";

export const reviewOrderId = /^\d{1,24}$/;
export const reviewFields = "id,product_order_id,user_id,evidence_key,status,submitted_at,reward_quantity,validity_days,reviewed_at,rejection_reason,revoked_at,reward_review_required";
export const reviewSettingsFields = "enabled,starts_on,ends_on,reward_quantity,member_limit,validity_days,home_banner,banner_text";
const bucket = "review-evidence";
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export const publicReviews = () => process.env.SMARTSTORE_REVIEW_PUBLIC_ENABLED === "true";
export const reviewAudience = userId => publicReviews() || listedTester(userId);

function reviewDate(now) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year:"numeric", month:"2-digit", day:"2-digit" })
    .formatToParts(now);
  return ["year","month","day"].map(part => date.find(item => item.type === part).value).join("-");
}

export function reviewEnded(settings, now = new Date()) {
  return Boolean(settings?.ends_on && settings.ends_on < reviewDate(now));
}

export function reviewOpen(settings, now = new Date()) {
  const value = reviewDate(now);
  return settings?.enabled === true && settings.starts_on <= value && value <= settings.ends_on;
}

export async function readReviewSettings(db) {
  const { data, error } = await db.from("smartstore_review_settings").select(reviewSettingsFields).eq("singleton",true).single();
  if (error) throw Error("REVIEW_SETTINGS_READ");
  return data;
}

export function reviewPublicClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}) : null;
}

const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 10000;
function validDate(value) {
  if (typeof value !== "string" || !datePattern.test(value) || value.slice(0,4) === "0000") return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}

export function reviewSettingsInput(input) {
  if (!input || typeof input.enabled !== "boolean" || typeof input.home_banner !== "boolean" ||
      typeof input.banner_text !== "string" || !input.banner_text.trim() || input.banner_text.trim().length > 120 ||
      !positive(input.reward_quantity) ||
      ![input.member_limit,input.validity_days].every(value => value === null || positive(value)) ||
      ![input.starts_on,input.ends_on].every(value => value === null || validDate(value)) ||
      (input.starts_on && input.ends_on && input.ends_on < input.starts_on) ||
      (input.enabled && [input.starts_on,input.ends_on,input.member_limit,input.validity_days].some(value => value === null))) return null;
  return { enabled:input.enabled, home_banner:input.home_banner, banner_text:input.banner_text.trim(),
    starts_on:input.starts_on, ends_on:input.ends_on, reward_quantity:input.reward_quantity,
    member_limit:input.member_limit, validity_days:input.validity_days };
}

function evidencePath(owner, id) {
  if (!inquiryUuid.test(owner) || !inquiryUuid.test(id)) throw Error("REVIEW_EVIDENCE_SCOPE");
  return owner + "/" + id + ".webp";
}

export async function reviewPhoto(request) {
  if (request.headers.get("content-type") !== "image/webp" || !request.body) throw Error("최적화된 증빙 이미지가 필요해요.");
  const chunks = [];
  let size = 0;
  const reader = request.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > INQUIRY_MAX_BYTES) {
        await reader.cancel();
        throw Error("증빙 이미지는 512KB 이하여야 해요.");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const [photo] = await validateInquiryPhotos([new Blob(chunks,{type:"image/webp"})]);
  return photo.bytes;
}

export async function uploadReviewEvidence(db, owner, id, bytes) {
  const { error } = await db.storage.from(bucket).upload(evidencePath(owner,id),bytes,{
    contentType:"image/webp",upsert:false,cacheControl:"0",
  });
  if (error) throw Error("REVIEW_EVIDENCE_UPLOAD");
}

export async function removeReviewEvidence(db, owner, id) {
  const { error } = await db.storage.from(bucket).remove([evidencePath(owner,id)]);
  if (error) throw Error("REVIEW_EVIDENCE_DELETE");
}

export async function reviewEvidenceUrl(db, id, owner = null) {
  const { data, error } = await db.from("smartstore_review_evidence")
    .select("id,application:smartstore_review_applications!inner(user_id)").eq("id",id).is("deleted_at",null).maybeSingle();
  if (error) throw Error("REVIEW_EVIDENCE_READ");
  if (!data || (owner && owner !== data.application.user_id)) return null;
  const signed = await db.storage.from(bucket).createSignedUrl(evidencePath(data.application.user_id,id),120);
  if (signed.error) throw Error("REVIEW_EVIDENCE_SIGN");
  return signed.data.signedUrl;
}

// Visibility is broader than eligibility. Only smartstore_review_options can authorize an application.
export function reviewRestricted(order) {
  const withdrawn = (order.claim_type === "RETURN" && order.claim_status === "RETURN_REJECT") ||
    (order.claim_type === "CANCEL" && order.claim_status === "CANCEL_REJECT");
  return Boolean(order.refunded_at || order.grant?.refund_lock_id ||
    order.grant?.credit_ledger?.some(entry => entry.action === "revoke") ||
    ["RETURNED", "CANCELED", "CANCELED_BY_NOPAYMENT"].includes(order.order_status) ||
    (!withdrawn && (order.claim_seen || order.claim_status || order.claim_type)));
}

export function reviewPurchaseState(order, userId, eligible, prior, atLimit) {
  if (prior && prior.status !== "rejected") return "submitted";
  if (eligible) return "eligible";
  if (!prior && atLimit) return "limit";
  const grant = order.grant;
  if (!order.checked_at || !order.paid_at || !Array.isArray(grant?.credit_ledger) ||
      grant.user_id !== userId || grant.source !== "smartstore" ||
      !["PAYED","DELIVERING","DELIVERED","PURCHASE_DECIDED"].includes(order.order_status)) return "unknown";
  if (!grant.credit_ledger.some(entry => entry.action === "spend" && entry.user_id === userId)) return "publish";
  if (order.order_status !== "PURCHASE_DECIDED" && !order.confirmed_at) return "confirm";
  return "unknown";
}

export async function recheckReviewPurchase(db, order) {
  const fresh = await refreshOrder(db,order.product_order_id,order.snapshot);
  return fresh.orderId === order.order_id && fresh.channel === order.channel_id &&
    fresh.snapshot.quantity === order.snapshot.quantity && fresh.snapshot.paidAmount === order.snapshot.paidAmount &&
    fresh.status === "PURCHASE_DECIDED" && Boolean(fresh.confirmedAt) &&
    ((fresh.payable && !fresh.claimSeen) || fresh.returnWithdrawalVerified)
    ? fresh.checkedAt : null;
}

export async function recheckReviewRefund(db, order) {
  const checkedAt = new Date().toISOString();
  const [row] = await withCommerceBudget(db,false,()=>orderDetails([order.product_order_id]));
  const result = refundEvidence(row,order,checkedAt);
  return ["full_cancel","full_return"].includes(result.state) && result.initialQuantity === order.snapshot.quantity &&
    result.initialAmount === order.snapshot.paidAmount ? checkedAt : null;
}
