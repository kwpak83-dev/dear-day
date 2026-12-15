"use client";

import { useEffect, useState } from "react";
import AdminDesignNav from "../admin-design-nav";
import { inquiryRequest } from "../../../lib/inquiry-browser";

const endpoint = "/api/admin/review-events";
const labels = {
  pending:"심사 대기",granted:"지급 완료",rejected:"반려",revoked:"회수 완료",already_revoked:"이미 회수됨",
  already_processed:"이미 처리됨",stale:"증빙 변경됨",missing:"신청 없음",self_review:"본인 신청은 처리할 수 없음",
  ineligible:"구매확정·발행·환불 상태 재확인 필요",missing_evidence:"현재 증빙 삭제됨",used_reward:"사용 또는 조정된 보상 · 관리자 확인 필요",
  refund_unverified:"전액 환불 미확인",capacity:"API 호출 한도 도달",failed:"처리 실패 · 새로고침 후 재시도",
};
const intFields = [["reward_quantity","지급 이용권 수량"],["member_limit","회원당 구매 건수 한도"],["validity_days","지급일 기준 유효 일수"]];
const date = value => value ? new Date(value).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}) : "—";

export default function ReviewEventsAdmin() {
  const [data,setData] = useState(null);
  const [settings,setSettings] = useState(null);
  const [customValidity,setCustomValidity]=useState(false);
  const [status,setStatus] = useState("pending");
  const [page,setPage] = useState(0);
  const [selected,setSelected] = useState([]);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [results,setResults] = useState([]);
  const [proof,setProof] = useState(null);
  const [detail,setDetail]=useState(null);
  const [individualVerified,setIndividualVerified]=useState(false);
  const [verified,setVerified] = useState(false);

  async function load(useSettings=false) {
    const next=await inquiryRequest(endpoint+"?"+new URLSearchParams({status,page:String(page)}));
    setData(next);
    if(useSettings || !settings) setSettings(next.settings);
  }

  useEffect(()=>{
    setSelected([]);
    setVerified(false);
    setProof(null);setDetail(null);setIndividualVerified(false);
    let alive=true;
    inquiryRequest(endpoint+"?"+new URLSearchParams({status,page:String(page)})).then(next=>{
      if(alive){setData(next);setSettings(current=>current??next.settings);}
    }).catch(error=>{if(alive)setMessage(error.message);});
    return ()=>{alive=false;};
  },[status,page]);

  async function run(work) {
    setBusy(true);
    setMessage("");
    try {await work();}
    catch(error){setMessage(error.message);}
    finally{setBusy(false);}
  }
  const post = payload => inquiryRequest(endpoint,{method:"POST",body:JSON.stringify(payload)});
  const update = (key,value) => setSettings(current=>({...current,[key]:value}));
  const select = id => {
    setVerified(false);
    setSelected(current=>current.includes(id)?current.filter(item=>item!==id):[...current,id]);
  };
  const eligible = status==="pending" ? (data?.applications??[]).filter(item=>
    item.evidence.some(image=>image.id===item.evidence_key&&!image.deleted_at)) : [];
  const chosen = eligible.filter(item=>selected.includes(item.id));

  function decide(action,applications,confirmed=verified) {
    if(action==="grant"&&!confirmed) return;
    const reason = action==="reject" ? window.prompt("반려 사유를 입력해 주세요.") : null;
    if(action==="reject"&&!reason?.trim()) return;
    if(action==="revoke"&&!window.confirm("공식 주문 상세에서 전액 환불을 재확인하고 미사용 보상을 회수할까요?")) return;
    return run(async()=>{
      const ids = new Map(applications.map(item=>[item.id,item.product_order_id]));
      const result = await post({action,reason,reviewVerified:confirmed,
        targets:applications.map(item=>({id:item.id,revision:item.evidence_key}))});
      setResults(result.results.map(item=>({...item,order:ids.get(item.id)})));
      setSelected([]);
      setVerified(false);
      await load();
      if(result.results.every(item=>["granted","rejected","revoked"].includes(item.status))){setDetail(null);setProof(null);setIndividualVerified(false);}
    });
  }

  return <main className="re-admin">
    <h1>리뷰 이벤트 관리</h1>
    <AdminDesignNav current="reviews" />
    {(message||busy)&&<p className="re-notice" role="status">{busy?"처리 중…":message}</p>}
    {data&&<div className="re-stats">{[["전체 신청",data.counts.pending+data.counts.granted+data.counts.rejected],["심사 대기",data.counts.pending],["지급 완료",data.counts.granted],["반려",data.counts.rejected]].map(([label,n])=><div key={label}><small>{label}</small><strong>{n}건</strong></div>)}</div>}
    {settings&&<section>
      <h2>이벤트 설정</h2>
      <form onSubmit={event=>{event.preventDefault();void run(async()=>{
        await post({action:"settings",settings});
        await load(true);
        setMessage("이벤트 설정을 저장했습니다.");
      });}} className="re-settings">
        <label><input type="checkbox" checked={settings.enabled} onChange={event=>update("enabled",event.target.checked)} /> 이벤트 활성화</label>
        <label><input type="checkbox" checked={settings.home_banner} onChange={event=>update("home_banner",event.target.checked)} /> 메인 배너 노출</label>
        <label>배너 문구 <input maxLength={120} required value={settings.banner_text} onChange={event=>update("banner_text",event.target.value)}/></label>
        {[["starts_on","시작일"],["ends_on","종료일"]].map(([key,label])=>
          <label key={key}>{label} (KST) <input type="date" required={settings.enabled} value={settings[key]??""}
            onChange={event=>update(key,event.target.value||null)} /></label>)}
        {intFields.map(([key,label])=>
          key==="validity_days"?<label key={key}>지급일 기준 유효기간 <select style={{display:"block",width:"100%",marginTop:5}} required={settings.enabled} value={customValidity||(settings[key]!=null&&![30,90,180,365,730,1095,1825].includes(Number(settings[key])))?"custom":settings[key]??""} onChange={event=>{const value=event.target.value;setCustomValidity(value==="custom");if(value!=="custom")update(key,value===""?null:Number(value));}}>
            <option value="" disabled>유효기간 선택</option>
            {[[30,"1개월"],[90,"3개월"],[180,"6개월"],[365,"1년"],[730,"2년"],[1095,"3년"],[1825,"5년"]].map(([days,name])=><option key={days} value={days}>{name} ({days.toLocaleString()}일)</option>)}
            <option value="custom">직접 입력</option>
          </select>
          {(customValidity||(settings[key]!=null&&![30,90,180,365,730,1095,1825].includes(Number(settings[key]))))&&<input aria-label="유효 일수 직접 입력" placeholder="유효 일수 입력" type="number" min="1" max="10000" step="1" required value={settings[key]??""} onChange={event=>update(key,event.target.value===""?null:Number(event.target.value))}/>}
          </label>:
          <label key={key}>{label} <input type="number" min="1" max="10000" required={settings.enabled||key==="reward_quantity"}
            value={settings[key]??""} onChange={event=>update(key,event.target.value===""?null:Number(event.target.value))} /></label>)}
        <button className="re-primary" disabled={busy}>설정 저장</button>
      </form>
    </section>}
    {data&&<section>
      <h2>신청 내역</h2>
      <div className="re-tabs">{["pending","granted","rejected"].map(key=><button key={key} disabled={busy} className={status===key?"re-primary":""} onClick={()=>{setStatus(key);setPage(0);}}>{labels[key]} {data.counts[key]}건</button>)}</div>
      <label>신청 상태 <select disabled={busy} value={status} onChange={event=>{setStatus(event.target.value);setPage(0);}}>
        {["pending","granted","rejected"].map(key=><option key={key} value={key}>{labels[key]}</option>)}
      </select></label>{" "}
      <button type="button" disabled={busy||page===0} onClick={()=>setPage(page-1)}>이전</button>{" "}
      <button type="button" disabled={busy||(page+1)*10>=data.counts[status]} onClick={()=>setPage(page+1)}>다음</button>
      {status==="pending" && <div className="re-batch">
        <label><input type="checkbox" checked={verified} onChange={event=>setVerified(event.target.checked)} /> 판매자센터에서 지급 대상 신청의 실제 리뷰 작성과 주문 일치를 확인했습니다.</label>{" "}
        <button type="button" disabled={busy||!verified||!chosen.length} onClick={()=>void decide("grant",chosen)}>
          선택 {chosen.length}건 · 이용권 {chosen.reduce((sum,item)=>sum+item.reward_quantity,0)}개 일괄 지급
        </button>
      </div>}
      {results.length>0&&<section aria-label="처리 결과">
        <strong>성공 {results.filter(item=>["granted","rejected","revoked"].includes(item.status)).length}건 ·
          실패 {results.filter(item=>["failed","capacity","ineligible","refund_unverified","missing_evidence"].includes(item.status)).length}건 ·
          제외 {results.filter(item=>!["granted","rejected","revoked","failed","capacity","ineligible","refund_unverified","missing_evidence"].includes(item.status)).length}건</strong>
        <ul>{results.map(item=><li key={item.id}>{item.order} · {labels[item.status]||item.status}</li>)}</ul>
      </section>}
      {!data.applications.length&&<p>신청이 없습니다.</p>}
      {data.applications.length>0&&<div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"left"}}>
        <thead><tr>
          {status==="pending"&&<th><input aria-label="현재 목록 전체 선택" type="checkbox" disabled={!eligible.length||busy}
            checked={eligible.length>0&&chosen.length===eligible.length}
            onChange={event=>{setVerified(false);setSelected(event.target.checked?eligible.map(item=>item.id):[]);}} /></th>}
          <th>회원 및 신청</th><th>구매</th><th>증빙</th><th>지급 및 처리</th>
        </tr></thead>
        <tbody>{data.applications.map(item=>{
          const canGrant=eligible.some(candidate=>candidate.id===item.id);
          return <tr key={item.id}>
            {status==="pending"&&<td><input aria-label={item.product_order_id+" 선택"} type="checkbox"
              disabled={busy||!canGrant} checked={selected.includes(item.id)} onChange={()=>select(item.id)} /></td>}
            <td><a href={"/admin/credits?member="+item.user_id}>{item.user_id}</a><br/>{date(item.submitted_at)}</td>
            <td>{item.order.snapshot.name}<br/>{item.product_order_id} · {item.order.snapshot.paidAmount.toLocaleString("ko-KR")}원<br/>
              구매확정 {date(item.order.confirmed_at)} · {item.order.order_status}
              {item.order.claim_seen&&<> · {item.order.claim_status||"클레임 확인 필요"}</>}
            </td>
            <td>{item.evidence.map(image=><div key={image.id}>
              {image.id===item.evidence_key?"현재 증빙":"이전 증빙"} · {date(image.created_at)}{" "}
              {!image.deleted_at&&<button type="button" disabled={busy} onClick={()=>void run(async()=>{
                const result=await inquiryRequest(endpoint+"?evidence="+image.id);
                setProof({id:image.id,url:result.url});
              })}>보기</button>}
              {image.storage_deleted_at?" · 삭제 완료":<button type="button" disabled={busy} onClick={()=>{
                if(window.confirm("이 증빙 이미지를 삭제할까요? 신청 및 지급 기록은 보관됩니다.")) void run(async()=>{
                  if(proof?.id===image.id)setProof(null);
                  try {await post({action:"delete_evidence",id:image.id});setMessage("증빙을 삭제했습니다.");}
                  finally {await load();}
                });
              }}>{image.deleted_at?"삭제 재시도":"삭제"}</button>}

            </div>)}</td>
            <td>{labels[item.status]} · {item.reward_quantity}개 · {item.validity_days}일<br/>
              {item.reviewed_at&&<>{date(item.reviewed_at)} · {item.reviewed_by?.slice(0,8)}</>}
              {item.rejection_reason&&<p>{item.rejection_reason}</p>}
              {item.status==="pending"&&<>
                <button type="button" className="re-primary" disabled={busy} onClick={()=>{setDetail(item.id);setResults([]);setIndividualVerified(false);setProof(null);const image=item.evidence.find(x=>x.id===item.evidence_key&&!x.deleted_at);if(image)void run(async()=>{const result=await inquiryRequest(endpoint+"?evidence="+image.id);setProof({id:image.id,url:result.url});});}}>상세 보기 · 심사</button>
              </>}
              {item.status==="granted"&&(item.revoked_at?<p>환불 회수 완료 · {date(item.revoked_at)}</p>:<>
                <p>만료 {date(item.reward?.expires_at)} · 잔여 {item.reward?.remaining??"—"}개</p>
                {item.reward_review_required&&<p>보상 사용 여부 관리자 확인 필요</p>}
                <button type="button" disabled={busy} onClick={()=>void decide("revoke",[item])}>환불 확인 및 보상 회수</button>
              </>)}
            </td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>}
    {detail&&data&&(()=>{const item=data.applications.find(x=>x.id===detail);return item&&<div className="re-overlay"><div className="re-modal" role="dialog" aria-modal="true" aria-label="리뷰 신청 상세"><div className="re-head"><h2>리뷰 신청 상세</h2><button disabled={busy} onClick={()=>{setDetail(null);setProof(null);setIndividualVerified(false);}}>닫기 ×</button></div><div className="re-detail"><div>{proof?<a href={proof.url} target="_blank" rel="noreferrer"><img src={proof.url} alt="리뷰 증빙 이미지"/></a>:<p>현재 증빙 이미지 없음 또는 조회 중</p>}</div><div><a href={"/admin/credits?member="+item.user_id}>회원 상세 확인</a><p>{item.order.snapshot.name}</p><p>{item.product_order_id} <button onClick={()=>navigator.clipboard.writeText(item.product_order_id).catch(()=>setMessage("복사 실패"))}>복사</button></p><p>구매확정 {date(item.order.confirmed_at)}</p><strong>이용권 {item.reward_quantity}개</strong><p>유효기간 {item.validity_days}일</p></div></div><label className="re-check"><input type="checkbox" checked={individualVerified} disabled={busy} onChange={e=>setIndividualVerified(e.target.checked)}/> 실제 리뷰 작성 및 주문 일치를 확인했습니다.</label><div className="re-actions"><button className="re-danger" disabled={busy} onClick={()=>void decide("reject",[item],false)}>반려</button><button className="re-primary" disabled={busy||!individualVerified||!eligible.some(x=>x.id===item.id)} onClick={()=>void decide("grant",[item],individualVerified)}>승인 및 이용권 지급</button></div>{busy&&<p role="status">처리 중…</p>}{message&&<p role="status">{message}</p>}{results.filter(x=>x.id===item.id).map(x=><p key={x.id}>{labels[x.status]||x.status}</p>)}</div></div>})()}
    {!detail&&proof&&<div className="re-overlay"><div className="re-modal" role="dialog" aria-modal="true" aria-label="증빙 이미지"><div className="re-head"><h2>리뷰 증빙</h2><button onClick={()=>setProof(null)}>닫기 ×</button></div><img className="re-proof" src={proof.url} alt="리뷰 신청 증빙"/></div></div>}
    <style jsx>{` .re-admin{max-width:1560px;margin:auto;padding:28px;background:#f4f6f9;color:#24364b;font:14px/1.55 Arial,"Noto Sans KR",sans-serif;min-height:100vh}.re-admin *{box-sizing:border-box}.re-admin h1,.re-admin h2{font-family:inherit;color:#24364b;font-weight:700;letter-spacing:-.03em;margin:0 0 16px}.re-admin h1{font-size:28px}.re-admin h2{font-size:20px}.re-admin section,.re-stats>div{background:white;border:1px solid #dfe5ec;border-radius:12px;padding:20px;margin-top:16px}.re-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.re-stats strong{display:block;font-size:26px;color:#284b73}.re-stats small{color:#64748b}.re-admin button,.re-admin input:not([type=checkbox]),.re-admin select{font:inherit;border:1px solid #cbd5e1;border-radius:7px;background:white;color:#24364b;padding:9px 12px;min-height:38px}.re-admin button{cursor:pointer;font-weight:600}.re-admin button:disabled{opacity:.45;cursor:not-allowed}.re-admin button.re-primary{background:#284b73;color:white;border-color:#284b73}.re-admin button.re-danger{color:#a34c4c;border-color:#c77777}.re-admin input[type=checkbox]{accent-color:#284b73}.re-settings{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:end}.re-settings label{display:block}.re-settings input:not([type=checkbox]){display:block;width:100%;margin-top:5px}.re-tabs,.re-actions,.re-head{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.re-head{justify-content:space-between}.re-head h2{margin:0}.re-batch,.re-notice,.re-check{background:#edf2f7;border-radius:8px;padding:14px;margin:12px 0;display:block}.re-batch button{margin-left:12px}.re-admin table{border-collapse:collapse;min-width:950px;font-size:13px;margin-top:16px}.re-admin th{background:#edf2f7;padding:12px}.re-admin td{padding:14px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top;overflow-wrap:anywhere}.re-admin td button{margin:4px 4px 4px 0;font-size:12px;min-height:32px}.re-admin a{color:#245da8}.re-overlay{position:fixed;inset:0;background:#172b4388;z-index:9999;display:grid;place-items:center;padding:16px}.re-modal{background:white;border-radius:14px;padding:24px;width:min(850px,100%);max-height:90dvh;overflow:auto}.re-detail{display:grid;grid-template-columns:1fr 1fr;gap:20px}.re-detail img,.re-proof{display:block;max-width:100%;max-height:60vh;object-fit:contain;margin:auto}.re-detail strong{font-size:24px}.re-actions{justify-content:flex-end}@media(max-width:700px){.re-admin{padding:12px}.re-stats,.re-settings{grid-template-columns:repeat(2,minmax(0,1fr))}.re-detail{grid-template-columns:1fr}.re-modal{padding:16px}} `}</style>
  </main>;
}
