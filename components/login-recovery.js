"use client";

import { useEffect, useRef, useState } from "react";

export default function LoginRecovery() {
  const dialog = useRef(null);
  const [prompt, setPrompt] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    function show(event) {
      if (window.location.pathname === "/withdrawal/accepted") return;
      setPrompt(event.detail);
      dialog.current.showModal();
    }
    window.addEventListener("dearday:login-required", show);
    return () => window.removeEventListener("dearday:login-required", show);
  }, []);
  const recipient = prompt?.reason === "recipient";
  async function login() {
    const url = new URL(window.location.href);
    setSaving(true);
    try {
      if (prompt.save) {
        const slug = await prompt.save();
        if (!slug) throw Error();
        url.searchParams.set("slug", slug);
        url.searchParams.delete("resume");
      } else if (!window.dispatchEvent(new CustomEvent("dearday:before-login", { cancelable:true, detail:url }))) {
        throw Error();
      }
      window.location.assign("/api/auth/naver?returnUrl=" + encodeURIComponent(url.pathname + url.search + url.hash));
    } catch {
      setSaving(false);
      window.alert("작성 내용을 저장하지 못했어요. 편집 내용을 확인한 뒤 다시 시도해 주세요.");
    }
  }
  return <dialog ref={dialog} aria-labelledby="login-reason" onCancel={e=>{if(saving)e.preventDefault();}}
    className="dd-account-dialog dd-recovery">
    <h2 id="login-reason" style={{fontSize:19,fontWeight:700,lineHeight:1.5}}>{recipient ? "이용권 자동 지급을 위한 회원정보 확인이 필요해요." :
      prompt?.reason === "login" ? "로그인 후 이용권을 구매할 수 있어요." : "로그인이 만료되었어요."}</h2>
    {recipient && <p style={{fontSize:15,marginTop:12,lineHeight:1.65}}>네이버로 다시 로그인하시면 구매하신 이용권을 정상적으로 지급받을 수 있어요.</p>}
    <div className="dd-account-actions">
      <button type="button" disabled={saving} onClick={()=>dialog.current.close()}>취소</button>
      <button type="button" disabled={saving} onClick={login}>{recipient ? "네이버로 다시 로그인" : "다시 로그인하기"}</button>
    </div>
  </dialog>;
}
