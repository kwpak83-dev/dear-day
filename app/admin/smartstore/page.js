"use client";
import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../../../lib/supabase/browser";
import AdminDesignNav from "../admin-design-nav";
import { SMARTSTORE_EVENT_KINDS, productEventKinds } from "../../../lib/smartstore/product-mapping.js";

const blank = { channel_id: "", origin_id: "", seller_code: "", name: "", purchase_url: "",
  event_kinds: [], credits_per_unit: 1, sale_price: 0, active: false };
const labels = { name: "상품명", channel_id: "채널상품번호", origin_id: "원상품번호", seller_code: "판매자 상품코드",
  purchase_url: "구매 URL", credits_per_unit: "단위당 지급량", sale_price: "판매가격" };
const kinds = SMARTSTORE_EVENT_KINDS;
const matches = { candidate: "수신자 후보 확인", unmatched: "미귀속", ambiguous: "복수 후보", missing_recipient: "수신자 확인 필요" };
const review = { recipient_changed: "수신자 변경", identity_mismatch: "회원정보 불일치", stale_or_changed_profile: "오래되거나 변경된 프로필",
  shared_or_reassigned_phone: "공유 또는 재할당 가능 번호", inactive_member: "비활성 회원" };
const statusLabel = { saved: "연동 설정 저장 완료", batch_saved: "정기 조회 설정 저장 완료", synced: "최신 주문까지 동기화 완료", partial: "일부 구간 동기화 완료 — 추가 동기화가 필요합니다.",
  capacity: "API 호출 예산 부족으로 동기화가 중단되었습니다.", sync_failed: "조회 중 오류가 발생했습니다. 완료된 구간은 유지됩니다.", cached: "최근 조회 결과를 표시합니다.",
  granted: "지급 완료", already_granted: "이미 지급된 주문입니다.", held: "지급 보류", disabled: "동기화가 꺼져 있습니다.",
  no_products: "활성 상품이 없습니다.",
  refund_locked: "이용권 사용을 잠갔습니다. 판매자센터에서 환불을 처리하세요.",
  refund_revoked: "전액 환불을 확인해 이용권을 회수했습니다.", already_refunded: "이미 회수된 주문입니다.",
  refund_unlocked: "원결제 유지를 확인해 잠금을 해제했습니다.", refund_not_locked: "사용 잠금이 없는 주문입니다.",
  refund_no_grant: "연결된 지급 묶음이 없습니다.", refund_stale: "주문 상태가 바뀌었습니다. 다시 확인해 주세요.",
  refund_pending: "전액 환불 완료가 아직 확인되지 않았습니다.",
  refund_unlock_blocked: "원결제가 유지되는 상태를 확인할 수 없어 잠금을 유지합니다.",
  refund_review: "환불 내역 또는 사전 잠금을 관리자 확인 대상으로 기록했습니다.",
  withdrawn_refund_recorded: "탈퇴 회원 주문의 전액 환불을 확인해 보존 기록에 반영했습니다.",
  withdrawn_refund_pending: "탈퇴 회원 주문의 전액 환불을 확인하지 못했어요. 판매자센터의 주문 상태를 확인해 주세요.",
  refund_review_used: "이미 사용한 이용권이 있어 관리자 확인이 필요합니다.",
  refund_review_adjusted: "지급 수량과 잔여량이 달라 관리자 확인이 필요합니다.",
  dispatch_sent: "발송 완료가 확인됐습니다.", dispatch_disabled: "자동 발송 기능이 꺼져 있습니다.",
  dispatch_ineligible: "배송없음·자동 지급·결제 및 환불 상태를 확인해 주세요.",
  dispatch_waiting: "다른 요청에서 처리 중이거나 주문 상태 반영을 기다리고 있어요.",
  dispatch_failed: "발송 처리에 실패했습니다. 주문 상태를 확인한 뒤 재처리할 수 있습니다.",
  dispatch_blocked: "주문 상태를 확인해 주세요. 발송 처리 요청을 보내지 않았습니다.",
  dispatch_uncertain: "네이버 처리 결과가 불확실합니다. 잠시 뒤 주문 상태를 재확인할 수 있습니다." };
const dispatchLabel = { pending:"발송 대기", sent:"발송 완료", failed:"처리 실패", blocked:"발송 보류", uncertain:"결과 확인 필요" };
const shippedStatus = new Set(["DELIVERING","DELIVERED","PURCHASE_DECIDED"]);
const refundReview = { used: "사용 이력 있음", adjusted_balance: "잔여량 불일치",
  no_prior_lock: "환불 전 잠금 확인 필요", unverified_or_partial: "부분 환불 또는 증빙 확인 필요" };
const orderLabels={PAYED:"결제 완료",DELIVERING:"발송 중",DELIVERED:"발송 완료",PURCHASE_DECIDED:"구매확정",RETURNED:"반품 완료",CANCELED:"취소 완료",EXCHANGED:"교환 완료",PAYMENT_WAITING:"결제 대기"};
const claimLabels={RETURN_REQUEST:"반품 요청",RETURN_REJECT:"반품 철회·거부",RETURN_DONE:"반품 완료",CANCEL_REQUEST:"취소 요청",CANCEL_DONE:"취소 완료"};
const formatDate = value => value ? new Date(value).toLocaleString("ko-KR",{ timeZone:"Asia/Seoul" }) : "—";

function refundStage(o) {
  if (o.refunded_at) return null;
  if (o.refund_review_reason) return { tone:"warn", label:"관리자 확인 필요", guide:"사용 이력, 잔여량 및 환불 증빙을 확인하세요. 확인 전 임의로 환불하거나 잠금을 해제하지 마세요." };
  if (o.refundLocked && o.claim_status==="RETURN_REJECT") return {tone:"info",label:"잠금 해제 확인 필요",guide:"판매자센터에서 반품 철회·거부 및 원결제 유지를 확인한 후 잠금을 해제하세요.",action:"unlock"};
  if (o.refundLocked && (o.claim_status==="RETURN_DONE" || o.order_status==="RETURNED")) return {tone:"warn",label:"이용권 회수 필요",guide:"판매자센터에서 전액 반품 완료를 확인한 후 환불 확인 및 회수를 진행하세요.",action:"settle"};
  if (o.refundLocked) return {tone:"warn",label:"이용권 잠금 완료",guide:"판매자센터에서 반품 가능 여부를 확인하고 반품을 처리하세요. 전액 반품 완료 후 여기서 환불 확인 및 회수를 누르세요. 철회·실패 시 잠금 해제를 확인하세요."};
  if (o.claim_status==="RETURN_REQUEST") return {tone:"urgent",label:"반품 요청 · 처리 필요",guide:o.granted_at && o.used===0 && o.remaining>0 ? "먼저 환불 전 사용 잠금을 누른 후 판매자센터에서 반품 여부를 확인하세요." : "지급 및 사용 이력을 먼저 확인하세요. 잠금 가능 여부를 확인하기 전 반품을 처리하지 마세요.",action:o.granted_at && o.used===0 && o.remaining>0?"lock":null};
  if (o.granted_at && (o.claim_status==="RETURN_DONE" || o.order_status==="RETURNED")) return {tone:"warn",label:"반품 완료 · 관리자 확인",guide:"사전 잠금 및 전액 환불 여부를 확인하세요. 기존 환불 확인 및 회수 절차를 이용하세요.",action:"settle"};
  return null;
}

export default function SmartstoreAdminPage() {
  const [productOpen,setProductOpen]=useState(false);
  const [productMode,setProductMode]=useState("create");
  const [detail,setDetail]=useState(null);
  const [list, setList] = useState(null);
  const [product, setProduct] = useState(blank);
  const [id, setId] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [syncReport, setSyncReport] = useState(null);
  const [batch, setBatch] = useState({ enabled: false, intervalMinutes: 360 });
  async function call(query = "", body) {
    const client = getSupabaseBrowserClient();
    const session = (await client?.auth.getSession())?.data?.session;
    if (!session) throw Error("관리자 로그인이 필요합니다.");
    const response = await fetch("/api/admin/smartstore" + query, { cache:"no-store",
      headers:{ Authorization:"Bearer "+session.access_token, ...(body ? {"Content-Type":"application/json"} : {}) },
      ...(body ? { method:"POST", body:JSON.stringify(body) } : {}) });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "요청에 실패했습니다.");
    return result;
  }
  async function refresh() {
    const result = await call("?" + new URLSearchParams({filter,id:id.trim()}));
    setList(result);
    if (result.batch) setBatch({ enabled: result.batch.batch_enabled, intervalMinutes: result.batch.batch_interval_minutes });
  }
  async function run(action) {
    setBusy(true);
    setMessage("");
    try {
      const result = action && await call("",action);
      if (action?.action === "sync") setSyncReport(result?.segments == null ? null : result);
      await refresh();
      if (result) {setMessage(statusLabel[result.status] || result.status);if(action.action==="product"&&result.status==="saved")setProductOpen(false);}
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  useEffect(() => { void run(); }, []);
  return <main className="ss-admin">
    <h1>스마트스토어 주문 관리</h1>
    <AdminDesignNav current="smartstore" />
    {(message||busy)&&<p className="ss-notice" role="status">{busy?"처리 중…":message}</p>}
    {syncReport && <div className="ss-notice" aria-label="동기화 상세 결과">
      <p>{syncReport.segments}개 구간 처리 · 남은 범위 {syncReport.remainingSeconds == null ? "확인 불가" : `${Math.ceil(syncReport.remainingSeconds / 60)}분`}</p>
      {syncReport.to && <p>처리 완료 범위 (KST) {new Date(syncReport.from).toLocaleString("ko-KR",{ timeZone:"Asia/Seoul" })} ~ {new Date(syncReport.to).toLocaleString("ko-KR",{ timeZone:"Asia/Seoul" })}</p>}
      <p>신규 {syncReport.created}건 · 갱신 {syncReport.refreshed}건 · 매칭 확인 {syncReport.held}건</p>
      <p>지급 {syncReport.grants}건 / {syncReport.units}개 · 발송 {syncReport.sent}건 · 발송 실패·미확정 {syncReport.dispatchFailed}건</p>
    </div>}
    {list && <><div className="ss-stats">{[["조회된 주문",list.orders.length],["지급 완료",list.orders.filter(o=>o.granted_at).length],["관리자 확인",list.orders.filter(o=>o.refund_review_reason||o.auto_review_reason).length],["환불 회수",list.orders.filter(o=>o.refunded_at).length]].map(([label,n])=><div key={label}><small>{label}</small><strong>{n}건</strong></div>)}</div>
      <section aria-label="상품 관리">
        <h2>스마트스토어 연동 상품</h2>
        <p>스마트스토어에 등록된 판매 상품을 디어데이 이용권 자동 지급과 연동합니다.</p>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {list.products.map(item => <button key={item.channel_id} type="button" className="ss-product" onClick={() => {setMessage("");setProductMode("edit");setProduct({...item,event_kinds:productEventKinds(item)});setProductOpen(true);}}><b>{item.name}</b><small>{item.sale_price?.toLocaleString("ko-KR")}원 · 이용권 {item.credits_per_unit}개 · {item.active?"활성":"비활성"}</small><small>{productEventKinds(item).map(kind=>kinds.find(([key])=>key===kind)?.[1]||kind).join(" · ")}</small><small>채널상품번호 {item.channel_id} · 수정</small></button>)}
          <button type="button" className="ss-primary" onClick={() => {setMessage("");setProductMode("create");setProduct(blank);setProductOpen(true);}}>+ 연동 상품 등록</button>
        </div>
        {productOpen&&<div className="ss-overlay"><div className="ss-modal" role="dialog" aria-modal="true" aria-label="상품 연동 설정"><div className="ss-heading"><h2>상품 연동 설정</h2><button disabled={busy} onClick={()=>setProductOpen(false)}>닫기 ×</button></div><form onSubmit={event => { event.preventDefault(); if(!product.event_kinds.length){setMessage("행사 유형을 1개 이상 선택해 주세요.");return;} void run({action:"product",mode:productMode,product:{...product,event_kind:product.event_kinds[0]}}); }}
          style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12,marginBlock:16}}>
          {Object.entries(labels).map(([key,label]) => {
            const number = key === "credits_per_unit" || key === "sale_price";
            return <label key={key}>{label}<br/><input required readOnly={key==="channel_id"&&productMode==="edit"} type={number ? "number" : key === "purchase_url" ? "url" : "text"}
              value={product[key]} onChange={event => setProduct({...product,[key]:number ? Number(event.target.value) : event.target.value})}/></label>;
          })}
          <fieldset className="ss-product-kinds" style={{gridColumn:"1 / -1",minWidth:0,border:"1px solid #cbd5e1",borderRadius:8,padding:12,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}><legend>행사 유형 (1개 이상)</legend>
            {kinds.map(([key,label]) => <label key={key} style={{display:"flex",alignItems:"center",gap:6}}><input type="checkbox" checked={product.event_kinds.includes(key)} onChange={event => {
              setProduct(current=>({...current,event_kinds:event.target.checked?[...current.event_kinds,key]:current.event_kinds.filter(kind=>kind!==key)}));
            }}/>{label}</label>)}
          </fieldset>
          <label><input type="checkbox" checked={product.active} onChange={event => setProduct({...product,active:event.target.checked})}/> 활성</label>
          <button className="ss-primary" disabled={busy||!product.event_kinds.length}>연동 설정 저장</button>
          {message&&<p role="alert" style={{gridColumn:"1 / -1",margin:0}}>{message}</p>}
        </form></div></div>}
      </section>
      <section aria-label="API 사용량 및 동기화"><h2>API 사용량 및 동기화</h2>
        {list.usage && <div className="ss-usage"><strong>{list.usage.calls} / {list.usage.limit}회</strong><progress max={list.usage.limit} value={list.usage.calls}/><small>{list.usage.month} · 구매 복귀용 {list.usage.reserve}회 예약 · 잔여 {Math.max(0,list.usage.limit-list.usage.calls)}회</small></div>}
        {list.batch && <form onSubmit={event=>{event.preventDefault();void run({action:"batch",...batch});}} style={{display:"flex",gap:8,flexWrap:"wrap",marginBlock:12}}>
          <label><input type="checkbox" checked={batch.enabled} onChange={event=>setBatch({...batch,enabled:event.target.checked})}/> 정기 조회 사용</label>
          <label>실행 간격(분) <input required type="number" min="10" max="1440" step="10" value={batch.intervalMinutes}
            onChange={event=>setBatch({...batch,intervalMinutes:Number(event.target.value)})}/></label>
          <button disabled={busy}>정기 조회 설정 저장</button>
          <span>마지막 실행 시작 {formatDate(list.batch.last_batch_started_at)}</span>
        </form>}
        </section><section aria-label="주문 목록"><h2>주문 목록</h2><form onSubmit={event => {event.preventDefault();void run();}} style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <input aria-label="주문번호 또는 상품주문번호" placeholder="주문번호 또는 상품주문번호" value={id} onChange={event=>setId(event.target.value)}/>
          <select aria-label="처리 상태" value={filter} onChange={event=>setFilter(event.target.value)}>
            <option value="">전체</option><option value="pending">미지급</option><option value="granted">지급 완료</option><option value="claim">클레임</option>
          </select>
          <button className="ss-primary" disabled={busy}>검색</button>
          <button type="button" disabled={busy} onClick={()=>run({action:"sync"})}>변경 주문 동기화</button>
          <button type="button" disabled={busy || !id.trim()} onClick={()=>run({action:"inspect",id:id.trim()})}>상품주문번호 상세 조회</button>
        </form>
        <div className="ss-refund-guide"><strong>반품 처리 순서 · 조회된 처리 필요 {list.orders.filter(o=>refundStage(o)).length}건</strong><div className="ss-refund-steps"><span>1. 이용권 사용 잠금</span><span>2. 스마트스토어 반품 여부 확인</span><span>3. 판매자센터 반품 처리</span><span>4. 환불 확인 및 회수</span></div><small>반품 철회·실패 시 원결제 유지 확인 후 잠금을 해제하세요. 주문 상태는 마지막 조회 기준입니다.</small></div>
        {list.orders.length ? <div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left"}}>
          <thead><tr>{["주문 / 상품주문","상품 및 결제","주문 상태","매칭 및 지급","발송","처리"].map(label=><th key={label}>{label}</th>)}</tr></thead>
          <tbody>{list.orders.map(order=>{const stage=refundStage(order);return <tr key={order.product_order_id} className={stage ? "ss-refund-row ss-refund-"+stage.tone : undefined}>
            <td><small>{order.order_id}</small><br/>{order.product_order_id}<button type="button" onClick={()=>navigator.clipboard.writeText(order.product_order_id).then(()=>setMessage("번호 복사 완료")).catch(()=>setMessage("복사 실패"))}>번호 복사</button><button type="button" onClick={()=>setDetail(order.product_order_id)}>상세 보기</button></td>
            <td>{order.snapshot.name}<br/>{formatDate(order.paid_at)} · {order.snapshot.paidAmount.toLocaleString("ko-KR")}원 · {order.snapshot.quantity}개</td>
            <td><span className="ss-badge">{orderLabels[order.order_status]||order.order_status}</span>{order.claim_seen&&<div>{claimLabels[order.claim_status]||order.claim_status||"클레임 확인 필요"}</div>}{stage&&<div className="ss-refund-label">{stage.label}</div>}<br/>{order.confirmed_at && "구매확정 " + formatDate(order.confirmed_at)}</td>
            <td>{order.granted_at ? (order.grant_method==="recipient" ? "자동 지급 완료" : "지급 완료") : order.approved_user_id ? "수동 확인 완료" : review[order.auto_review_reason] || matches[order.match_status]} · {order.snapshot.grantQuantity}개<br/>
              {(order.user_id || order.candidate_user_id) && <a href={"/admin/credits?member="+(order.user_id || order.candidate_user_id)}>매칭 회원 확인</a>}
              {order.verified_at && <><br/>관리자 {order.verified_by?.slice(0,8)}… · {formatDate(order.verified_at)}</>}
            </td>
            <td>{order.grant_method==="recipient" && order.snapshot.deliveryMethod==="NOTHING" ? <>
              <div>{order.refunded_at ? "환불 회수 완료" : shippedStatus.has(order.order_status) ? "발송 완료" : dispatchLabel[order.dispatch_status] || "발송 대기"}</div>
              {order.dispatch_error && <small title="발송 처리 실패 코드">{order.dispatch_error}<br/></small>}
              {order.dispatch_checked_at && <small>{formatDate(order.dispatch_checked_at)}<br/></small>}
              {list.dispatchEnabled && order.auto_review_reason !== "account_withdrawn" && order.dispatch_status!=="sent" && !shippedStatus.has(order.order_status) &&
                !order.claim_seen && !order.refundLocked && <button type="button" disabled={busy} onClick={()=>{
                  if(window.confirm("이용권이 지급된 주문의 현재 상태를 확인한 뒤 배송없음으로 발송 처리할까요?")){
                    void run({action:"dispatch_retry",id:order.product_order_id});
                  }
                }}>발송 재처리</button>}
            </> : "—"}</td>
            <td>{order.auto_review_reason === "account_withdrawn" ? <div className="ss-refund-next">
              <strong>탈퇴 회원 주문</strong><div>판매자센터에서 환불 여부를 확인해 주세요.</div>
              {order.refunded_at ? <div>환불 기록 완료 · {formatDate(order.refunded_at)}</div> :
                <button type="button" disabled={busy} onClick={()=>void run({action:"refund_settle",id:order.product_order_id})}>탈퇴 주문 환불 확인</button>}
            </div> : <>{stage&&<div className="ss-refund-next"><strong>다음 단계 안내</strong><div>{stage.guide}</div></div>}{order.granted_at && <>
              <div>사용 {order.used ?? "—"}개 · 잔여 {order.remaining ?? "—"}개</div>
              {order.refunded_at ? <div>환불 회수 완료 · {formatDate(order.refunded_at)}</div> : <>
                {order.refundLocked && <div>환불 처리 중 · 사용 잠금</div>}
                {order.refund_review_reason && <div>관리자 확인 · {refundReview[order.refund_review_reason]}</div>}
                {!order.refundLocked && order.used === 0 && order.remaining > 0 &&
                  <button className={stage?.action==="lock"?"ss-refund-action":undefined} type="button" disabled={busy} onClick={()=>void run({action:"refund_lock",id:order.product_order_id})}>환불 전 사용 잠금</button>}
                <button className={stage?.action==="settle"?"ss-refund-action":undefined} type="button" disabled={busy} onClick={()=>{
                  if (window.confirm("스마트스토어의 현재 환불 상태를 조회합니다. 사전 잠금과 전액 환불이 확인되면 이용권을 회수합니다.")) {
                    void run({action:"refund_settle",id:order.product_order_id});
                  }
                }}>환불 확인 및 회수</button>
                {order.refundLocked && <button className={stage?.action==="unlock"?"ss-refund-action":undefined} type="button" disabled={busy} onClick={()=>{
                  if (window.confirm("판매자센터에서 환불 실패 또는 철회를 확인했나요? 원결제 유지 확인 후 잠금을 해제합니다.")) {
                    void run({action:"refund_unlock",id:order.product_order_id});
                  }
                }}>환불 실패·철회 확인 및 해제</button>}
              </>}
            </>}</>}
            {!order.granted_at && !order.claim_seen && order.candidate_user_id && <>
              <button type="button" disabled={busy} onClick={()=>{
                if(window.confirm("이름·전화번호 일치 외에 별도 근거로 주문 소유권과 지급 대상 회원을 확인했나요? 결제 완료 주문은 즉시 지급 처리합니다.")) {
                  void run({action:"approve",id:order.product_order_id,userId:order.candidate_user_id,ownershipVerified:true});
                }
              }}>소유 확인 및 처리</button>
              {order.approved_user_id && <button type="button" disabled={busy} onClick={()=>run({action:"retry",id:order.product_order_id,userId:order.candidate_user_id})}>지급 재처리</button>}
            </>}</td>
          </tr>})}</tbody>
        </table></div> : <p>조회된 주문이 없어요.</p>}
      </section>
    </>}
    {detail&&list&&(()=>{const o=list.orders.find(x=>x.product_order_id===detail);return o&&<div className="ss-overlay"><div className="ss-modal" role="dialog" aria-modal="true" aria-label="주문 상세"><div className="ss-heading"><h2>주문 상세 정보</h2><button onClick={()=>setDetail(null)}>닫기 ×</button></div><dl>{[["상품",o.snapshot.name],["주문번호",o.order_id],["상품주문번호",o.product_order_id],["결제 금액",o.snapshot.paidAmount.toLocaleString("ko-KR")+"원"],["결제 시각",formatDate(o.paid_at)],["주문 상태",orderLabels[o.order_status]||o.order_status],["클레임",claimLabels[o.claim_status]||o.claim_status||"없음"],["구매확정",formatDate(o.confirmed_at)],["지급",formatDate(o.granted_at)],["발송 확인",formatDate(o.dispatch_checked_at)],["환불 회수",formatDate(o.refunded_at)],["사용 / 잔여",(o.used??"—")+" / "+(o.remaining??"—")+"개"]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{(o.user_id||o.candidate_user_id)&&<a href={"/admin/credits?member="+(o.user_id||o.candidate_user_id)}>매칭 회원 확인 →</a>}<button className="ss-primary" disabled={busy} onClick={()=>run({action:"inspect",id:o.product_order_id})}>최신 상태 조회</button>{message&&<p role="status">{message}</p>}</div></div>})()}
    <style jsx>{` .ss-admin{max-width:1560px;margin:auto;padding:28px;background:#f4f6f9;color:#24364b;font-family:Arial,"Noto Sans KR",sans-serif;font-size:14px;line-height:1.55;min-height:100vh}.ss-admin *{box-sizing:border-box}.ss-admin h1,.ss-admin h2{font-family:inherit;color:#24364b;letter-spacing:-.03em;font-weight:700;margin:0 0 16px}.ss-admin h1{font-size:28px}.ss-admin h2{font-size:20px}.ss-admin section,.ss-stats>div{background:#fff;border:1px solid #dfe5ec;border-radius:12px;padding:20px;margin-top:16px}.ss-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.ss-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.ss-stats strong,.ss-usage strong{display:block;font-size:26px;color:#284b73}.ss-admin small{color:#64748b;font-size:12px}.ss-admin button,.ss-admin input:not([type=checkbox]),.ss-admin select{font:inherit;border:1px solid #cbd5e1;border-radius:7px;background:white;color:#24364b;padding:9px 12px;min-height:38px}.ss-admin button{cursor:pointer;font-weight:600}.ss-admin button:hover:not(:disabled){background:#eaf0f7}.ss-admin button:disabled{opacity:.45;cursor:not-allowed}.ss-admin button.ss-primary{background:#284b73;color:white;border-color:#284b73}.ss-admin input:not([type=checkbox]){max-width:100%}.ss-admin input[type=checkbox]{accent-color:#284b73}.ss-product{text-align:left;flex:1;min-width:230px}.ss-product small{display:block;margin-top:4px}.ss-usage progress{width:100%;height:12px;accent-color:#527ba8;display:block;margin:8px 0}.ss-admin table{border-collapse:collapse;margin-top:16px;min-width:1050px;font-size:13px}.ss-admin th{background:#edf2f7;text-align:left;font-weight:700;padding:12px}.ss-admin td{padding:14px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top;overflow-wrap:anywhere}.ss-admin td button{display:block;margin-top:6px;font-size:12px;padding:6px 9px;min-height:32px}.ss-admin a{color:#245da8}.ss-badge{display:inline-block;background:#e5edf6;color:#284b73;border-radius:20px;padding:4px 10px;font-weight:700}.ss-notice{background:#eaf0f7;border:1px solid #cbd5e1;padding:12px;border-radius:8px}.ss-refund-guide{margin-top:16px;padding:12px 14px;border:1px solid #c6d9ef;border-radius:8px;background:#eff6ff}.ss-refund-steps{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.ss-refund-steps span{padding:5px 9px;border-radius:5px;background:white;border:1px solid #d5e2f0;font-weight:600}.ss-refund-row{--refund-bg:#fff7ed;--refund-ink:#9a3412;--refund-border:#fdba74;background:var(--refund-bg)}.ss-refund-urgent{--refund-bg:#fff1f2;--refund-ink:#b91c1c;--refund-border:#fda4af}.ss-refund-info{--refund-bg:#eff6ff;--refund-ink:#1d4ed8;--refund-border:#93c5fd}.ss-refund-row td:first-child{border-left:3px solid var(--refund-border)}.ss-refund-label{display:inline-block;margin-top:6px;padding:4px 8px;border:1px solid var(--refund-border);border-radius:6px;color:var(--refund-ink);font-weight:700}.ss-refund-next{max-width:320px;margin-bottom:8px;padding:8px 10px;border:1px solid var(--refund-border);border-radius:7px;background:white;color:var(--refund-ink);line-height:1.55}.ss-admin button.ss-refund-action{background:var(--refund-ink);color:white;border-color:var(--refund-ink)}.ss-admin button.ss-refund-action:hover:not(:disabled){background:var(--refund-ink);filter:brightness(.9)}.ss-overlay{position:fixed;inset:0;background:#172b4388;z-index:9999;display:grid;place-items:center;padding:16px}.ss-modal{background:white;border-radius:14px;padding:24px;width:min(760px,100%);max-height:90dvh;overflow:auto}.ss-modal input:not([type=checkbox]),.ss-modal select{width:100%}.ss-modal dl>div{display:grid;grid-template-columns:140px 1fr;gap:12px;border-bottom:1px solid #e2e8f0;padding:10px 0}.ss-modal dd{margin:0;overflow-wrap:anywhere}.ss-modal dt{color:#64748b}.ss-modal>.ss-primary{display:block;margin-top:16px}@media(max-width:700px){.ss-admin{padding:12px}.ss-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.ss-admin section{padding:14px}.ss-modal{padding:16px}} `}</style>
  </main>;
}
