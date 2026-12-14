"use client";
import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase/browser";

const notices = [
  "작성 및 발행한 초대장이 삭제됩니다.",
  "발행된 초대장 링크는 즉시 이용이 중단됩니다.",
  "등록한 사진과 영상 등 회원 소유 파일이 삭제됩니다.",
  "잔여 이용권의 사용이 종료됩니다.",
  "삭제된 계정과 초대장은 복구할 수 없습니다.",
  "관련 법령에 따라 일부 거래기록은 별도로 보관됩니다.",
  "회원탈퇴 후에도 정당한 환불 권리는 유지됩니다.",
];

async function withdrawalRequest(body, withSession = true) {
  const client = getSupabaseBrowserClient();
  const session = withSession && (await client?.auth.getSession())?.data?.session;
  const response = await fetch("/api/account/withdrawal", {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { ...(session && { Authorization: "Bearer " + session.access_token }),
      ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "탈퇴 요청을 확인하지 못했어요.");
  return data;
}

export default function AccountWithdrawal({ user }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const trigger = useRef(null);
  const submitting = useRef(false);
  const [step, setStep] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);
  const [returned, setReturned] = useState("");

  async function loadStatus() {
    try { setStatus(await withdrawalRequest(null, false)); } catch { setStatus(null); }
  }

  useEffect(() => {
    const mode = new URLSearchParams(window.location.search).get("withdrawal");
    setReturned(mode || "");
    if (mode === "processing") {
      void (async () => {
        try {
          const member = sessionStorage.getItem("dear-day-withdrawal-member");
          const client = getSupabaseBrowserClient();
          const session = (await client?.auth.getSession())?.data?.session;
          if (member && localStorage.getItem("dear-day-draft-owner") === member) {
            for (const key of ["dear-day-draft", "dear-day-draft-owner", "dear-day-event-slug"]) localStorage.removeItem(key);
          }
          if (member && session?.user?.id === member) await client.auth.signOut({ scope: "local" });
          sessionStorage.removeItem("dear-day-withdrawal-member");
        } catch {}
      })();
      void loadStatus();
    }
    const restore = event => {
      if (event.persisted) {
        submitting.current = false;
        dialog.current?.close();
        setBusy(false);
      }
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  function clear() {
    setStep(0);
    setAgreed(false);
    setConfirmation("");
    setSummary(null);
    setError("");
    trigger.current?.focus();
  }

  async function open() {
    setStep(1);
    setError("");
    dialog.current.showModal();
    try {
      const result = await withdrawalRequest();
      if (dialog.current?.open) setSummary(result);
    } catch (failure) { setError(failure.message); }
  }

  async function start() {
    if (!agreed || confirmation !== "회원탈퇴" || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const { authorize } = await withdrawalRequest({ agreed, confirmation });
      try { if (user?.id) sessionStorage.setItem("dear-day-withdrawal-member", user.id); } catch {}
      window.location.assign(authorize);
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
      submitting.current = false;
    }
  }

  useEffect(() => { if (step === 2) input.current?.focus(); }, [step]);

  return <div className="dd-withdrawal">
    {returned === "not-confirmed" && <p role="status">네이버 본인 확인이 취소되었거나 일치하는 계정을 확인하지 못했어요. 필요한 경우 다시 시도해 주세요.</p>}
    {returned === "retry" && <p role="status">탈퇴 요청을 접수하지 못했어요. 잠시 후 네이버 본인 확인부터 다시 시도해 주세요.</p>}
    {returned === "processing" && <section aria-label="회원탈퇴 진행 상태">
      <p role="status">{status?.status === "complete" ? "회원탈퇴가 완료되었어요." : status?.retrying ? "회원탈퇴 정리를 다시 시도하고 있어요." : "회원탈퇴 처리 상태를 확인하고 있어요."}</p>
      {status?.status !== "complete" && <button type="button" onClick={loadStatus}>처리 상태 다시 확인</button>}
      {status && !status.providerRevoked && <p>네이버의 연결된 서비스 관리에서도 디어데이 연동을 해제할 수 있어요.</p>}
    </section>}
    {user && returned !== "processing" && <button type="button" ref={trigger} className="withdraw-link" onClick={open}>회원탈퇴</button>}
    <dialog ref={dialog} aria-labelledby="withdraw-title" onClose={clear} onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 id="withdraw-title">{step === 2 ? "정말 탈퇴하시겠습니까?" : "회원탈퇴 안내"}</h2>
      {step === 1 && <>
        {summary ? <>
          <p>발행 중인 초대장 {summary.published}건 · 작성 중인 초대장 {summary.drafts}건 · 사용 가능 이용권 {summary.credits}개</p>
          {summary.unusedPaid && <p>전부 미사용인 유료 주문은 네이버 스마트스토어 주문내역에서 환불을 신청할 수 있어요.</p>}
          {summary.ordersPending && <p>처리 중인 주문·환불이 있어요. 탈퇴 후에도 스마트스토어 주문내역이나 고객 문의에서 확인할 수 있어요.</p>}
          {summary.reviewPending && <p>처리 중인 리뷰 이벤트 신청이 있어요. 탈퇴 후에는 추가 보상이 지급되지 않아요.</p>}
          {summary.protected && <p role="status">보호된 운영 계정은 이 화면에서 탈퇴할 수 없어요.</p>}
        </> : !error && <p role="status">계정 정보를 확인 중이에요.</p>}
        <ul>{notices.map(notice => <li key={notice}>{notice}</li>)}</ul>
        <label><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} /> 위 내용을 모두 확인했습니다.</label>
      </>}
      {step === 2 && <>
        <p>회원탈퇴를 완료하면 기존 계정과 삭제된 초대장은 복구할 수 없습니다.</p>
        <label>확인 문구 ‘회원탈퇴’
          <input ref={input} autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
        </label>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="withdraw-actions">
        <button type="button" disabled={busy} onClick={() => dialog.current.close()}>{step === 2 ? "탈퇴 취소" : "취소"}</button>
        {step === 1 ? <button type="button" disabled={!summary || summary.protected || !agreed} onClick={() => setStep(2)}>다음</button> :
          <button type="button" className="withdraw-danger" disabled={confirmation !== "회원탈퇴" || busy} onClick={start}>
            {busy ? "네이버 인증 연결 중…" : "네이버 본인 확인 후 탈퇴"}
          </button>}
      </div>
    </dialog>
    <style jsx>{`
      .dd-withdrawal{margin-top:24px;color:#59483a}
      .withdraw-link{background:none;border:0;color:#765f50;text-decoration:underline;cursor:pointer}
      dialog{box-sizing:border-box;width:min(520px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow:auto;padding:24px;border:1px solid #dfd3c7;border-radius:16px;color:#59483a;background:#fff}
      dialog::backdrop{background:#30241e88}
      h2{font-size:22px;margin:0 0 12px} p,li,label{font-size:14px;line-height:1.65;word-break:keep-all;overflow-wrap:anywhere} ul{padding-left:20px;margin:12px 0}
      label input:not([type=checkbox]){display:block;width:100%;box-sizing:border-box;padding:10px;border:1px solid #ad9b8d;border-radius:8px;font-size:16px}
      .withdraw-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:18px}
      .withdraw-actions button{min-height:44px;padding:8px 12px;border:1px solid #d7c7ba;border-radius:8px;background:#fff;color:#59483a;cursor:pointer}
      button.withdraw-danger:not(:disabled){background:#8c4540;color:#fff} button:disabled{opacity:.55;cursor:default}
    `}</style>
  </div>;
}
