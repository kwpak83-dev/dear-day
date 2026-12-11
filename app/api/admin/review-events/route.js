import { authenticateInquiry, inquiryJson as json } from "../../../../lib/inquiry-auth.js";
import { inquiryUuid } from "../../../../lib/inquiry-attachments.js";
import { readReviewSettings, recheckReviewPurchase, recheckReviewRefund, removeReviewEvidence,
  reviewEvidenceUrl, reviewFields, reviewSettingsInput } from "../../../../lib/smartstore/reviews.js";

const statuses = ["pending","granted","rejected"];
const orderFields = "product_order_id,order_id,channel_id,snapshot,paid_at,order_status,confirmed_at,claim_seen,claim_status,refunded_at";
const maxBatch = 10;

export async function GET(request) {
  const auth = await authenticateInquiry(request,{admin:true});
  if (auth.error) return json({error:auth.error},auth.status);
  const {db} = auth;
  try {
    const params = new URL(request.url).searchParams;
    const evidence = params.get("evidence");
    if (evidence !== null) {
      if (!inquiryUuid.test(evidence)) return json({error:"증빙 정보가 올바르지 않아요."},400);
      const url = await reviewEvidenceUrl(db,evidence);
      return url ? json({url}) : json({error:"증빙 이미지를 찾지 못했어요."},404);
    }

    const filter = params.get("status") || "pending";
    const page = Number(params.get("page") ?? 0);
    if (!statuses.includes(filter) || !Number.isSafeInteger(page) || page<0) return json({error:"목록 조건을 확인해 주세요."},400);
    const [settings,list,...counts] = await Promise.all([
      readReviewSettings(db),
      db.from("smartstore_review_applications")
        .select(reviewFields+",reviewed_by,order:smartstore_orders("+orderFields+"),evidence:smartstore_review_evidence(id,created_at,deleted_at,storage_deleted_at),reward:credit_grants(expires_at,remaining)")
        .eq("status",filter).order("submitted_at",{ascending:false}).order("id").range(page*10,page*10+9),
      ...statuses.map(status=>db.from("smartstore_review_applications").select("id",{count:"exact",head:true}).eq("status",status)),
    ]);
    if (list.error || counts.some(result=>result.error)) throw Error("REVIEW_LIST");
    return json({settings,applications:list.data,counts:Object.fromEntries(statuses.map((status,i)=>[status,counts[i].count]))});
  } catch { return json({error:"리뷰 신청 목록을 불러오지 못했어요."},503); }
}

async function decide({db, user, isSuperAdmin}, target, action, reason) {
  const actor = user.id;
  const {data:application,error} = await db.from("smartstore_review_applications")
    .select("id,user_id,status,evidence_key,revoked_at,order:smartstore_orders("+orderFields+")")
    .eq("id",target.id).maybeSingle();
  if (error) throw Error("REVIEW_APPLICATION_READ");
  if (!application) return "missing";
  if (application.evidence_key!==target.revision) return "stale";
  const allowSelf = application.user_id === actor && isSuperAdmin === true &&
    (action === "grant" || action === "reject");
  if (application.user_id === actor && !allowSelf) return "self_review";
  if (action==="revoke" && application.revoked_at) return "already_revoked";
  if (application.status!==(action==="revoke"?"granted":"pending")) return "already_processed";

  let checkedAt = null;
  if (action!=="reject") {
    checkedAt = await (action==="grant"?recheckReviewPurchase:recheckReviewRefund)(db,application.order);
    if (!checkedAt) return action==="grant"?"ineligible":"refund_unverified";
  }
  const result = await db.rpc("smartstore_review_decide",{
    p_allow_self:allowSelf,
    p_id:application.id,p_revision:target.revision,p_actor:actor,p_action:action,p_reason:reason,p_checked_at:checkedAt,
  });
  if (result.error) throw Error("REVIEW_DECISION_WRITE");
  return result.data;
}

export async function POST(request) {
  const auth = await authenticateInquiry(request,{admin:true});
  if (auth.error) return json({error:auth.error},auth.status);
  const {db,user} = auth;
  const input = await request.json().catch(()=>null);
  try {
    if (input?.action==="settings") {
      const settings = reviewSettingsInput(input.settings);
      if (!settings) return json({error:"기간·지급량·참여 한도·유효기간을 확인해 주세요."},400);
      const {error} = await db.from("smartstore_review_settings").update(settings).eq("singleton",true);
      if (error) throw Error("REVIEW_SETTINGS_WRITE");
      return json({status:"saved"});
    }
    if (input?.action==="delete_evidence") {
      if (!inquiryUuid.test(input.id || "")) return json({error:"증빙 정보가 올바르지 않아요."},400);
      const {data:owner,error} = await db.rpc("smartstore_review_remove_evidence",{p_id:input.id,p_actor:user.id});
      if (error) throw Error("REVIEW_EVIDENCE_MARK");
      if (!owner) return json({error:"증빙을 찾지 못했어요."},404);
      await removeReviewEvidence(db,owner,input.id);
      const stored = await db.from("smartstore_review_evidence").update({storage_deleted_at:new Date().toISOString()}).eq("id",input.id);
      if (stored.error) throw Error("REVIEW_EVIDENCE_DELETE_CONFIRM");
      return json({status:"evidence_deleted"});
    }
    const action = input?.action;
    if (!["grant","reject","revoke"].includes(action)) return json({error:"요청을 확인해 주세요."},400);
    const targets = input.targets;
    if (!Array.isArray(targets) || !targets.length || targets.length>(action==="grant"?maxBatch:1) ||
        targets.some(item=>!inquiryUuid.test(item?.id || "") || !inquiryUuid.test(item?.revision || "")) ||
        new Set(targets.map(target=>target.id)).size!==targets.length) {
      return json({error:"처리할 신청을 확인해 주세요."},400);
    }
    if (action==="grant" && input.reviewVerified!==true) return json({error:"판매자센터에서 실제 리뷰와 주문 일치를 확인해 주세요."},400);
    const reason = typeof input.reason==="string" ? input.reason.trim() : null;
    if (action==="reject" && (!reason || reason.length>500)) return json({error:"반려 사유는 1~500자로 입력해 주세요."},400);

    // Keep each decision independent and bound concurrent provider calls.
    const results = [];
    for (let offset=0;offset<targets.length;offset+=3) {
      const batch = await Promise.all(targets.slice(offset,offset+3).map(async target=>{
        try {
          return {id:target.id,status:await decide(auth,target,action,reason)};
        } catch (error) {
          return {id:target.id,status:error.message==="COMMERCE_MONTHLY_LIMIT"?"capacity":"failed"};
        }
      }));
      results.push(...batch);
    }
    return json({results});
  } catch { return json({error:"처리를 완료하지 못했어요. 목록을 새로고침한 뒤 다시 시도해 주세요."},503); }
}
