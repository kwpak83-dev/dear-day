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
  const [status,setStatus] = useState("pending");
  const [page,setPage] = useState(0);
  const [selected,setSelected] = useState([]);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [results,setResults] = useState([]);
  const [proof,setProof] = useState(null);
  const [verified,setVerified] = useState(false);

  async function load(useSettings=false) {
    const next=await inquiryRequest(endpoint+"?"+new URLSearchParams({status,page:String(page)}));
    setData(next);
    if(useSettings || !settings) setSettings(next.settings);
  }

  useEffect(()=>{
    setSelected([]);
    setVerified(false);
    setProof(null);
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

  function decide(action,applications) {
    if(action==="grant"&&!verified) return;
    const reason = action==="reject" ? window.prompt("반려 사유를 입력해 주세요.") : null;
    if(action==="reject"&&!reason?.trim()) return;
    if(action==="revoke"&&!window.confirm("공식 주문 상세에서 전액 환불을 재확인하고 미사용 보상을 회수할까요?")) return;
    return run(async()=>{
      const ids = new Map(applications.map(item=>[item.id,item.product_order_id]));
      const result = await post({action,reason,reviewVerified:verified,
        targets:applications.map(item=>({id:item.id,revision:item.evidence_key}))});
      setResults(result.results.map(item=>({...item,order:ids.get(item.id)})));
      setSelected([]);
      setVerified(false);
      await load();
    });
  }

  return <main style={{maxWidth:1120,margin:"auto",padding:24}}>
    <h1>리뷰 이벤트 관리</h1>
    <AdminDesignNav current="reviews" />
    <p role="status">{message}</p>
    {settings&&<section>
      <h2>이벤트 설정</h2>
      <form onSubmit={event=>{event.preventDefault();void run(async()=>{
        await post({action:"settings",settings});
        await load(true);
        setMessage("이벤트 설정을 저장했습니다.");
      });}} style={{display:"flex",flexWrap:"wrap",gap:12}}>
        <label><input type="checkbox" checked={settings.enabled} onChange={event=>update("enabled",event.target.checked)} /> 이벤트 활성화</label>
        <label><input type="checkbox" checked={settings.home_banner} onChange={event=>update("home_banner",event.target.checked)} /> 메인 배너 노출</label>
        <label>배너 문구 <input maxLength={120} required value={settings.banner_text} onChange={event=>update("banner_text",event.target.value)}/></label>
        {[["starts_on","시작일"],["ends_on","종료일"]].map(([key,label])=>
          <label key={key}>{label} (KST) <input type="date" required={settings.enabled} value={settings[key]??""}
            onChange={event=>update(key,event.target.value||null)} /></label>)}
        {intFields.map(([key,label])=>
          <label key={key}>{label} <input type="number" min="1" max="10000" required={settings.enabled||key==="reward_quantity"}
            value={settings[key]??""} onChange={event=>update(key,event.target.value===""?null:Number(event.target.value))} /></label>)}
        <button disabled={busy}>설정 저장</button>
      </form>
    </section>}
    {data&&<section>
      <h2>신청 내역</h2>
      <p>대기 {data.counts.pending}건 · 지급 {data.counts.granted}건 · 반려 {data.counts.rejected}건</p>
      <label>신청 상태 <select disabled={busy} value={status} onChange={event=>{setStatus(event.target.value);setPage(0);}}>
        {["pending","granted","rejected"].map(key=><option key={key} value={key}>{labels[key]}</option>)}
      </select></label>{" "}
      <button type="button" disabled={busy||page===0} onClick={()=>setPage(page-1)}>이전</button>{" "}
      <button type="button" disabled={busy||(page+1)*10>=data.counts[status]} onClick={()=>setPage(page+1)}>다음</button>
      {status==="pending" && <p>
        <label><input type="checkbox" checked={verified} onChange={event=>setVerified(event.target.checked)} /> 판매자센터에서 지급 대상 신청의 실제 리뷰 작성과 주문 일치를 확인했습니다.</label>{" "}
        <button type="button" disabled={busy||!verified||!chosen.length} onClick={()=>void decide("grant",chosen)}>
          선택 {chosen.length}건 · 이용권 {chosen.reduce((sum,item)=>sum+item.reward_quantity,0)}개 일괄 지급
        </button>
      </p>}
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
              {proof?.id===image.id&&!image.deleted_at&&<p><img src={proof.url} alt="리뷰 신청 증빙" style={{maxWidth:260}} /></p>}
            </div>)}</td>
            <td>{labels[item.status]} · {item.reward_quantity}개 · {item.validity_days}일<br/>
              {item.reviewed_at&&<>{date(item.reviewed_at)} · {item.reviewed_by?.slice(0,8)}</>}
              {item.rejection_reason&&<p>{item.rejection_reason}</p>}
              {item.status==="pending"&&<>
                <button type="button" disabled={busy||!canGrant||!verified} onClick={()=>void decide("grant",[item])}>승인 및 지급</button>
                <button type="button" disabled={busy} onClick={()=>void decide("reject",[item])}>반려</button>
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
  </main>;
}
