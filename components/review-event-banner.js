"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase/browser";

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
  return <aside aria-label="리뷰 이벤트" className={"dd-event-banner "+(placement==="guide"?"guide":"")}>
    <a href="/review-event" className="event-link">
      <span className="event-gift" aria-hidden="true">🎁</span>
      <span className="event-copy"><small>{event.settings.banner_text}</small>
      {placement==="guide"&&<><span className="event-stars" aria-hidden="true">★★★★★</span><b>디어데이가 마음에 드셨나요?</b><span className="event-request">소중한 별점과 따뜻한 후기를 남겨주세요!</span></>}
      <strong>{placement==="guide"?`포토리뷰 작성 시 이용권 ${event.settings.reward_quantity}개 추가 증정!`:`포토리뷰 작성하고 이용권 ${event.settings.reward_quantity}개 더 받으세요!`}</strong>
      {placement==="guide"&&<small>돌잔치 · 자녀 생일 · 부모님 칠순에도 활용해 보세요.</small>}</span>
      <span className="event-cta">참여하기 <span aria-hidden="true">→</span></span>
    </a>
    <style jsx>{`
      .dd-event-banner{margin:8px auto 12px;max-width:1100px;background:#f3e5df;border-radius:10px;color:#59483a}
      .event-link{display:flex;align-items:center;justify-content:center;gap:12px;padding:12px 16px;text-decoration:none;color:inherit}
      .event-gift{font-size:24px;flex-shrink:0}.event-copy{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
      .event-copy small{font-size:12px;color:#925362}.event-copy strong{font-size:15px;line-height:1.4}.event-cta{font-size:13px;color:#925362;white-space:nowrap;font-weight:700}
      .event-stars{color:#d6aa57;font-size:24px;letter-spacing:4px}.event-request{font-size:13px}.guide .event-copy strong{color:#a35f6d;word-break:keep-all}.guide .event-link{flex-direction:column;text-align:center;padding:18px}.guide .event-copy{flex-direction:column}.guide .event-cta{background:#a35f6d;color:white;border-radius:8px;padding:10px 20px}
      @media(max-width:600px){.dd-event-banner{margin:0 auto 8px;border-radius:8px}.event-link{padding:10px 12px;gap:9px;justify-content:space-between}.event-copy{flex:1;flex-direction:column;align-items:flex-start;gap:2px}.event-copy strong{font-size:14px}.event-copy small{font-size:11px}.event-cta{font-size:12px}.guide .event-copy{align-items:center}}
    `}</style>
  </aside>;
}
