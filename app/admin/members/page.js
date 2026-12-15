"use client";
import {useEffect,useState,useRef} from "react";
import {getSupabaseBrowserClient} from "../../../lib/supabase/browser";
import AdminDesignNav from "../admin-design-nav";
import MemberInvitations from "./member-invitations";

const section={background:"#fff",border:"1px solid #e1e5ed",borderRadius:12,padding:20,marginTop:18};
const input={padding:"10px 12px",border:"1px solid #d6dce7",borderRadius:8,fontSize:14,minWidth:0,flex:1};
const btn={padding:"10px 16px",border:"1px solid #cbd2df",background:"#fff",borderRadius:8,cursor:"pointer",color:"#263e80"};
const date=v=>v?new Date(v).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}):"정보 없음";
const phone=v=>{const d=(v||"").replace(/\D/g,"");return d.length===11?d.replace(/(\d{3})(\d{4})(\d{4})/,"$1-$2-$3"):v||"정보 없음";};

function WithdrawalStatus({token}){
 const [data,setData]=useState(null);
 const [error,setError]=useState("");
 useEffect(()=>{
  const controller=new AbortController();
  setData(null);setError("");
  async function load(){
   try{
    const response=await fetch("/api/admin/members?withdrawals=1",{
     cache:"no-store",signal:controller.signal,headers:{Authorization:"Bearer "+token},
    });
    if(!response.ok)throw Error();
    const status=await response.json();
    if(!controller.signal.aborted)setData(status);
   }catch{
    if(!controller.signal.aborted)setError("회원탈퇴 처리 현황을 불러오지 못했습니다.");
   }
  }
  void load();
  return ()=>controller.abort();
 },[token]);
 const run=data?.lastRun;
 const result=run?.status==="running"?"종료 기록 없음"
  :run?.status==="failed"?"실패"
  :run?.status==="retry_required"?"재시도 필요"
  :run?.processed_steps===0?"탈퇴 후속 처리 대상 없음"
  :run?.completed_jobs>0?"삭제 완료 기록 있음":"후속 단계 처리";
 return <section className="mm-withdrawal" aria-label="회원탈퇴 처리 현황">
  <h2 className="mm-members-title">회원탈퇴 처리 현황</h2>
  {error?<p role="alert">{error}</p>:!data?<p role="status">불러오는 중…</p>:<>
   <div className="mm-withdrawal-stats">{[["삭제 대기",data.pending],["삭제 완료",data.complete],["삭제 실패",data.failed]]
    .map(([label,count])=><div key={label}><small>{label}</small><strong>{count}건</strong></div>)}</div>
   <dl className="mm-withdrawal-meta">
    <div><dt>정기 삭제 예정 시간</dt><dd>{data.scheduledKst??"일정 확인 필요"}</dd></div>
    <div><dt>최근 정기 실행</dt><dd>{data.runUnavailable?"실행 기록을 조회하지 못했습니다."
     :run?<>{date(run.started_at)} (KST) · {result}
      {run.finished_at&&<><br/>처리 {run.processed_steps}단계 · 삭제 완료 {run.completed_jobs}건 · 재시도 {run.retry_jobs}건</>}
     </>:"기록된 정기 실행이 없습니다."}</dd></div>
   </dl>
   {data.failures.length>0&&<details>
    <summary>실패 건 오류 확인 ({data.failures.length}{data.failed>data.failures.length?` / ${data.failed}`:""}건)</summary>
    <ul>
     {data.failures.map(item=><li key={item.userId}>
      <strong>{item.message}</strong>{item.code&&<> · <code>{item.code}</code></>}
      <br/>계정 ID {item.userId} · 접수 {date(item.startedAt)}
      {item.retryAfter&&<> · 재처리 가능 시각 {date(item.retryAfter)}</>}
     </li>)}
    </ul>
   </details>}
  </>}
 </section>;
}

function SignupSetting({token}){
 const [enabled,setEnabled]=useState(null);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 async function request(next,signal){
  const save=typeof next==="boolean";
  const response=await fetch("/api/admin/members/signup",{
   method:save?"POST":"GET",cache:"no-store",signal,
   headers:{Authorization:"Bearer "+token,...(save?{"Content-Type":"application/json"}:{})},
   body:save?JSON.stringify({enabled:next}):undefined,
  });
  const result=await response.json();
  if(!response.ok||typeof result.enabled!=="boolean")throw Error();
  return result.enabled;
 }
 useEffect(()=>{
  const controller=new AbortController();
  request(undefined,controller.signal).then(setEnabled).catch(()=>{
   if(!controller.signal.aborted)setError("회원가입 설정을 불러오지 못했습니다. 새로고침해 주세요.");
  });
  return ()=>controller.abort();
 },[token]);
 async function toggle(){
  setSaving(true);setError("");
  try{setEnabled(await request(!enabled));}
  catch{setEnabled(null);setError("저장 결과를 확인하지 못했습니다. 새로고침해 주세요.");}
  finally{setSaving(false);}
 }
 return <section style={{...section,display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:14}}>
  <div>
   <strong style={{fontSize:16}}>신규 회원가입 허용</strong>
   <p style={{margin:"5px 0 0",color:"#64748b"}}>{enabled===null?"현재 상태 확인 필요":enabled?"현재 신규 회원가입 허용 중":"현재 신규 회원가입 차단 중"}</p><p style={{margin:"4px 0 0",color:"#64748b",fontSize:13}}>변경 즉시 적용됩니다. 기존 회원은 항상 로그인할 수 있습니다.</p>
   {error&&<p role="alert" style={{color:"#9b3e32"}}>{error}</p>}
  </div>
  <button type="button" role="switch" aria-label="신규 회원가입 허용" aria-checked={enabled===true}
   disabled={enabled===null||saving} onClick={toggle}
   style={{display:"inline-flex",alignItems:"center",gap:10,padding:6,border:0,background:"transparent",fontWeight:700,color:enabled?"#15803d":"#64748b"}}>
   <span>{saving?"저장 중":enabled===null?"확인 중":enabled?"ON":"OFF"}</span><span aria-hidden="true" style={{display:"inline-flex",alignItems:"center",justifyContent:enabled?"flex-end":"flex-start",width:48,height:28,padding:4,boxSizing:"border-box",borderRadius:14,background:enabled?"#16a34a":"#a0a6af"}}><span style={{width:20,height:20,borderRadius:"50%",background:"#fff"}}/></span>
  </button>
 </section>;
}

export default function MembersAdmin(){
 const [token,setToken]=useState(""),[users,setUsers]=useState([]),[search,setSearch]=useState(""),[query,setQuery]=useState(""),[page,setPage]=useState(1),[hasMore,setHasMore]=useState(false),[selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{let active=true;getSupabaseBrowserClient()?.auth.getSession().then(({data})=>{if(active)setToken(data.session?.access_token||"");});return()=>{active=false;};},[]);
 useEffect(()=>{if(!token)return;let active=true;const controller=new AbortController();
  async function run(){setBusy(true);setMessage("");try{const p=new URLSearchParams({page:String(page)});if(query)p.set("search",query);const r=await fetch("/api/admin/members?"+p,{headers:{Authorization:"Bearer "+token},cache:"no-store",signal:controller.signal});const j=await r.json();if(!r.ok)throw Error(j.error||"회원 조회 실패");if(active){setUsers(j.users||[]);setHasMore(j.hasMore||false);if(j.searchLimited)setMessage("검색 결과는 최대 100명까지 표시됩니다.");}}catch(e){if(active&&e.name!=="AbortError")setMessage(e.message);}finally{if(active)setBusy(false);}}
  run();return()=>{active=false;controller.abort();};
 },[token,page,query]);
 const requestId=useRef(0);
 const [detailError,setDetailError]=useState("");
 const closeMember=()=>{requestId.current++;setSelected(null);setDetail(null);setDetailError("");};
 async function openMember(u){const id=++requestId.current;setDetailError("");setSelected(u);setDetail(null);setMessage("");try{const r=await fetch("/api/admin/members?userId="+encodeURIComponent(u.id),{headers:{Authorization:"Bearer "+token},cache:"no-store"});const j=await r.json();if(!r.ok)throw Error(j.error||"상세 조회 실패");if(id===requestId.current)setDetail(j);}catch(e){if(id===requestId.current)setDetailError(e.message);}}
 return <main className="mm-admin">
  <h1>전체 회원 관리</h1>
  <AdminDesignNav current="members"/>
  {token&&<WithdrawalStatus token={token}/>}
  {token&&<SignupSetting token={token}/>}
  <p style={{fontSize:14,color:"#68748a"}}>고객 지원 및 이용권 주문 확인을 위한 관리자 전용 조회 화면입니다. 회원 정보는 외부에 공유하지 마세요.</p>
  <section style={section}>
   <h2 className="mm-members-title">회원 목록</h2><p className="mm-caption">{query?"검색 결과":"현재 페이지"} {users.length}명</p>
   <form onSubmit={e=>{e.preventDefault();setPage(1);setQuery(search.trim());}} style={{display:"flex",gap:8,flexWrap:"wrap"}}>
    <input aria-label="회원 검색" style={input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="이름 · 연락처 · 이메일 검색 (2자 이상)"/>
    <button style={{...btn,background:"#284b73",color:"#fff"}} type="submit" disabled={busy||!!(search.trim()&&search.trim().length<2)}>검색</button>
    <button style={btn} type="button" onClick={()=>{setSearch("");setQuery("");setPage(1);}}>전체 보기</button>
   </form>
   <div style={{overflowX:"auto",marginTop:16}}>
    <table style={{width:"100%",borderCollapse:"collapse",fontSize:13,textAlign:"left",minWidth:720}}>
     <thead><tr style={{background:"#f4f6fa"}}>{["이름","연락처","이메일","가입일","최근 로그인","상세"].map(h=><th key={h} style={{padding:11}}>{h}</th>)}</tr></thead>
     <tbody>{users.map(u=><tr key={u.id} style={{borderBottom:"1px solid #e8eaf0"}}>
      <td style={{padding:11,fontWeight:700}}>{u.name}</td><td style={{padding:11}}>{u.mobile?phone(u.mobile).replace(/(\d{3}-)\d{3,4}(-\d{4})/,"$1****$2"):"정보 없음"}</td>
      <td style={{padding:11}}>{u.email||"정보 없음"}</td><td style={{padding:11}}>{date(u.joinedAt)}</td><td style={{padding:11}}>{date(u.lastSignInAt)}</td>
      <td style={{padding:11}}><button style={btn} onClick={()=>openMember(u)}>상세 보기</button></td>
     </tr>)}</tbody>
    </table>
    {!busy&&users.length===0&&<p style={{textAlign:"center",padding:20}}>조회된 회원이 없습니다.</p>}
   </div>
   {!query&&<div style={{display:"flex",justifyContent:"center",gap:12,alignItems:"center",marginTop:16}}>
    <button style={btn} disabled={page===1||busy} onClick={()=>setPage(p=>p-1)}>이전</button><span>{page} 페이지</span><button style={btn} disabled={!hasMore||busy} onClick={()=>setPage(p=>p+1)}>다음</button>
   </div>}
   {busy&&<p role="status">불러오는 중...</p>}
  </section>
  {selected&&<div className="mm-overlay"><div className="mm-modal" role="dialog" aria-modal="true" aria-label="회원 상세 정보">
   <div className="mm-head"><h2>회원 상세 정보</h2><button style={btn} onClick={closeMember}>닫기 ×</button></div>
   {detailError?<p role="alert">{detailError}</p>:!detail?<p role="status">상세 정보를 불러오는 중...</p>:<>
    <div className="mm-head"><div><h2>{detail.user.name}</h2><span className="mm-caption">{detail.user.provider==="naver"?"네이버 로그인":detail.user.provider||"로그인 방식 정보 없음"}</span></div><a href={"/admin/credits?member="+encodeURIComponent(detail.user.name)} style={{...btn,background:"#284b73",color:"#fff",textDecoration:"none"}}>이 회원 이용권 관리 →</a></div>
    <div className="mm-stats">{[["사용 가능 이용권",detail.stats.creditsAvailable],["누적 지급",detail.stats.creditsIssued],["전체 초대장",detail.stats.invitationCount],["발행 초대장",detail.stats.publishedCount]].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}개</strong></div>)}</div>
    <section style={section}><h2>기본 회원 정보</h2><dl className="mm-info">{[["연락처",phone(detail.user.mobile)],["가입 이메일",detail.user.email||"정보 없음"],["가입일",date(detail.user.joinedAt)],["최근 로그인",date(detail.user.lastSignInAt)]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><div className="mm-id"><span className="mm-caption">회원 ID</span><div>{detail.user.id} <button style={btn} onClick={()=>navigator.clipboard.writeText(detail.user.id).then(()=>setMessage("회원 ID를 복사했습니다.")).catch(()=>setMessage("복사에 실패했습니다."))}>복사</button></div></div></section>
    <MemberInvitations key={selected.id} member={selected} token={token}/>
   </>}
   {message&&<p role="status">{message}</p>}
   <button className="mm-close" style={btn} onClick={closeMember}>닫기</button>
  </div></div>}
  {message&&<p role="alert" style={{color:"#9b3e32"}}>{message}</p>}
 <style jsx global>{`
  .mm-admin .mm-members-title{font-family:inherit;font-size:20px;font-weight:700;color:#24364b;letter-spacing:-.03em;margin:0 0 12px}
  .mm-admin .mm-withdrawal{margin-top:18px;padding:16px 20px;border:1px solid #e1e5ed;border-radius:12px;background:#fff}
  .mm-admin .mm-withdrawal>p{margin:0}
  .mm-admin .mm-withdrawal-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .mm-admin .mm-withdrawal-stats>div{padding:9px 12px;border-radius:8px;background:#edf2f7}
  .mm-admin .mm-withdrawal-stats small{color:#64748b;font-size:12px}
  .mm-admin .mm-withdrawal-stats strong{display:block;margin-top:2px;color:#284b73;font-size:22px;line-height:1.25}
  .mm-admin .mm-withdrawal-meta{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:6px 16px;margin:10px 0 0;padding-top:8px;border-top:1px solid #e8eaf0;font-size:13px}
  .mm-admin .mm-withdrawal-meta>div{display:flex;align-items:baseline;flex-wrap:wrap;gap:1px 8px;min-width:0}
  .mm-admin .mm-withdrawal-meta dt{color:#64748b}
  .mm-admin .mm-withdrawal-meta dd{margin:0;overflow-wrap:anywhere}
  .mm-admin .mm-withdrawal details{margin-top:8px;font-size:13px}
  .mm-admin .mm-withdrawal summary{color:#284b73;cursor:pointer}
  .mm-admin .mm-withdrawal ul{margin:6px 0 0;padding-inline-start:20px;overflow-wrap:anywhere}
  @media(max-width:700px){
   .mm-admin .mm-withdrawal{padding:12px}
   .mm-admin .mm-withdrawal-stats{gap:6px}
   .mm-admin .mm-withdrawal-stats>div{padding:8px}
   .mm-admin .mm-withdrawal-stats strong{font-size:19px}
   .mm-admin .mm-withdrawal-meta{grid-template-columns:minmax(0,1fr)}
  }
 `}</style>
 <style jsx>{` .mm-admin{max-width:1560px;margin:auto;padding:28px;background:#f4f6f9;color:#24364b;font:14px/1.55 Arial,"Noto Sans KR",sans-serif;min-height:100vh}.mm-admin *{box-sizing:border-box}.mm-admin h1,.mm-admin h2{font-family:inherit;font-weight:700;color:#24364b;letter-spacing:-.03em;margin:0 0 12px}.mm-admin h1{font-size:28px}.mm-admin h2{font-size:20px}.mm-admin button:disabled{opacity:.45;cursor:not-allowed!important}.mm-caption,.mm-info dt,.mm-stats small{color:#64748b}.mm-overlay{position:fixed;inset:0;z-index:9999;background:#172b4388;display:grid;place-items:center;padding:16px}.mm-modal{background:white;border-radius:14px;width:min(1000px,100%);max-height:90dvh;overflow:auto;padding:24px}.mm-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}.mm-head h2{margin:0}.mm-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.mm-stats>div{background:#edf2f7;border-radius:8px;padding:16px}.mm-stats strong{display:block;font-size:24px;color:#284b73}.mm-info{display:grid;grid-template-columns:1fr 1fr;gap:16px;overflow-wrap:anywhere}.mm-info dd{margin:4px 0 0}.mm-id{border-top:1px solid #e2e8f0;padding-top:12px;overflow-wrap:anywhere}.mm-close{width:100%;margin-top:16px}@media(max-width:700px){.mm-admin{padding:12px}.mm-modal{padding:16px}.mm-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.mm-info{grid-template-columns:1fr}} `}</style>
 </main>;
}
