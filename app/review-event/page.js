"use client";
import {useEffect,useRef,useState} from "react";
import {ReviewGift} from "../../components/review-event-banner";
import MyPageLayout from "../../components/my-page-layout";
import {inquiryRequest} from "../../lib/inquiry-browser";
import {prepareInquiryPhoto} from "../../lib/prepare-inquiry-photo";

const endpoint="/api/smartstore/reviews";
const labels={pending:"확인 대기",granted:"지급 완료",rejected:"반려"};
const states={publish:"초대장 발행 필요",confirm:"구매확정 필요",eligible:"리뷰 이벤트 신청 가능",submitted:"리뷰 이벤트 신청 완료",limit:"참여 한도 초과",unknown:"구매 상태 확인 필요"};
const checkFailed="구매 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
const limited="리뷰 이벤트 신청이 제한된 주문입니다.";
const date=v=>v?new Date(v).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"}):"—";
export default function ReviewEventPage(){
 const [data,setData]=useState(null),[order,setOrder]=useState(""),[message,setMessage]=useState(""),[login,setLogin]=useState(false),[busy,setBusy]=useState(false),[file,setFile]=useState(null),[preview,setPreview]=useState(""),[proof,setProof]=useState(null),[error,setError]=useState(false);
 const checking=useRef(false);
 const [check,setCheck]=useState("");
 const [deadlines,setDeadlines]=useState({});
 const [now,setNow]=useState(Date.now);
 const until=deadlines[order]||0;
 const seconds=Math.max(0,Math.ceil((until-now)/1000));
 useEffect(()=>{
   if(!seconds)return;
   const timer=setTimeout(()=>setNow(Date.now()),Math.max(1,until-Date.now()-(seconds-1)*1000));
   return ()=>clearTimeout(timer);
 },[until,seconds,now]);
 function syncWait(id,ms){
   if(!Number.isFinite(ms))return;
   const time=Date.now();
   setNow(time);
   setDeadlines(prev=>({...prev,[id]:time+ms}));
 }
 async function load(){
   const next=await inquiryRequest(endpoint);
   const time=Date.now();
   const waits={};
   for(const item of [...(next.options||[]),...(next.orders||[])]){
     if(item.retryAfterMs>0)waits[item.product_order_id]=time+item.retryAfterMs;
   }
   setNow(time);setDeadlines(waits);
   setData(next);setLogin(false);return next;
 }
 useEffect(()=>{void load().catch(e=>{setLogin(e.status===401);setError(true);setMessage(e.message);});},[]);
 useEffect(()=>{if(!file){setPreview("");return;}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
 async function run(work){setBusy(true);setMessage("");setError(false);try{await work();}catch(e){setLogin(e.status===401);setError(true);setMessage(e.message);}finally{setBusy(false);}}
 const eligible=new Set((data?.options||[]).map(x=>x.product_order_id));
 const purchases=[...new Map([...(data?.options||[]).map(o=>({...o,state:"eligible"})),...(data?.orders||[])].map(x=>[x.product_order_id,x])).values()]
   .sort((a,b)=>Date.parse(b.paid_at)-Date.parse(a.paid_at));
 const selected=purchases.find(x=>x.product_order_id===order);
 const status=selected?.state || "unknown";
 const canRefresh=["unknown","confirm","eligible"].includes(status);
 const canApply=eligible.has(order)&&status==="eligible"&&check!=="failed"&&check!=="loading";
 async function refresh(){
   if(!selected || !canRefresh || busy || checking.current || until>Date.now())return;
   checking.current=true;
   setBusy(true);setCheck("loading");setMessage("");setError(false);
   try{
     let result;
     try{result=await inquiryRequest(endpoint+"?refresh&order="+encodeURIComponent(order),{method:"POST"});}
     catch(e){
       syncWait(order,e.retryAfterMs);
       if(e.status===429 && Number.isFinite(e.retryAfterMs)){setCheck("done");return;}
       if(e.status!==409)throw e;
     }
     syncWait(order,result?.retryAfterMs);
     const next=await load();
     const present=next.orders.some(x=>x.product_order_id===order)||next.options.some(x=>x.product_order_id===order);
     if(!next.open||!present){
       setOrder("");setFile(null);setCheck(next.open?"restricted":"");
     }else if(!result || (!result.eligible && next.options.some(x=>x.product_order_id===order))){
       setCheck("failed");
     }else setCheck("done");
   }catch(e){setLogin(e.status===401);setCheck("failed");}
   finally{checking.current=false;setBusy(false);}
 }
 async function submit(e){e.preventDefault();if(!file||!canApply||busy)return;await run(async()=>{const bytes=await prepareInquiryPhoto(file);await inquiryRequest(endpoint+"?order="+encodeURIComponent(order),{method:"POST",body:bytes});setFile(null);setOrder("");setCheck("");setMessage("리뷰 신청을 접수했어요. 확인 후 이용권을 지급해 드릴게요.");await load();});}
 return <MyPageLayout current="review-event"><div className="dd-review">
 <nav className="rv-nav"><a href="/">← 홈으로 돌아가기</a><a href="/my-profile#my-credits">내 이용권 →</a></nav>
 <section className="rv-hero"><div className="rv-hero-copy"><span className="rv-kicker">OPENING EVENT</span><h1>디어데이 오픈 기념</h1>{data?.open?<><strong>이용권 {data.settings.reward_quantity}개 더 드려요!</strong><p>네이버 스마트스토어 포토리뷰 작성 후 이벤트에 참여해 주세요.</p><span className="rv-period">{data.settings.starts_on} ~ {data.settings.ends_on} (한국시간)</span></>:<p>디어데이 리뷰 이벤트</p>}</div><div className="rv-gift"><ReviewGift/></div></section>
 {message&&<div className={"rv-notice "+(error?"rv-error":"")} role="status">{message}</div>}
 {login&&<a className="rv-primary" href="/?login=required&returnUrl=%2Freview-event">로그인하고 참여하기</a>}
 {!data&&!message&&<p role="status">이벤트 정보를 불러오는 중이에요.</p>}
 {data?.open&&<>
 <section className="rv-review-request"><div className="rv-stars" aria-hidden="true">★ ★ ★ ★ ★</div><h2>디어데이가 마음에 드셨나요?</h2><p>만족하셨다면 별점 5개와 정성스러운 후기를 남겨주세요!</p></section>
 <section className="rv-card"><h2>이벤트 참여 방법</h2><ol className="rv-steps">{["구매확정","초대장 발행","포토리뷰 작성·캡처","이벤트 신청"].map((s,i)=><li key={s}><span aria-hidden="true">{["🛍","✉","📷","🎁"][i]}</span><small>STEP {i+1}</small>{s}</li>)}</ol><p className="rv-step-note">심사 완료 후 이용권을 추가로 드려요!</p><div className="rv-usage"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8H8.5a2.5 2.5 0 1 1 2.5-2.5L12 8Zm0 0h3.5A2.5 2.5 0 1 0 13 5.5L12 8Z"/></svg><span>추가로 받은 이용권으로 <b>돌잔치, 생일, 모임·행사, 부모님 칠순</b> 등 또 다른 소중한 날을 준비해 보세요!</span></div></section>
 <section className="rv-card"><h2>리뷰 이벤트 신청</h2>
 {check==="restricted"&&<p className="rv-notice" role="status">{limited}</p>}
 {purchases.length===0?<div className="rv-empty">현재 신청할 수 있는 구매 내역이 없어요.<br/>이미 신청한 주문은 아래 신청 내역에서 확인해 주세요.</div>:<form onSubmit={submit}>
 <label className="rv-label" htmlFor="rv-order">01. 구매 내역 선택</label><select id="rv-order" value={order} disabled={busy} onChange={e=>{setNow(Date.now());setOrder(e.target.value);setFile(null);setCheck("");setMessage("");setError(false);}}><option value="">구매 내역을 선택해 주세요</option>{purchases.map(x=><option key={x.product_order_id} value={x.product_order_id}>{states[x.state]||states.unknown} · #{x.product_order_id.slice(-6)}</option>)}</select>
 {selected&&<div className="rv-order" aria-live="polite" aria-busy={check==="loading"}>
   <div><b>{selected.snapshot?.name}</b><p>{date(selected.paid_at)} · {selected.product_order_id}</p>
     <span className={"rv-badge "+(canApply?"rv-ok":"")}>{check==="failed"?states.unknown:states[status]}</span>
   </div>
   {check==="failed"?<p className="rv-result rv-error" role="alert">{checkFailed}</p>:
    check!=="loading"&&<div className="rv-result">
      {status==="confirm"&&<>
        <h3>구매확정이 필요해요.</h3>
        <ul><li>✓ 이용권 구매 완료</li><li>✓ 초대장 발행 완료</li><li>○ 스마트스토어 구매확정 대기</li></ul>
        <p>네이버 스마트스토어에서 구매확정을 완료하신 후 구매 상태를 다시 확인해 주세요.</p>
        <a className="rv-secondary" href="https://order.pay.naver.com/home" target="_blank" rel="noopener noreferrer">네이버 주문 내역 바로가기 ↗</a>
      </>}
      {status==="publish"&&<><h3>초대장 발행이 필요해요.</h3>
        <p>구매하신 이용권으로 초대장을 먼저 발행해 주세요.</p>
        <a className="rv-secondary" href="/my-invitations">내 초대장 제작내역 바로가기 →</a></>}
      {canApply&&<h3>리뷰 이벤트에 참여하실 수 있어요!</h3>}
      {status==="submitted"&&<p>하단 내 신청 내역에서 확인해 주세요.</p>}
      {status==="limit"&&<p>리뷰 이벤트 참여 가능 횟수를 모두 사용하셨어요.</p>}
      {status==="unknown"&&<p>구매 상태를 확인해 주세요.</p>}
    </div>}
   {canRefresh&&<button type="button" className="rv-secondary rv-check" disabled={busy||seconds>0} onClick={refresh}>
     {check==="loading"?<><span className="rv-spinner" aria-hidden="true"/>구매 상태 확인 중...</>:seconds>0?"구매 상태 다시 확인 ("+seconds+"초)":check||until?"구매 상태 다시 확인":"구매 상태 확인"}
   </button>}
 </div>}
 {canApply&&<><label className="rv-label" htmlFor="rv-file">02. 리뷰 캡처 첨부</label><div className="rv-upload">{!preview&&<span className="rv-upload-icon" aria-hidden="true">＋</span>}{preview&&<img src={preview} alt="첨부 이미지 미리보기"/>}<input key={file?"selected":"empty"} id="rv-file" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)setFile(f);}}/><label className="rv-secondary" htmlFor="rv-file">{file?"이미지 교체":"이미지 첨부하기"}</label>{file&&<><span className="rv-filename">{file.name}</span><button type="button" className="rv-secondary" disabled={busy} onClick={()=>setFile(null)}>삭제</button></>}<p className="rv-muted">JPG, PNG, WebP · 5MB 이하</p></div><p className="rv-muted">다른 사람의 사진, 전화번호, 주소 등 불필요한 개인정보는 가려 주세요.</p><button className="rv-primary" type="submit" disabled={busy||!file}>{busy?"처리 중…":"리뷰 이벤트 신청하기"}</button></>}
 </form>}</section></>}
 {data&&!data.open&&<section className="rv-card">{data.ended?"리뷰 이벤트 참여 기간이 종료되었어요.":"현재 신규 신청을 받지 않아요."}</section>}
 {data&&<section className="rv-card"><h2>내 신청 내역</h2>{!data.applications.length&&<p className="rv-empty">아직 신청 내역이 없어요.</p>}{data.applications.map(item=>{const current=item.evidence.find(x=>x.id===item.evidence_key&&!x.deleted_at);return <article className="rv-history" key={item.id}><div className="rv-history-top"><span>{date(item.submitted_at)} 신청</span><span className={"rv-badge "+(item.status==="granted"&&!item.revoked_at?"rv-ok":"")}>{item.revoked_at?"지급 후 회수":labels[item.status]}</span></div><h3>{item.order.snapshot.name}</h3><p className="rv-muted">상품주문번호 {item.product_order_id}</p>{item.status==="granted"&&<p className="rv-reward">이용권 {item.reward_quantity}개 · 만료 {date(item.reward?.expires_at)}</p>}{item.rejection_reason&&<p>반려 사유: {item.rejection_reason}</p>}{item.status==="rejected"&&eligible.has(item.product_order_id)&&<p>다시 신청할 수 있어요.</p>}{current&&<button type="button" className="rv-secondary" disabled={busy} onClick={()=>run(async()=>{const result=await inquiryRequest(endpoint+"?evidence="+current.id);setProof(result.url);})}>첨부 이미지 보기</button>}</article>;})}</section>}
 <div className="rv-bottom"><a className="rv-primary" href="/my-profile#my-credits">내 이용권 확인하기</a><a className="rv-secondary" href="/">홈으로 돌아가기</a></div>
 {proof&&<div className="rv-overlay" role="dialog" aria-modal="true" aria-label="제출한 리뷰 증빙" onClick={()=>setProof(null)} onKeyDown={e=>{if(e.key==="Escape")setProof(null);}}><div className="rv-modal" onClick={e=>e.stopPropagation()}><button autoFocus className="rv-secondary" onClick={()=>setProof(null)}>닫기 ×</button><img src={proof} alt="제출한 리뷰 증빙"/></div></div>}
 <style jsx>{`
 .dd-review{max-width:780px;margin:0 auto;padding:12px 0 40px;color:#51416c;font-size:15px;line-height:1.65;min-width:0;word-break:keep-all}
 .dd-review *{box-sizing:border-box}.dd-review h1,.dd-review h2,.dd-review h3{font-family:inherit;letter-spacing:-.035em;line-height:1.4;margin:0;color:#423254;font-weight:700}.dd-review p{margin:8px 0}.rv-nav,.rv-bottom,.rv-history-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.rv-nav{margin-bottom:16px}.rv-nav a{color:#51416c;font-size:14px;font-weight:600;text-decoration:none;padding:8px 0}.rv-hero{background:linear-gradient(135deg,#f6e9e5,#f8f3eb);border:1px solid #eadbd3;border-radius:18px;padding:32px 16px;text-align:center;margin-bottom:18px}.rv-kicker{font-size:12px;letter-spacing:.18em;color:#7954b0;font-weight:700}.rv-hero h1{font-size:clamp(21px,4vw,29px);margin:10px 0}.rv-hero strong{font-size:clamp(22px,4vw,32px);color:#7954b0}.rv-hero p{font-size:13px;color:#75665e}.rv-card{background:white;border:1px solid #e8e0f0;border-radius:14px;padding:22px;margin:16px 0;box-shadow:0 4px 18px #42325408}.rv-card h2{font-size:20px;margin-bottom:16px}.rv-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:0;list-style:none;margin:0 0 14px}.rv-steps li{display:flex;flex-direction:column;align-items:center;text-align:center;font-size:13px;gap:7px}.rv-steps span{display:grid;place-items:center;width:32px;height:32px;background:#ede7fa;border-radius:50%;font-weight:700}.rv-muted{font-size:13px;color:#756960;overflow-wrap:anywhere}.rv-label{display:block;font-weight:700;margin:18px 0 8px}.dd-review select{display:block;width:100%;min-height:48px;border:1px solid #d8cce9;border-radius:9px;padding:10px;background:#fff;color:#423254;font:inherit}.rv-order{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#f8f5fc;padding:14px;border-radius:10px;margin-top:12px}.rv-order p{font-size:12px;overflow-wrap:anywhere}.rv-badge{display:inline-block;background:#f4e8dc;color:#805b36;border-radius:20px;padding:3px 10px;font-size:12px;font-weight:700}.rv-ok{background:#e5eee6;color:#42634b}.rv-upload{position:relative;border:1px dashed #c5b2e3;border-radius:12px;padding:20px;text-align:center;background:#faf8fe;display:flex;flex-direction:column;align-items:center;gap:10px}.rv-upload input{position:absolute;width:1px;height:1px;opacity:0}.rv-upload input:focus-visible+label{outline:2px solid #7954b0;outline-offset:3px}.rv-upload img{max-width:100%;max-height:240px;object-fit:contain}.rv-filename{font-size:13px;overflow-wrap:anywhere;max-width:100%}.rv-primary,.rv-secondary{display:inline-flex;align-items:center;justify-content:center;min-height:44px;border-radius:9px;padding:10px 16px;font:inherit;font-weight:700;text-decoration:none;cursor:pointer;text-align:center}.rv-primary{background:#7954b0;color:white;border:1px solid #7954b0;width:100%;margin-top:12px}.rv-secondary{background:white;color:#51416c;border:1px solid #d8cce9}.dd-review button:disabled{background:#eeeae6;color:#8b817a;border-color:#e0dad4;cursor:not-allowed}.rv-empty,.rv-notice{padding:16px;border-radius:10px;background:#f5f1eb;font-size:14px}.rv-error{background:#f9e8e5;color:#8b3838}.rv-history{border:1px solid #e8e0f0;border-radius:10px;padding:16px;margin-top:12px}.rv-history-top{font-size:13px;margin-bottom:10px}.rv-history h3{font-size:16px}.rv-reward{font-weight:700;color:#7954b0}.rv-bottom>*{flex:1;margin:0}.rv-overlay{position:fixed;inset:0;background:#0009;z-index:9999;display:grid;place-items:center;padding:16px}.rv-modal{background:white;padding:16px;border-radius:12px;max-width:720px;width:100%;max-height:90dvh;overflow:auto;text-align:right}.rv-modal img{display:block;max-width:100%;max-height:72dvh;margin:12px auto 0;object-fit:contain}@media(max-width:480px){.rv-card{padding:16px}.rv-steps{grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.rv-bottom{flex-direction:column}.rv-bottom>*{width:100%}.rv-order .rv-secondary{width:100%}}
 .rv-gift{font-size:42px;margin:10px auto 0}.rv-hero{padding:26px 16px;background:linear-gradient(135deg,#f3e5df,#fbf5ed)}.rv-steps span{width:46px;height:46px;font-size:22px;color:#7954b0}.rv-steps small{font-size:10px;color:#7954b0;letter-spacing:.08em}.rv-reward{background:#f5f0fc;padding:12px;border-radius:8px}.rv-upload-icon{font-size:30px;color:#7954b0;line-height:1}.rv-history{padding:18px}.rv-card{box-shadow:0 4px 18px #4232540a}@media(max-width:480px){.rv-steps{grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.rv-steps li{font-size:11px;word-break:keep-all}.rv-steps span{width:38px;height:38px;font-size:19px}.rv-bottom{flex-direction:row;flex-wrap:nowrap;gap:8px}.rv-bottom>*{width:auto;font-size:13px;padding:10px 6px}}
 .rv-hero{display:flex;align-items:center;gap:12px;text-align:left;padding:18px 20px;background:linear-gradient(110deg,#ede7fa,#e3d7f7);border-color:#e3d7f7}.rv-hero-copy{flex:1;min-width:0}.rv-kicker,.rv-period{display:inline-block;background:white;color:#7954b0;border-radius:999px;padding:3px 11px;font-size:11px;letter-spacing:0}.rv-hero h1{font-size:18px;margin:5px 0 2px}.rv-hero strong{font-size:clamp(20px,4vw,28px);line-height:1.3;color:#67429d}.rv-hero p{margin:4px 0;font-size:12px;color:#51416c}.rv-gift{width:125px;height:110px;flex-shrink:0;margin:0}.rv-step-note{text-align:center;background:#f5f0fc;color:#67429d;border-radius:8px;padding:9px;font-size:13px}.rv-primary{border-radius:12px}.rv-upload{border-color:#c5b2e3;background:#faf8fe}@media(max-width:480px){.rv-hero{padding:12px;gap:6px}.rv-gift{width:86px;height:80px}.rv-hero h1{font-size:15px}.rv-period{font-size:10px;padding:3px 7px}.rv-hero strong{font-size:20px}}
 .rv-review-request{background:#faf7ff;border:1px solid #e8e0f0;border-radius:12px;padding:14px 12px;text-align:center;margin:12px 0;color:#51416c}.rv-review-request h2{font-size:17px}.rv-stars{color:#b88a32;font-size:24px;line-height:1.3;margin-bottom:5px}.rv-review-request p{font-size:14px;margin:5px 0}.rv-review-request small{display:block;color:#7954b0;font-size:12px;line-height:1.5}
 .rv-result{width:100%;border-top:1px solid #e6ddf0;padding-top:13px}.rv-result h3{font-size:18px}.rv-order .rv-result p,.rv-order p.rv-result{font-size:15px;line-height:1.6}.rv-result ul{list-style:none;padding:0;margin:12px 0;color:#327157;font-weight:600}.rv-result li:last-child{color:#805b36}.rv-result a,.rv-order .rv-check{width:100%}
 .dd-review .rv-check:disabled{background:#eeeef0;border-color:#dddde1;color:#595961;cursor:not-allowed}.rv-result a{margin-top:5px}.rv-order .rv-check{background:#69419e;color:white;border-color:#69419e;gap:8px}.rv-spinner{border:2px solid #ded5e9;border-top-color:#69419e;width:18px;height:18px;border-radius:50%;animation:rv-spin .8s linear infinite}@keyframes rv-spin{to{transform:rotate(360deg)}}
 .rv-usage{display:flex;align-items:flex-start;gap:8px;background:#f8f5fd;border:1px solid #ede7fa;border-radius:8px;padding:10px 12px;color:#67429d;font-size:13px;line-height:1.5}.rv-usage svg{flex-shrink:0;margin-top:1px}
 `}</style></div></MyPageLayout>;
}
