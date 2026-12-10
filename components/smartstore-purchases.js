"use client";
import { useEffect, useState } from "react";
import { checkSmartstoreOnVisit, manuallyRefreshSmartstoreOrders } from "../lib/smartstore-config";

export default function SmartstorePurchases() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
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
  const date = value => value ? new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) : "—";
  return <section aria-label="스마트스토어 구매 내역" style={{ marginBottom: 26, padding: 20, border: "1px solid #e7e1dd", borderRadius: 14 }}>
    <strong>스마트스토어 구매 내역</strong>
    <button type="button" disabled={busy} onClick={refresh} style={{ marginLeft: 12 }}>{busy ? "확인 중…" : "구매내역 확인"}</button>
    {data.sync?.status === "waiting" && <p role="status">최근 조회 기록이 있어요. 저장된 내역을 표시합니다.</p>}
    {data.sync?.status === "checked" && !data.pending && !data.orders.length && <p role="status">확인된 구매가 아직 없어요. 오래된 주문이나 계속 확인되지 않는 주문은 고객 문의로 알려주세요.</p>}
    {data.pending && <p role="status">구매를 확인했어요. 주문서의 받는 분과 디어데이 회원정보를 확인하고 있어요.</p>}
    {data.sync?.status === "unavailable" && <p role="status">주문 동기화가 지연되고 있어요. 기존 내역을 표시합니다.</p>}
    {data.orders.length ? <ul>{data.orders.map((order, index) =>
      <li key={index} style={{ marginBlock: 8 }}>
        <strong>{order.name}</strong> · {Number(order.amount).toLocaleString("ko-KR")}원<br />
        {date(order.purchasedAt)} · 지급 {order.granted}개 · 사용 {order.used}개 · 만료 {date(order.expiresAt)}
        {order.refunded ? " · 환불 완료 · 이용권 회수" : order.refundLocked ? " · 환불 처리 중 · 사용 잠금" :
          ["CANCELED", "RETURNED"].includes(order.status) ? " · 취소/반품 확인" : " · 지급 완료"}
      </li>)}</ul> : <p>지급된 구매 내역이 없어요.</p>}
  </section>;
}

