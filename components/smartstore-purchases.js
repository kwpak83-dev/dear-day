"use client";
import { useEffect, useState } from "react";
import { checkSmartstoreOnVisit, manuallyRefreshSmartstoreOrders } from "../lib/smartstore-config";

export default function SmartstorePurchases() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const update = event => setData(event.detail);
    window.addEventListener("dearday:smartstore-refresh", update);
    void checkSmartstoreOnVisit();
    return () => window.removeEventListener("dearday:smartstore-refresh", update);
  }, []);
  if (!data?.enabled) return null;
  async function refresh() {
    setBusy(true);
    await manuallyRefreshSmartstoreOrders();
    setBusy(false);
  }
  const date = (value, time = false) => value ? new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit",...(time?{hour:"2-digit",minute:"2-digit",hourCycle:"h23"}:{})}).format(new Date(value)).replace(/-/g,".") : "—";
  const status = order => order.refunded ? "환불 완료" : order.refundLocked ? "환불 처리 중" : ["CANCELED","RETURNED"].includes(order.status) ? "취소/반품 확인" : order.granted == null ? "지급 확인 중" : "지급 완료";
  const quantity = value => value == null ? "—" : value+"개";
  return <section aria-label="스마트스토어 구매 내역" className="sp-panel">
    <header className="sp-header"><h2>스마트스토어 구매 내역</h2><button type="button" disabled={busy} onClick={refresh}>{busy ? "확인 중…" : "↻ 구매내역 확인"}</button></header>
    {data.sync?.status === "waiting" && <p role="status">최근 조회 기록이 있어요. 저장된 내역을 표시합니다.</p>}
    {data.sync?.status === "checked" && !data.pending && !data.orders.length && <p role="status">확인된 구매가 아직 없어요. 오래된 주문이나 계속 확인되지 않는 주문은 고객 문의로 알려주세요.</p>}
    {data.pending && <p role="status">구매를 확인했어요. 주문서의 받는 분과 디어데이 회원정보를 확인하고 있어요.</p>}
    {data.sync?.status === "unavailable" && <p role="status">주문 동기화가 지연되고 있어요. 기존 내역을 표시합니다.</p>}
    {data.orders.length ? <div className="sp-list">
      <div className="sp-columns" aria-hidden="true">{["구매일시","상품명 / 결제금액","지급","사용","잔여","유효기간","상태"].map(label=><span key={label}>{label}</span>)}</div>
      {(expanded?data.orders:data.orders.slice(0,5)).map((order,index)=><article className="sp-order" key={index}>
        <div className="sp-date">{date(order.purchasedAt,true)}</div>
        <div className="sp-product"><strong>{order.name}</strong><b>{Number(order.amount).toLocaleString("ko-KR")}원</b></div>
        <div className="sp-stat"><small>지급</small>{quantity(order.granted)}</div>
        <div className="sp-stat"><small>사용</small>{quantity(order.used)}</div>
        <div className="sp-stat"><small>잔여</small>{quantity(order.remaining)}</div>
        <div className="sp-expiry"><small>유효기간</small>{order.refunded?"—":date(order.expiresAt)}</div>
        <div className="sp-status"><span className={status(order)==="지급 완료"?"ok":"neutral"}>{status(order)}</span>{order.refunded?<small>이용권 회수</small>:order.refundLocked?<small>사용 잠금</small>:null}</div>
      </article>)}
    </div>:<p>지급된 구매 내역이 없어요.</p>}
    {data.orders.length>5&&<button className="sp-more" type="button" onClick={()=>setExpanded(v=>!v)}>{expanded?"접기":`더 보기 (${data.orders.length-5}건)`}</button>}
    <style jsx>{`
      .sp-panel{margin-bottom:26px;padding:20px;border:1px solid #e7e1dd;border-radius:14px;background:#fff;color:#59483a;container-type:inline-size}
      .sp-header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:16px}.sp-header h2{font-family:inherit;font-size:17px;font-weight:700;margin:0;line-height:1.4;word-break:keep-all}
      button{border:1px solid #d8cfc5;border-radius:8px;padding:9px 12px;background:white;color:#59483a;font-size:12px;white-space:nowrap;cursor:pointer}button:disabled{opacity:.55;cursor:default}
      .sp-panel p{font-size:13px;line-height:1.6;color:#82766d}
      .sp-columns,.sp-order{display:grid;grid-template-columns:1.15fr 2.2fr repeat(3,.5fr) 1fr 1fr;gap:10px;align-items:center}
      .sp-columns{background:#f5f1ed;border-radius:6px;padding:10px;font-size:12px;color:#82766d}
      .sp-order{padding:14px 10px;border-bottom:1px solid #eee8e1;font-size:13px;line-height:1.5;overflow-wrap:anywhere}.sp-order:last-child{border-bottom:0}
      .sp-product{display:flex;flex-direction:column;gap:4px}.sp-product b{font-size:14px}.sp-date,.sp-expiry{font-size:12px;color:#75665e}.sp-stat small,.sp-expiry small{display:none}
      .sp-status{display:flex;flex-direction:column;align-items:flex-start;gap:4px}.sp-status span{font-size:11px;font-weight:600;padding:4px 7px;border-radius:20px;word-break:keep-all}.ok{background:#e5eee7;color:#45634b}.neutral{background:#f1e9e3;color:#895b50}.sp-status small{font-size:11px;color:#82766d}
      .sp-more{display:block;margin:14px auto 0;width:100%}
      @container (max-width:740px){.sp-columns{display:none}.sp-list{display:grid;gap:10px}.sp-order,.sp-order:last-child{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:14px;border:1px solid #e5dfd8;border-radius:10px}.sp-date{grid-column:1/3;grid-row:1;align-self:center}.sp-status{grid-column:3;grid-row:1;align-items:flex-end}.sp-product{grid-column:1/-1;grid-row:2}.sp-product strong{font-size:14px;word-break:keep-all}.sp-product b{font-size:17px}.sp-stat{background:#f7f4f0;border-radius:6px;padding:8px;text-align:center;font-weight:600}.sp-stat small,.sp-expiry small{display:block;color:#8b8178;font-size:11px;font-weight:400}.sp-expiry{grid-column:1/-1;display:flex;justify-content:space-between}.sp-header h2{font-size:15px}.sp-header button{padding:8px;font-size:11px}}
      @media(max-width:480px){.sp-panel{padding:12px}}
    `}</style>
  </section>;
}
