"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase/browser";

export function ReviewGift(){return <svg viewBox="0 0 140 120" aria-hidden="true" width="100%" height="100%"><defs><linearGradient id="ddGiftFront" x2="1" y2="1"><stop stopColor="#cbb4ef"/><stop offset="1" stopColor="#9270c7"/></linearGradient></defs><ellipse cx="72" cy="108" rx="51" ry="7" fill="#7954b0" opacity=".13"/><path d="M22 48 84 48 84 101 22 101Z" fill="url(#ddGiftFront)"/><path d="M84 48 110 35 110 88 84 101Z" fill="#8e6bc1"/><path d="M17 43 44 29 115 29 88 43Z" fill="#e0d0fa"/><path d="M17 43H88V57H17Z" fill="#bda2e7"/><path d="M88 43 115 29V43L88 57Z" fill="#a58ad5"/><path d="M46 43H59V101H46Z" fill="#fff8ed"/><path d="M46 43 73 29H86L59 43Z" fill="#fff8ed"/><path d="M53 35C17 21 36 2 53 35C73 1 95 20 53 35Z" fill="none" stroke="#fff8ed" strokeWidth="7" strokeLinejoin="round"/><path d="M119 8 122 16 130 19 122 22 119 30 116 22 108 19 116 16Z" fill="#d5ad62"/><path d="M14 12 16 18 22 20 16 22 14 28 12 22 6 20 12 18Z" fill="#d5ad62"/><circle cx="128" cy="64" r="3" fill="#b49adf"/></svg>;}

export default function ReviewEventBanner({ placement, userId }) {
  const [event,setEvent] = useState(null);
  useEffect(()=>{
    let alive = true;
    async function load() {
      setEvent(null);
      try {
        const client = getSupabaseBrowserClient();
        const session = (userId || placement==="guide") ? (await client?.auth.getSession())?.data.session : null;
        const response = await fetch("/api/smartstore/reviews?banner" + (placement==="account"?"&history":""),
          {cache:"no-store",headers:session?{Authorization:"Bearer "+session.access_token}:{}});
        if (response.ok) {
          const data = await response.json();
          if (alive) setEvent(data);
        }
      } catch {}
    }
    void load();
    return ()=>{alive=false;};
  },[placement,userId]);
  if (!event?.open || (placement==="home" && !event.settings.home_banner)) {
    return placement==="account" && event?.history ? <p><a href="/review-event">리뷰 이벤트 신청 내역</a></p> : null;
  }
  return <aside aria-label="리뷰 이벤트" className={"dd-event-banner "+(placement==="home"?"home":"account")}>
    <a href="/review-event" className="event-link">
      <span className="event-gift"><ReviewGift/></span>
      <span className="event-copy"><small className="event-kicker">OPENING EVENT</small>
      {placement!=="home"&&<b>디어데이 오픈 기념 이벤트</b>}
      <strong>이용권 {event.settings.reward_quantity}개 추가 증정!</strong>
      <span className="event-request">네이버 스마트스토어 포토리뷰 작성 후 이벤트에 참여해 주세요.</span>{placement!=="home"&&<span className="event-usage"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8H8.5a2.5 2.5 0 1 1 2.5-2.5L12 8Zm0 0h3.5A2.5 2.5 0 1 0 13 5.5L12 8Z"/></svg><span>추가로 받은 이용권으로 <b>돌잔치, 생일, 모임·행사, 부모님 칠순</b> 등 또 다른 소중한 날을 준비해 보세요!</span></span>}</span>
      <span className="event-cta">참여하기 →</span>
    </a>
    <style jsx>{`
      .dd-event-banner{margin:8px auto 12px;max-width:1100px;background:linear-gradient(110deg,#ede7fa,#e3d7f7);border-radius:12px;color:#51416c}
      .event-link{display:flex;align-items:center;gap:12px;padding:10px 16px;text-decoration:none;color:inherit}
      .event-gift{width:100px;height:90px;flex-shrink:0}.home .event-gift{width:62px;height:56px}
      .event-copy{display:flex;flex:1;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;word-break:keep-all}
      .event-kicker{background:white;color:#7954b0;border-radius:999px;padding:3px 11px;font-size:10px;font-weight:600;line-height:1.4}
      .event-copy b{font-size:13px}.event-copy strong{font-size:23px;color:#67429d;line-height:1.25}.home .event-copy strong{font-size:17px}
      .event-request{font-size:12px;line-height:1.45}.event-cta{font-size:13px;color:white;background:#7954b0;border-radius:999px;padding:8px 15px;white-space:nowrap;font-weight:700}
      @media(max-width:600px){.dd-event-banner{margin:0 auto 8px}.event-link{padding:10px;gap:8px}.event-gift{width:72px;height:66px}.home .event-gift{width:44px;height:44px}.event-copy strong{font-size:18px}.home .event-copy strong{font-size:15px}.event-request{font-size:11px}.event-cta{font-size:11px;padding:7px 9px}}
      .event-usage{display:flex;align-items:flex-start;gap:7px;background:rgba(255,255,255,.72);border-radius:8px;padding:8px 10px;font-size:12px;color:#67429d;line-height:1.5}.event-usage svg{flex-shrink:0;margin-top:1px}.event-usage b{font-size:inherit;font-weight:700}
      @media(max-width:600px){
        .account .event-link{display:grid;grid-template-columns:minmax(0,1fr) 76px;gap:6px 8px;padding:12px 14px}
        .account .event-copy{display:contents}
        .account .event-kicker{grid-column:1;grid-row:1;justify-self:start}
        .account .event-copy b{grid-column:1;grid-row:2;font-size:12px}
        .account .event-copy strong{grid-column:1;grid-row:3;font-size:18px;letter-spacing:-.04em}
        .account .event-gift{grid-column:2;grid-row:1 / 4;width:76px;height:72px;justify-self:center}
        .account .event-request{grid-column:1 / -1;grid-row:4;font-size:12px;word-break:keep-all}
        .account .event-usage{grid-column:1 / -1;grid-row:5;font-size:11px}.account .event-cta{grid-column:1 / -1;grid-row:6;justify-self:end;padding:7px 16px}
      }
    `}</style>
  </aside>;
}
