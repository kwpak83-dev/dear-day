import { randomUUID } from "node:crypto";
import { authenticateInquiry, inquiryJson as json } from "../../../../lib/inquiry-auth.js";
import { inquiryUuid } from "../../../../lib/inquiry-attachments.js";
import { publicReviews, readReviewSettings, recheckReviewPurchase, removeReviewEvidence, reviewAudience, reviewEvidenceUrl,
  reviewFields, reviewRestricted, reviewPurchaseState, reviewEnded, reviewOpen, reviewOrderId, reviewPhoto, reviewPublicClient, uploadReviewEvidence } from "../../../../lib/smartstore/reviews.js";

const terminalStatuses = "(CANCELED,RETURNED,CANCELED_BY_NOPAYMENT)";
const purchaseFields = "product_order_id,order_id,channel_id,snapshot,paid_at,order_status,confirmed_at,refund_review_reason,checked_at,claim_seen,claim_type,claim_status,refunded_at," +
  "grant:credit_grants(source,user_id,refund_lock_id,credit_ledger(action,user_id))";
const remainingMs = until => until ? Math.max(0, Date.parse(until) - Date.now()) : 0;
const messages = {
  closed:"이벤트 신청 기간이 아니에요.", duplicate:"이 구매 건의 신청 내역이 이미 있어요.",
  limit:"신청 가능한 구매 건수를 모두 사용했어요.", ineligible:"구매확정·초대장 발행·환불 상태를 다시 확인해 주세요.",
};

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const banner = params.has("banner");
  let auth;
  if (request.headers.has("authorization") || !banner) auth = await authenticateInquiry(request);
  if (auth?.error && !banner) return json({error:auth.error},auth.status);
  try {
    if (banner) {
      let history = false;
      if (params.has("history") && auth?.user) {
        const prior = await auth.db.from("smartstore_review_applications").select("id").eq("user_id",auth.user.id).limit(1);
        if (prior.error) throw Error("REVIEW_HISTORY");
        history = prior.data.length>0;
      }
      if (!reviewAudience(auth?.user?.id)) return json({open:false,history});
      const db = auth?.db ?? (publicReviews() ? reviewPublicClient() : null);
      if (!db) return json({open:false});
      const settings = await readReviewSettings(db);
      return json(reviewOpen(settings) ? {open:true,settings,history} : {open:false,history});
    }
    const {db,user} = auth;
    const evidence = params.get("evidence");
    if (evidence !== null) {
      if (!inquiryUuid.test(evidence)) return json({error:"증빙 정보가 올바르지 않아요."},400);
      const url = await reviewEvidenceUrl(db,evidence,user.id);
      return url ? json({url}) : json({error:"증빙 이미지를 찾지 못했어요."},404);
    }

    const applications = await db.from("smartstore_review_applications")
      .select(reviewFields+",order:smartstore_orders(snapshot,paid_at),evidence:smartstore_review_evidence(id,deleted_at),reward:credit_grants(expires_at)")
      .eq("user_id",user.id).order("submitted_at",{ascending:false});
    if (applications.error) throw Error("REVIEW_LIST");
    const settings = reviewAudience(user.id) ? await readReviewSettings(db) : null;
    const open = reviewOpen(settings);
    if (!open) return json({open:false,ended:reviewEnded(settings),applications:applications.data,orders:[],options:[]});
    const [orders,options] = await Promise.all([
      db.from("smartstore_orders").select(purchaseFields+",review_refresh_until").eq("user_id",user.id).not("grant_id","is",null)
        .is("refunded_at",null).not("order_status","in",terminalStatuses)
        .order("paid_at",{ascending:false}).limit(100),
      db.rpc("smartstore_review_options",{p_user:user.id}),
    ]);
    if (orders.error || options.error) throw Error("REVIEW_OPTIONS");
    const prior = new Map(applications.data.map(a => [a.product_order_id, a]));
    const atLimit = settings.member_limit != null && prior.size >= settings.member_limit;
    const excluded = new Set(orders.data.filter(reviewRestricted).map(o => o.product_order_id));
    const available = options.data.filter(o => !excluded.has(o.product_order_id));
    const eligible = new Set(available.map(o => o.product_order_id));
    // Eligible older purchases can fall outside the latest 100 orders.
    const known = new Set(orders.data.map(o => o.product_order_id));
    const older = available.filter(o => !known.has(o.product_order_id));
    if (older.length) {
      const extra = await db.from("smartstore_orders").select("product_order_id,review_refresh_until")
        .eq("user_id",user.id).in("product_order_id",older.map(o=>o.product_order_id));
      if (extra.error) throw Error("REVIEW_REFRESH_READ");
      const deadlines = new Map(extra.data.map(o=>[o.product_order_id,o.review_refresh_until]));
      for (const o of older) if (deadlines.get(o.product_order_id)) o.retryAfterMs=remainingMs(deadlines.get(o.product_order_id));
    }
    const list = orders.data.filter(o => !excluded.has(o.product_order_id)).map(o => ({
      product_order_id:o.product_order_id, paid_at:o.paid_at, snapshot:o.snapshot,
      retryAfterMs:remainingMs(o.review_refresh_until),
      state:reviewPurchaseState(o, user.id, eligible.has(o.product_order_id), prior.get(o.product_order_id), atLimit),
    }));
    return json({open,settings,applications:applications.data,orders:list,options:available});
  } catch { return json({error:"리뷰 이벤트 정보를 불러오지 못했어요."},503); }
}

export async function POST(request) {
  const auth = await authenticateInquiry(request);
  if (auth.error) return json({error:auth.error},auth.status);
  const {db,user} = auth;
  if (!reviewAudience(user.id)) return json({error:"신청 대상이 아니에요."},403);
  const params = new URL(request.url).searchParams;
  const id = params.get("order") || "";
  if (!reviewOrderId.test(id)) return json({error:"구매 내역을 선택해 주세요."},400);

  try {
    if (!reviewOpen(await readReviewSettings(db))) return json({error:messages.closed},409);
    const {data:order,error} = await db.from("smartstore_orders").select(purchaseFields)
      .eq("product_order_id",id).eq("user_id",user.id).not("grant_id","is",null)
        .is("refunded_at",null).not("order_status","in",terminalStatuses).maybeSingle();
    if (error) throw Error("REVIEW_PURCHASE_READ");
    if (!order || reviewRestricted(order)) return json({error:messages.ineligible},409);
    if (params.has("refresh")) {
      const prior = await db.from("smartstore_review_applications").select("status")
        .eq("user_id",user.id).eq("product_order_id",id).maybeSingle();
      if (prior.error) throw Error("REVIEW_APPLICATION_READ");
      const settings = await readReviewSettings(db);
      const options = await db.rpc("smartstore_review_options",{p_user:user.id});
      if (options.error) throw Error("REVIEW_OPTIONS");
      let atLimit = false;
      if (!prior.data && settings.member_limit != null) {
        const count = await db.from("smartstore_review_applications").select("id",{count:"exact",head:true}).eq("user_id",user.id);
        if (count.error) throw Error("REVIEW_APPLICATION_COUNT");
        atLimit = count.count >= settings.member_limit;
      }
      const state = reviewPurchaseState(order,user.id,options.data.some(o=>o.product_order_id===id),prior.data,atLimit);
      if (["submitted","publish","limit"].includes(state)) return json({error:messages.ineligible},409);
      const {data:slot,error:reserveError}=await db.rpc("smartstore_reserve_review_refresh",{p_user:user.id,p_order:id});
      if (reserveError) throw Error("REVIEW_REFRESH_RESERVE");
      if (!slot) return json({error:messages.ineligible},409);
      const respond=(body,status=200)=>json({...body,retryAfterMs:remainingMs(slot.until)},status);
      if (slot.allowed !== true) return respond({error:"잠시 후 다시 확인해 주세요."},429);
      try {
        const checkedAt = await recheckReviewPurchase(db,order);
        if (!checkedAt) return respond({eligible:false});
        const refreshed = await db.rpc("smartstore_review_options",{p_user:user.id});
        if (refreshed.error) throw Error("REVIEW_OPTIONS");
        return respond({eligible:refreshed.data.some(option=>option.product_order_id===id)});
      } catch {
        return respond({error:"구매 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요."},503);
      }
    }
    let bytes;
    try { bytes = await reviewPhoto(request); }
    catch (photoError) { return json({error:photoError.message},400); }
    const options = await db.rpc("smartstore_review_options",{p_user:user.id});
    if (options.error) throw Error("REVIEW_OPTIONS");
    if (!options.data.some(option=>option.product_order_id===id) || !await recheckReviewPurchase(db,order)) {
      return json({error:messages.ineligible},409);
    }

    const evidence = randomUUID();
    const cleanup = async () => {
      try { await removeReviewEvidence(db,user.id,evidence); }
      catch { console.error("[review] unconfirmed evidence cleanup",evidence); }
    };
    try { await uploadReviewEvidence(db,user.id,evidence,bytes); }
    catch (uploadError) { await cleanup(); throw uploadError; }
    const result = await db.rpc("smartstore_review_submit",{p_user:user.id,p_order:id,p_evidence:evidence});
    if (result.error) {
      // A dropped response can follow a committed insert. Never delete recorded evidence.
      const saved = await db.from("smartstore_review_evidence").select("id").eq("id",evidence).maybeSingle();
      if (saved.data) return json({status:"submitted"},201);
      if (!saved.error && /^(22|23|42)[0-9A-Z]{3}$/.test(result.error.code || "")) await cleanup();
      throw Error("REVIEW_SUBMIT_UNCONFIRMED");
    }
    if (result.data.status !== "submitted") {
      await cleanup();
      return json({error:messages[result.data.status] || messages.ineligible},409);
    }
    return json({status:"submitted"},201);
  } catch { return json({error:"요청을 확인하지 못했어요. 신청 내역을 확인한 뒤 다시 시도해 주세요."},503); }
}
