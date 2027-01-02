"use client";

import { useEffect, useState } from "react";
import { hasBrowserPurchaseReturn, manuallyRefreshSmartstoreOrders, smartstorePurchaseSnapshot } from "../lib/smartstore-config";
import { PURCHASE_SUPPORT_THRESHOLD } from "../lib/smartstore/purchase-policy";

export default function SmartstorePurchaseCheck({ returnOnly = false }) {
  const [{data, status}, setPurchase] = useState(smartstorePurchaseSnapshot);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const update = event => {
      const snapshot = smartstorePurchaseSnapshot();
      if (event?.type === "dearday:smartstore-purchase") snapshot.status = event.detail;
      setPurchase(snapshot);
      setNow(Date.now());
    };
    window.addEventListener("dearday:smartstore-purchase", update);
    window.addEventListener("dearday:smartstore-refresh", update);
    update();
    return () => {
      window.removeEventListener("dearday:smartstore-purchase", update);
      window.removeEventListener("dearday:smartstore-refresh", update);
    };
  }, []);

  const retryAt = data?.purchaseRetryAt || 0;
  const expiresAt = data?.purchaseExpiresAt || 0;
  const visibleUntil = data?.purchaseVisibleUntil || 0;
  useEffect(() => {
    if (!visibleUntil) return;
    const updateTime = () => setNow(Date.now());
    document.addEventListener("visibilitychange", updateTime);
    const expires = setTimeout(updateTime, Math.max(0, visibleUntil - Date.now()));
    const countdown = retryAt > Date.now() ? setInterval(() => {
      updateTime();
      if (Date.now() >= Math.min(retryAt, visibleUntil)) clearInterval(countdown);
    }, 1000) : null;
    return () => {
      document.removeEventListener("visibilitychange", updateTime);
      clearTimeout(expires);
      clearInterval(countdown);
    };
  }, [retryAt, visibleUntil]);

  const automatic = status === "checking";
  const opening = status === "opened";
  const confirmed = !opening && (status === "confirmed" || data?.purchaseConfirmed);
  const displayExpired = data?.purchaseReturned && (!now || now >= visibleUntil);
  const held = !opening && (status === "held" || data?.purchaseHeld);
  const attempts = data?.purchaseManualAttempts ?? 0;
  const hasTicket = Boolean(data?.purchaseTicket);
  const manualAvailable = hasTicket && data.purchaseReturned && !held && !automatic && !opening &&
    status !== "session_expired" && now < expiresAt;
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const support = !opening && !automatic && (held || attempts >= PURCHASE_SUPPORT_THRESHOLD ||
    (data?.purchaseReturned && hasTicket && now >= expiresAt));
  if ((returnOnly && (!now || !hasBrowserPurchaseReturn(data?.purchaseTicket))) ||
      confirmed || (!opening && displayExpired) ||
      (!data?.purchaseReturned && !opening && !automatic)) return null;

  async function check() {
    setBusy(true);
    try { await manuallyRefreshSmartstoreOrders(data.purchaseTicket); }
    finally { setBusy(false); }
  }

  const message = opening ? "스마트스토어에서 결제한 뒤 이 탭으로 돌아와 주세요."
    : held ? "주문 확인이 필요합니다."
    : automatic ? "구매 내역을 확인 중이에요. 초대장은 계속 편집할 수 있어요."
    : status === "session_expired" ? "다시 로그인한 뒤 구매내역을 확인해 주세요."
    : "구매 내역이 아직 확인되지 않았어요.";

  return <div style={{color:"#574438",background:"#f4f0eb",padding:"10px 12px",borderRadius:8,marginBottom:10,
    ...(returnOnly && { position:"fixed", top:70, right:12, width:"min(360px, calc(100vw - 24px))", zIndex:1000,
      boxSizing:"border-box", border:"1px solid #d8cfc5" })}}>
    <p role="status">{message}</p>
    {manualAvailable && <>
      <p>결제 완료 후 30초 정도 기다려도 이용권이 반영되지 않으면 아래 버튼을 눌러 주세요.</p>
      {!support && <p>{PURCHASE_SUPPORT_THRESHOLD}회 확인 후에도 이용권이 반영되지 않으면 고객센터에 문의하실 수 있어요.</p>}
      <button type="button" disabled={busy || seconds > 0} onClick={check}
        style={{padding:"8px 12px",border:"1px solid #d8cfc5",borderRadius:8,background:busy || seconds > 0 ? "#e9e5e1" : "#fff",color:"#59483a"}}>
        {busy ? "확인 중…" : "구매 내역 확인"}{seconds > 0 ? ` (${seconds}초)` : ""}
      </button>
      {!support && <span style={{marginLeft:8,fontSize:12,color:"#82766d"}}>확인 {attempts}/{PURCHASE_SUPPORT_THRESHOLD}회</span>}
    </>}
    {support && <p>고객센터에서 구매 내역을 확인해 드려요. <a href="/my-inquiries"
      style={{display:"inline-block",padding:"6px 10px",border:"1px solid #d8cfc5",borderRadius:8,background:"#fff",color:"inherit"}}>문의하기</a></p>}
  </div>;
}
