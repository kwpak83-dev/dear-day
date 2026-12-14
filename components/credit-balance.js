"use client";
import {useEffect,useState} from "react";
import {manuallyRefreshSmartstoreOrders,openSmartstorePurchase} from "../lib/smartstore-config";
import { getSupabaseBrowserClient, sessionFetch } from "../lib/supabase/browser";

export default function CreditBalance({variant="card", onPurchase = openSmartstorePurchase}){
 const [balance,setBalance]=useState(null),[grants,setGrants]=useState([]),[ledger,setLedger]=useState([]),[showHistory,setShowHistory]=useState(false);
 const [purchaseStatus,setPurchaseStatus]=useState("");
 const [checking,setChecking]=useState(false);
 useEffect(()=>{
  let alive=true;
  const load = async()=>{
   try{
    const client=getSupabaseBrowserClient();if(!client)return;
    const {data:{session}}=await client.auth.getSession();if(!session)return;
    const response=await sessionFetch("/api/credits",{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(alive&&response.ok){setBalance(data.balance);setGrants(data.grants||[]);setLedger(data.ledger||[]);}
   }catch{}
  };
  void load();
  const updatePurchase = event => setPurchaseStatus(event.detail);
  window.addEventListener("dearday:smartstore-purchase",updatePurchase);
  window.addEventListener("dearday:smartstore-refresh",load);
  return()=>{alive=false;window.removeEventListener("dearday:smartstore-refresh",load);window.removeEventListener("dearday:smartstore-purchase",updatePurchase);};
 },[]);
 const grantById=new Map(grants.map(g=>[g.id,g]));
 const historyLabel=item=>{
  const grant=grantById.get(item.grant_id);
  if(item.action==="grant"){
   if(grant?.source==="smartstore")return ["🛍","스마트스토어 구매","#507b58","#e8f1e8"];
   if(grant?.source==="promotion")return ["🎁",grant.reason==="리뷰 이벤트"?"리뷰 이벤트 지급":"이벤트 지급","#a35f6d","#f6e7e9"];
   if(grant?.source==="admin")return ["🎟","관리자 지급","#82766d","#f3f0eb"];
  }
  return [""+({spend:"✉",revoke:"↩",expire:"◷",adjust:"↔"}[item.action]||"🎟"),({grant:"이용권 지급",spend:"초대장 발행",revoke:item.refundRecovery?"환불로 인한 회수":"관리자 회수",expire:"이용권 만료",adjust:"이용권 정정"})[item.action]||"이용권 내역","#82766d","#f3f0eb"];
 };
 const historyDate=value=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value)).replace(/-/g,".");
 const total=grants.reduce((sum,g)=>sum+g.quantity,0);
 const value=balance===null?"조회 중":balance+" / "+total+"개";
 if(variant==="menu")return <div className="dd-credit-menu-card" style={{background:"#f4f0eb",borderRadius:9,padding:"10px 12px",marginBottom:6,color:"#493e37"}}>
  <a href="/my-profile#my-credits" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8,padding:"2px 2px 5px",textDecoration:"none",color:"#493e37",fontSize:14}}><span>🎟 이용권</span><strong>{value}</strong></a>
  <div className="dd-credit-menu-description" style={{fontSize:11,color:"#81766d",textAlign:"center",lineHeight:1.5,margin:"3px 0 8px",wordBreak:"keep-all"}}>이용권 1개로 초대장 1개를 발행할 수 있어요.</div>
  <button className="dd-credit-menu-purchase" type="button" onClick={openSmartstorePurchase} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,width:"100%",minHeight:36,boxSizing:"border-box",padding:"7px 8px",border:"1px solid "+(balance===0?"#594B40":"#D8C9BC"),borderRadius:8,background:balance===0?"#594B40":"#fff",color:balance===0?"#fff":"#594B40",fontFamily:"inherit",fontSize:13,fontWeight:600,cursor:"pointer"}}><img src="/naver-smartstore-icon.svg" alt="" width="32" height="18" style={{width:32,height:18,objectFit:"contain",flexShrink:0}}/>이용권 구매<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M13 5h6v6m0-6-9 9M19 13v6H5V5h6"/></svg></button>
 </div>;
 return <section id="my-credits" aria-label="내 이용권" style={{background:"#fff",border:"1px solid #e7e1da",borderRadius:14,padding:"20px 22px",margin:"0 0 26px",boxShadow:"0 5px 22px rgba(40,30,20,.035)"}}>
  <div style={{display:"flex",alignItems:"center",gap:8,fontSize:16,fontWeight:700,color:"#574438"}}><span aria-hidden="true">🎟</span> 내 이용권</div>
  <div style={{display:"flex",alignItems:"baseline",flexWrap:"wrap",gap:12,margin:"15px 0 12px"}}>
   <strong style={{fontSize:"clamp(28px,4vw,38px)",fontWeight:600,letterSpacing:"-.03em",color:"#3d3029",fontVariantNumeric:"tabular-nums"}}>{value}</strong>
   {balance!==null&&<span style={{fontSize:13,color:"#8b8178"}}>발행 가능 {balance}회</span>}
  </div>
  <div style={{fontSize:12,color:"#92877f",marginBottom:12}}>사용 가능 / 누적 지급 수량 · 만료·회수·환불 잠금 상태의 이용권은 사용 가능 수량에서 제외</div>
  {grants.some(grant=>grant.refundLocked)&&<p role="status">환불 처리 중인 이용권은 잠시 사용할 수 없어요.</p>}
  {purchaseStatus && <div style={{color:"#574438",background:"#f4f0eb",padding:"10px 12px",borderRadius:8,marginBottom:10}}>
   <p role="status">{purchaseStatus==="confirmed"?"이용권 지급이 완료되었어요.":purchaseStatus==="opened"?"스마트스토어에서 결제한 뒤 이 탭으로 돌아와 주세요.":purchaseStatus==="held"?"주문 확인이 필요합니다. 고객센터에 문의해 주세요.":purchaseStatus==="waiting"?"주문 확인에 시간이 걸리고 있습니다. 잠시 후 구매내역을 확인해 주세요.":purchaseStatus==="session_expired"?"다시 로그인한 뒤 구매내역을 확인해 주세요.":purchaseStatus==="retrying"?"결제 정보가 확인되는 데 시간이 걸릴 수 있습니다.":"주문 확인 중입니다. 초대장은 계속 편집할 수 있어요."}</p>
   {purchaseStatus!=="confirmed"&&<button type="button" disabled={checking} onClick={async()=>{
    setChecking(true);
    try {await manuallyRefreshSmartstoreOrders();}finally{setChecking(false);}
   }}>{checking?"확인 중…":"이용권 내역 새로고침"}</button>}
   {["waiting","held"].includes(purchaseStatus)&&<p>시간이 지나도 반영되지 않으면 <a href="/my-inquiries" target="_blank" rel="noopener noreferrer">고객 문의</a>로 알려주세요.</p>}
  </div>}
  {variant==="editor"?(<button className="dd-credit-editor-purchase" type="button" onClick={onPurchase} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,width:"100%",minHeight:36,boxSizing:"border-box",padding:"7px 8px",border:"1px solid "+(balance===0?"#594B40":"#D8C9BC"),borderRadius:8,background:balance===0?"#594B40":"#fff",color:balance===0?"#fff":"#594B40",fontFamily:"inherit",fontSize:13,fontWeight:600,cursor:"pointer"}}><img src="/naver-smartstore-icon.svg" alt="" width="32" height="18" style={{width:32,height:18,objectFit:"contain",flexShrink:0}}/>이용권 구매<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M13 5h6v6m0-6-9 9M19 13v6H5V5h6"/></svg></button>):<>
  <button type="button" onClick={()=>setShowHistory(v=>!v)} aria-expanded={showHistory} style={{display:"flex",width:"100%",alignItems:"center",justifyContent:"space-between",padding:"12px 0 0",border:0,borderTop:"1px solid #eee9e4",background:"transparent",color:"#5c4b40",fontSize:13,cursor:"pointer"}}>
   <span>이용권 지급·사용·회수 내역 확인</span><span aria-hidden="true">{showHistory?"⌃":"›"}</span>
  </button>
  {showHistory&&<div style={{marginTop:12,maxHeight:360,overflowY:"auto"}}>{ledger.length===0?<p style={{fontSize:13}}>이용권 내역이 없습니다.</p>:ledger.map(item=>{
   const [icon,label,color,background]=historyLabel(item);
   return <div key={item.id} style={{padding:"10px 0",borderBottom:"1px solid #f0ece8",display:"flex",alignItems:"center",gap:10}}>
    <span aria-hidden="true" style={{width:34,height:34,flexShrink:0,display:"grid",placeItems:"center",borderRadius:8,background,color,fontSize:17}}>{icon}</span>
    <div style={{flex:1,minWidth:0}}><div style={{fontSize:13,fontWeight:600,color:"#59483a",wordBreak:"keep-all"}}>{label}</div><div style={{fontSize:11,color:"#8b8178",marginTop:3}}>{historyDate(item.created_at)}</div></div>
    <strong style={{fontSize:14,whiteSpace:"nowrap",color:item.amount>0?"#507b58":"#59483a"}}>{item.amount>0?"+":""}{item.amount}개</strong>
   </div>;
  })}</div>}
  <button type="button" onClick={openSmartstorePurchase} style={{marginTop:16,width:"100%",minHeight:60,padding:"11px 14px",display:"flex",alignItems:"center",justifyContent:"center",gap:12,borderRadius:12,border:"1px solid #c7c7c7",background:"#fff",color:"#292929",fontSize:14,fontWeight:700,boxShadow:"0 5px 12px rgba(0,0,0,.12),0 1px 3px rgba(0,0,0,.06)",cursor:"pointer"}}><img src="/naver-smartstore-icon.svg" alt="" width="37" height="19" style={{width:37,height:19,objectFit:"contain",flexShrink:0}}/><span style={{display:"flex",flexDirection:"column",alignItems:"flex-start",gap:3,textAlign:"left"}}><span style={{fontSize:"clamp(10px,2.9vw,12px)",letterSpacing:"-.045em",whiteSpace:"nowrap"}}>스마트스토어에서 이용권 구매하기</span></span><span aria-hidden="true" style={{marginLeft:"auto",color:"#999",fontSize:19}}>›</span></button>
  </>}
 </section>;
}
