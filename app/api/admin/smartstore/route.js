import { authenticateInquiry, inquiryJson as json } from "../../../../lib/inquiry-auth.js";
import { grantApprovedOrder, refreshOrder, syncOrders, testUser } from "../../../../lib/smartstore/orders.js";
import { dispatchEnabled, fulfillNoDelivery } from "../../../../lib/smartstore/dispatch.js";
import { manageRefund } from "../../../../lib/smartstore/refunds.js";
import { productUrl } from "../../../../lib/smartstore/product-url.js";
import { validProductEventKinds } from "../../../../lib/smartstore/product-mapping.js";

const id = /^\d{1,24}$/;
const fields = "product_order_id,order_id,snapshot,order_status,claim_seen,claim_type,claim_status,payable,paid_at,confirmed_at,match_status,candidate_user_id,user_id,approved_user_id,verified_by,verified_at,grant_id,granted_at,grant_method,auto_review_reason,updated_at,refunded_at,refund_review_reason,dispatch_status,dispatch_error,dispatch_checked_at,dispatch_lease_until,grant:credit_grants(quantity,remaining,refund_lock_id,credit_ledger(action,amount))";
export const maxDuration = 120;

export async function GET(request) {
  const auth = await authenticateInquiry(request, { admin: true });
  if (auth.error) return json({ error: auth.error }, auth.status);
  const params = new URL(request.url).searchParams;
  const search = (params.get("id") || "").trim();
  const filter = params.get("filter");
  if (search && !id.test(search)) return json({ error: "주문번호는 숫자로 입력해 주세요." }, 400);
  let orders = auth.db.from("smartstore_orders").select(fields).order("updated_at", { ascending: false }).limit(100);
  if (search) orders = orders.or("order_id.eq." + search + ",product_order_id.eq." + search);
  if (filter === "granted") orders = orders.not("granted_at", "is", null);
  if (filter === "pending") orders = orders.is("granted_at", null);
  if (filter === "claim") orders = orders.eq("claim_seen", true);
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" })
    .formatToParts(new Date());
  const monthStart = month.find(p => p.type === "year").value + "-" + month.find(p => p.type === "month").value + "-01";
  const [list, products, usage, batch] = await Promise.all([orders, auth.db.from("smartstore_products").select("*").order("name"),
    auth.db.from("smartstore_api_usage").select("calls").eq("month_start", monthStart).maybeSingle(),
    auth.db.from("smartstore_sync_state").select("batch_enabled,batch_interval_minutes,last_batch_started_at").eq("singleton", true).single()]);
  if (list.error || products.error || usage.error || batch.error) return json({ error: "주문 관리 정보를 불러오지 못했어요." }, 503);
  const orderList = list.data.map(({ grant, ...order }) => ({ ...order, refundLocked: Boolean(grant?.refund_lock_id),
    remaining: grant?.remaining, used: grant?.credit_ledger.filter(entry => entry.action === "spend")
      .reduce((sum, entry) => sum - entry.amount, 0) }));
  return json({ orders: orderList, dispatchEnabled: dispatchEnabled(), products: products.data, batch: batch.data,
    usage: { month: monthStart.slice(0, 7), calls: usage.data?.calls ?? 0,
      limit: Number(process.env.SMARTSTORE_MONTHLY_CALL_LIMIT || 450),
      reserve: Number(process.env.SMARTSTORE_PRIORITY_CALL_RESERVE ?? 100) } });
}

export async function POST(request) {
  const auth = await authenticateInquiry(request, { admin: true });
  if (auth.error) return json({ error: auth.error }, auth.status);
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "batch") {
      const minutes = body.intervalMinutes;
      if (typeof body.enabled !== "boolean" || !Number.isInteger(minutes) || minutes < 10 ||
          minutes > 1440 || minutes % 10 !== 0) {
        return json({ error: "실행 간격을 10~1440분 범위에서 10분 단위로 입력해 주세요." }, 400);
      }
      const { error } = await auth.db.from("smartstore_sync_state")
        .update({ batch_enabled: body.enabled, batch_interval_minutes: minutes }).eq("singleton", true);
      if (error) throw Error("SMARTSTORE_BATCH_SETTINGS");
      return json({ status: "batch_saved" });
    }
    if (body?.action === "product") {
      const p = body.product;
      const eventKinds = p?.event_kinds === undefined ? [p?.event_kind] : p.event_kinds;
      if (!validProductEventKinds(eventKinds)) return json({ error: "행사 유형을 중복 없이 1개 이상 선택해 주세요." }, 400);
      if (!p || !id.test(p.channel_id || "") || !id.test(p.origin_id || "") ||
          !/^[A-Za-z0-9_-]{1,100}$/.test(p.seller_code || "") || typeof p.name !== "string" ||
          !p.name.trim() || p.name.length > 200 || !productUrl(p.purchase_url) ||
          new URL(p.purchase_url).pathname.split("/").filter(Boolean).at(-1) !== p.channel_id ||
          !Number.isSafeInteger(p.credits_per_unit) || p.credits_per_unit < 1 || p.credits_per_unit > 1000 ||
          !Number.isSafeInteger(p.sale_price) || p.sale_price < 0 || p.sale_price > 999999990) {
        return json({ error: "상품 등록 값을 확인해 주세요." }, 400);
      }
      const row = {
        channel_id: p.channel_id, origin_id: p.origin_id, seller_code: p.seller_code, name: p.name.trim(),
        event_kind: eventKinds[0], ...(p.event_kinds === undefined ? {} : { event_kinds: eventKinds }),
        purchase_url: productUrl(p.purchase_url), credits_per_unit: p.credits_per_unit,
        sale_price: p.sale_price, active: p.active === true, updated_at: new Date().toISOString(),
      };
      const table = auth.db.from("smartstore_products");
      const { data: written, error } = body.mode === "create" ? await table.insert(row)
        : body.mode === "edit" ? await table.update(row).eq("channel_id", p.channel_id).select("channel_id").maybeSingle()
        : await table.upsert(row);
      if (error?.code === "23505") return json({ error: error.message?.includes("smartstore_products_active_kind_")
        ? "이미 다른 활성 상품에 연결된 행사 유형이 있습니다. 해당 상품의 연동 설정을 먼저 변경해 주세요."
        : "이미 등록된 스마트스토어 상품입니다. 기존 상품의 연동 설정을 수정해 주세요." }, 409);
      if (error) throw Error("SMARTSTORE_PRODUCT_WRITE");
      if (body.mode === "edit" && !written) return json({ error: "수정할 연동 상품을 찾지 못했어요." }, 404);
      return json({ status: "saved" });
    }
    if (body?.action === "dispatch_retry") {
      if (!id.test(body.id || "")) return json({ error: "상품주문번호를 확인해 주세요." }, 400);
      return json(await fulfillNoDelivery(auth.db, body.id));
    }
    if (["refund_lock", "refund_settle", "refund_unlock"].includes(body?.action)) {
      if (!id.test(body.id || "")) return json({ error: "상품주문번호를 확인해 주세요." }, 400);
      return json(await manageRefund(auth.db, { id: body.id, actor: auth.user.id, action: body.action.slice(7) }));
    }
    if (process.env.SMARTSTORE_SYNC_ENABLED !== "true") return json({ error: "주문 동기화가 비활성화되어 있어요." }, 409);
    if (body?.action === "sync") return json(await syncOrders(auth.db, null, { manual: true }));
    if (!["inspect", "approve", "retry"].includes(body?.action) || !id.test(body.id || "")) return json({ error: "주문 요청을 확인해 주세요." }, 400);
    if (body.action !== "inspect" && process.env.SMARTSTORE_GRANTS_ENABLED !== "true") {
      return json({ error: "지급 기능이 비활성화되어 있어요." }, 409);
    }
    if (body.action === "approve" && body.ownershipVerified !== true) return json({ error: "별도 주문 소유권 확인이 필요해요." }, 400);
    const order = await refreshOrder(auth.db, body.id);
    if (body.action === "inspect") return json({ status: "synced" });
    if (!testUser(order.candidateUserId) || order.candidateUserId === auth.user.id || body.userId !== order.candidateUserId) {
      return json({ error: "지급 대상 회원과 수신자 매칭을 다시 확인해 주세요." }, 409);
    }
    if (body.action === "approve") {
      const { error } = await auth.db.rpc("smartstore_approve_order", { p_order: order.id,
        p_user: order.candidateUserId, p_actor: auth.user.id, p_checked_at: order.checkedAt });
      if (error) return json({ error: "주문 소유 확인을 기록하지 못했어요. 최신 상태를 확인해 주세요." }, 409);
    }
    return json(await grantApprovedOrder(auth.db, order));
  } catch { return json({ error: "스마트스토어 요청에 실패했어요. 잠시 후 다시 시도해 주세요." }, 503); }
}
