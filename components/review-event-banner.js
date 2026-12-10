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
        const session = userId ? (await client?.auth.getSession())?.data.session : null;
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
  return <aside aria-label="리뷰 이벤트" style={{margin:"12px auto 18px",maxWidth:1100,padding:"14px 20px",
    background:"#f8efeb",color:"#58443d",borderRadius:12,display:"flex",flexWrap:"wrap",gap:12,alignItems:"center",justifyContent:"space-between"}}>
    <div><strong>{event.settings.banner_text}</strong><br/>
      <small>{event.settings.starts_on} ~ {event.settings.ends_on} · 확인 후 이용권 {event.settings.reward_quantity}개</small>
    </div>
    <a href="/review-event">참여 및 내역 확인 →</a>
  </aside>;
}
