"use client";

import { useEffect, useRef, useState } from "react";
import AdminDesignNav from "../admin-design-nav";
import { getSupabaseBrowserClient } from "../../../lib/supabase/browser";
import { DEFAULT_CHANNELS, kstDay } from "../../../lib/analytics.mjs";
import { apiUsageSummary, dailyChartRows, shareClicks, trackingLink } from "../../../lib/admin-analytics-display.mjs";
import "./analytics.css";

const tabs = ["종합 현황","방문·전환","판매·매출","템플릿","초대장","운영 비용"];
const periods = ["오늘","최근 7일","이번 달","지난달","전체","직접 설정"];
const kinds = { wedding:"결혼식",first_birthday:"돌잔치",birthday:"생일",milestone_birthday:"기념 잔치",gathering:"모임·행사",opening:"오픈 행사" };
const metrics = { visitors:"방문자 추정",joins:"가입 (현재 회원)",withdrawals:"탈퇴 완료",created:"제작",orders:"결제",published:"발행",refunds:"확인된 환불",sales:"결제금액",refundAmount:"확인된 환불금액",netSales:"환불 제외 매출",creditsGranted:"이용권 지급",creditsUsed:"이용권 사용",views:"조회수" };
const scopes=["overview","conversion","sales","templates","invitations","costs"];
const remaining = { source:"기타 외부",direct:"직접 접속·출처 미확인","other-external":"기타 외부 사이트" };
const fmt = value => value == null ? "—" : Number(value).toLocaleString("ko-KR");
const money = value => value == null ? "—" : fmt(value) + "원";
const date = value => value ? new Date(value).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}) : "—";
const shift = (day, offset) => new Date(Date.parse(day+"T00:00:00Z")+offset*86400000).toISOString().slice(0,10);
function range(period) {
  const today = kstDay(), month = today.slice(0,7)+"-01";
  if (period === "오늘") return {from:today,to:today};
  if (period === "최근 7일") return {from:shift(today,-6),to:today};
  if (period === "이번 달") return {from:month,to:today};
  if (period === "지난달") { const to=shift(month,-1); return {from:to.slice(0,7)+"-01",to}; }
  return {from:"",to:today};
}
function Cards({items}) {
  return <div className="stats-cards">{items.map(([label,value])=><div className="stats-card" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>;
}
function Table({heads, rows}) {
  return <div className="stats-table-wrap"><table><thead><tr>{heads.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
    {rows.length ? rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>) : <tr><td colSpan={heads.length}>조회 결과가 없습니다.</td></tr>}
  </tbody></table></div>;
}
function Bars({items, currency=false}) {
  const max = Math.max(1,...items.map(([,value])=>Math.abs(value || 0)));
  return <div className="stats-bars">{items.length ? items.map(([label,value])=><div key={label}><span>{label}</span><div className="stats-bar-track"><i style={{width:(Math.abs(value||0)/max)*100+"%"}} /></div><strong>{currency?money(value):fmt(value)}</strong></div>) : <p>조회 결과가 없습니다.</p>}</div>;
}
const chartColors=["#537b9b","#9eafc4","#24476a","#81988d","#b19878","#d1dbe5"];
function VerticalChart({rows,series,currency=false,label="일별 추이"}) {
  const values=rows.flatMap(row=>series.map(s=>row[s.key])).filter(v=>v!=null).map(Number);
  const hasValues=values.length>0;
  const container=useRef(null),[containerWidth,setContainerWidth]=useState(560);
  useEffect(()=>{
    const element=container.current;
    if(!element)return;
    const resize=()=>setContainerWidth(Math.min(1100,element.clientWidth));
    resize();
    const observer=new ResizeObserver(resize);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[hasValues]);
  if(!hasValues)return <p className="stats-empty">조회할 수 있는 기록이 없습니다.</p>;
  const min=Math.min(0,...values),max=Math.max(1,...values),span=max-min;
  const width=Math.max(containerWidth,rows.length*34+72,300),height=220,left=containerWidth<450?44:65,right=12,top=14,bottom=32;
  const plotHeight=height-top-bottom,plotWidth=width-left-right;
  const y=v=>top+(max-v)*plotHeight/span,zero=y(0),slot=plotWidth/Math.max(1,rows.length);
  const barWidth=Math.min(32,slot*.72/series.length),tickEvery=Math.max(1,Math.ceil(rows.length/10));
  return <div className="stats-chart-scroll" ref={container}><svg className="stats-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{width,minWidth:width}}>
    {[0,max,min].filter((v,i,a)=>a.indexOf(v)===i).map(v=><g key={v}><line x1={left} x2={width-right} y1={y(v)} y2={y(v)} stroke="#e1e7ef"/><text x={left-5} y={y(v)+4} textAnchor="end" fontSize="11" fill="#62778c">{fmt(v)}</text></g>)}
    {rows.map((row,i)=><g key={row.label}>
      {series.map((s,j)=>row[s.key]==null?null:<rect key={s.key} x={left+slot*(i+.5)+(j-series.length/2)*barWidth} y={Math.min(zero,y(row[s.key]))}
        width={Math.max(2,barWidth-2)} height={Math.max(1,Math.abs(zero-y(row[s.key])))} rx="2" fill={chartColors[j%chartColors.length]}><title>{row.label} {s.label} {currency?money(row[s.key]):fmt(row[s.key])}</title></rect>)}
      {(i%tickEvery===0||i===rows.length-1)&&<text x={left+slot*(i+.5)} y={height-10} fontSize="11" textAnchor="middle" fill="#51667b">{row.short||row.label}</text>}
    </g>)}
  </svg>{series.length>1&&<div className="stats-chart-legend">{series.map((s,i)=><span key={s.key}><i style={{background:chartColors[i%chartColors.length]}}/>{s.label}</span>)}</div>}</div>;
}
function Trend({daily,keys,collectionDay,dates,defaultMetric=keys[0],title="일별 추이 (KST)"}) {
  const [metric,setMetric]=useState(defaultMetric);
  const key=keys.includes(metric)?metric:keys[0];
  const isMoney=k=>["sales","refundAmount","netSales"].includes(k);
  const value=(row,k)=>k==="visitors"&&(!collectionDay||row.day<collectionDay)?null:
    k==="netSales"?(row.metrics.sales||0)-(row.metrics.refundAmount||0):row.metrics[k]||0;
  return <section className="stats-panel"><div className="stats-panel-head"><h2>{title}</h2><select value={key} onChange={e=>setMetric(e.target.value)} aria-label="추이 지표">{keys.map(k=><option key={k} value={k}>{metrics[k]||k}</option>)}</select></div>
    <VerticalChart rows={dailyChartRows(daily,dates.from,dates.to).map(row=>({label:row.day,short:row.day.slice(5),value:value(row,key)}))} series={[{key:"value",label:metrics[key]}]} currency={isMoney(key)} label={metrics[key]+" 일별 추이"} />
    <p className="stats-note">차트는 선택 기간의 최근 31일을 날짜순으로 표시합니다.</p>
    <Table heads={["날짜",...keys.map(k=>metrics[k]||k)]} rows={daily.map(row=>[row.day,...keys.map(k=>value(row,k)==null?"수집 전":isMoney(k)?money(value(row,k)):fmt(value(row,k)))])}/>
  </section>;
}
function SourceChart({rows,channelLabels,collected}) {
  const total=rows.reduce((sum,row)=>sum+Number(row.visitors||0),0);
  let position=0;
  const segments=rows.map((r,i)=>{const start=position;position+=total?Number(r.visitors)/total*100:0;return `${chartColors[i%chartColors.length]} ${start}% ${position}%`;});
  return <section className="stats-panel"><h2>유입별 방문 세션 추정</h2>
    {!collected?<p className="stats-empty">수집 전입니다.</p>:!total?<p className="stats-empty">선택 기간 방문 0건</p>:<div className="stats-source-chart">
      <div className="stats-donut" style={{background:`conic-gradient(${segments.join(",")})`}} role="img" aria-label="유입 채널별 방문 비율"><span><small>전체 방문</small><strong>{fmt(total)}</strong></span></div>
      <div className="stats-source-list">{rows.map((r,i)=><div key={r.source}><i style={{background:chartColors[i%chartColors.length]}}/><span>{channelLabels[r.source]||remaining[r.source]||r.source}</span><strong>{fmt(r.visitors)} · {(r.visitors/total*100).toFixed(1)}%</strong></div>)}</div>
    </div>}
  </section>;
}
function Funnel({data,collected}) {
  const stages=[["방문",data.visits],["제작 시작",data.starts],["로그인·가입 확인",data.authenticated],["제작 완료",data.completed],["결제",data.paid],["발행",data.published]];
  return <section className="stats-panel"><h2>방문 → 발행 전환</h2>
    {!collected?<p className="stats-empty">수집 전입니다.</p>:<><Bars items={stages}/><Table heads={["단계","세션 수","이전 단계 대비","방문 대비"]} rows={stages.map(([label,value],i)=>[label,fmt(value),i&&stages[i-1][1]>0?`${(value/stages[i-1][1]*100).toFixed(1)}%`:"—",stages[0][1]>0?`${(value/stages[0][1]*100).toFixed(1)}%`:"—"])}/></>}
    <p className="stats-note">일별 브라우저 세션 추정치. 결제·발행은 확인된 회원의 이후 7일 이내 기록을 연계합니다.</p>
  </section>;
}
function TrackingLink({channels}) {
  const [destination,setDestination]=useState("https://dearday.kr");
  const [channel,setChannel]=useState(channels[0]?.id||"");
  const [medium,setMedium]=useState("referral"),[campaign,setCampaign]=useState(""),[notice,setNotice]=useState("");
  const selected=channels.find(c=>c.id===channel);
  const link=trackingLink(destination,selected?.utm||"",medium,campaign);
  return <section className="stats-panel"><h2>UTM 추적 링크 생성</h2>
    <div className="stats-filters"><label>이동 주소<input value={destination} onChange={e=>{setDestination(e.target.value);setNotice("");}}/></label><label>유입 채널<select aria-label="유입 채널" value={channel} onChange={e=>{setChannel(e.target.value);setMedium(e.target.value==="naver-ad"?"cpc":e.target.value==="instagram"?"social":"referral");setNotice("");}}>{channels.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label><label>UTM medium<input value={medium} onChange={e=>setMedium(e.target.value)}/></label><label>UTM campaign (선택)<input value={campaign} onChange={e=>setCampaign(e.target.value)}/></label></div>
    <div className="stats-copy-link"><input aria-label="생성된 추적 링크" readOnly value={link}/><button type="button" disabled={!link} onClick={async()=>{try{await navigator.clipboard.writeText(link);setNotice("링크를 복사했어요.");}catch{setNotice("복사하지 못했어요. 링크를 직접 복사해 주세요.");}}}>링크 복사</button></div>
    <p className="stats-note">홈·제작·템플릿 주소와 등록된 UTM source를 사용합니다. {notice}</p>
  </section>;
}
async function adminRequest(url, options={}) {
  const client=getSupabaseBrowserClient();
  const {data}=client?await client.auth.getSession():{data:null};
  if(!data?.session) throw Error("관리자 로그인이 필요합니다.");
  const response=await fetch(url,{...options,cache:"no-store",headers:{...options.headers,Authorization:"Bearer "+data.session.access_token}});
  const result=await response.json();
  if(!response.ok) throw Error(result.error||"통계를 조회하지 못했어요.");
  return result;
}
function ChannelSettings({channels,onSaved}) {
  const [rows,setRows]=useState(channels);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  async function save() {
    setBusy(true);setNotice("");
    try {
      await adminRequest("/api/admin/analytics",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({channels:rows})});
      setNotice("저장되었습니다.");onSaved();
    } catch(error){setNotice(error.message);}
    finally{setBusy(false);}
  }
  return <section className="stats-panel"><h2>유입 채널 운영 설정</h2><p className="stats-note">UTM source 우선, URL의 호스트와 하위 경로 보조. 공식 홈페이지 내부 이동은 제외됩니다.</p>
    <div className="stats-channel-list">{rows.map((row,index)=><div key={row.id}><strong>{row.label}</strong><label>URL<input value={row.url} type="url" placeholder="https://…" onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,url:e.target.value}:r))}/></label><label>UTM source<input value={row.utm} onChange={e=>setRows(old=>old.map((r,i)=>i===index?{...r,utm:e.target.value}:r))}/></label></div>)}</div>
    <button type="button" disabled={busy} onClick={save}>설정 저장</button>{notice&&<p role="status">{notice}</p>}
  </section>;
}
function InvitationDetail({row,dates,onClose}) {
  const dialog=useRef(null);
  const [data,setData]=useState(null),[error,setError]=useState("");
  useEffect(()=>{
    const element=dialog.current;
    const previousOverflow=document.body.style.overflow;
    const scroll=window.scrollY;
    document.body.style.overflow="hidden";
    element.showModal();
    return ()=>{element.close();document.body.style.overflow=previousOverflow;window.scrollTo(0,scroll);};
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    adminRequest("/api/admin/analytics?"+new URLSearchParams({...dates,scope:"detail",detailId:row.id}),{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setData(result);})
      .catch(err=>{if(!controller.signal.aborted)setError(err.message);});
    return ()=>controller.abort();
  },[row.id,dates]);
  const invitation=data?.invitation||row;
  const collectionDay=data?.startedAt?kstDay(new Date(data.startedAt)):"";
  const available=collectionDay&&dates.to>=collectionDay&&(!data.detailFrom||dates.to>=data.detailFrom);
  const unavailable=collectionDay&&dates.to>=collectionDay?"보존기간 경과":"수집 전";
  const chartFrom=[dates.from,collectionDay,data?.detailFrom].filter(Boolean).sort().at(-1)||"";
  const dayRows=available?dailyChartRows(data.daily.map(r=>({...r,metrics:{views:r.views}})),chartFrom,dates.to):[];
  return <dialog ref={dialog} className="stats-detail-dialog" aria-labelledby="stats-detail-title" onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===dialog.current)onClose();}}>
    <section className="stats-detail-content">
      <header className="stats-panel-head"><h2 id="stats-detail-title">{invitation.title||invitation.slug}</h2><button type="button" onClick={onClose} aria-label="상세 닫기">닫기 ×</button></header>
      <dl className="stats-detail-meta"><div><dt>행사 유형</dt><dd>{kinds[invitation.kind]||invitation.kind}</dd></div><div><dt>회원</dt><dd>{invitation.member||"회원 ID "+invitation.owner_id}</dd></div><div><dt>템플릿</dt><dd>{invitation.template_name}</dd></div><div><dt>발행일</dt><dd>{date(invitation.published_at)}</dd></div><div><dt>조회 기간</dt><dd>{dates.from||"전체"} ~ {dates.to} (KST)</dd></div></dl>
      {error?<p role="alert">{error}</p>:!data?<p role="status">상세 통계를 불러오는 중…</p>:<>
        <Cards items={[["조회수","views"],["순 방문자 추정","visitors"],["카카오톡 공유 클릭","kakao"],["링크 복사","copies"]].map(([label,key])=>[label,available?fmt(invitation[key]):unavailable])}/>
        <h3>일별 방문 추이</h3>
        {available?<><VerticalChart rows={dayRows.map(r=>({label:r.day,short:r.day.slice(5),views:r.metrics.views||0}))} series={[{key:"views",label:"조회수"}]} label="개별 초대장 일별 조회수"/><Table heads={["날짜 (KST)","조회수"]} rows={data.daily.map(r=>[r.day,fmt(r.views)])}/></>:<p className="stats-empty">{unavailable}</p>}
        <p className="stats-note">개별 조회·공유 통계는 최근 90일의 남아 있는 원본 기록 기준입니다. 공유 클릭은 수신 인원과 다릅니다.</p>
      </>}
      <div className="stats-detail-actions"><a href={`/invite/${encodeURIComponent(invitation.slug)}?from=owner`} target="_blank" rel="noopener noreferrer">실제 발행 초대장 열기 ↗</a><button type="button" onClick={onClose}>닫기</button></div>
    </section>
  </dialog>;
}
export default function AnalyticsPage() {
  const [tab,setTab]=useState(tabs[0]),[period,setPeriod]=useState("최근 7일"),[dates,setDates]=useState(()=>range("최근 7일"));
  const [filters,setFilters]=useState({kind:"",template:"",member:"",search:"",sort:"views"});
  const [applied,setApplied]=useState(filters),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [templateKind,setTemplateKind]=useState(""),[detail,setDetail]=useState(null);
  const [data,setData]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[lastFetchedAt,setLastFetchedAt]=useState(null);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError("");
    const scope=scopes[tabs.indexOf(tab)];
    const params=new URLSearchParams({...dates,scope,...(scope==="invitations"?applied:scope==="templates"?{kind:templateKind}:{}),page:String(scope==="invitations"?page:1)});
    adminRequest("/api/admin/analytics?"+params,{signal:controller.signal}).then(result=>{if(!controller.signal.aborted){setData(result);setLastFetchedAt(new Date().toISOString());}})
      .catch(err=>{if(!controller.signal.aborted){setError(err.message);setData(null);}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[dates,applied,page,revision,tab,templateKind]);
  const totals=data?.totals||{};
  const collectionDay=data?.startedAt?kstDay(new Date(data.startedAt)):"";
  const collected=Boolean(collectionDay && dates.to>=collectionDay);
  const detailAvailable=collected && (!data?.detailFrom || dates.to>=data.detailFrom);
  const count=k=>k==="visitors"&&!collected?"수집 전":fmt(totals[k]||0);
  const detailValue=value=>detailAvailable?fmt(value):collected?"보존기간 경과":"수집 전";
  const salesKeys=["netSales","orders","sales","refunds","refundAmount","creditsGranted","creditsUsed"];
  const salesCards=[["결제 건수",count("orders")],["결제금액",money(totals.sales||0)],["환불금액 (확인)",money(totals.refundAmount||0)],
    ["환불 제외 매출",money((totals.sales||0)-(totals.refundAmount||0))],["이용권 지급",count("creditsGranted")],["이용권 사용",count("creditsUsed")]];
  const channelLabels=Object.fromEntries((data?.channels||DEFAULT_CHANNELS).map(c=>[c.id,c.label]));
  const summaryMetric=collected&&totals.visitors>0?"visitors":"created";
  const usage=apiUsageSummary(Number(data?.currentUsage?.calls||0),Number(data?.usageLimit||0),Number(data?.usageReserve||0));
  const kindRows=Object.entries(kinds).map(([id,label])=>{const entry=data?.kinds.find(r=>r.kind===id);return {label,created:entry?.created||0,published:entry?.published||0};});
  const setFilter=(key,value)=>setFilters(old=>({...old,[key]:value}));
  return <main className="dd-admin-theme-page dd-admin-analytics"><h1>관리자 통계</h1><AdminDesignNav current="analytics"/>
    <div className="stats-panel stats-controls"><div className="stats-periods">{periods.map(p=><button type="button" aria-pressed={period===p} key={p} onClick={()=>{setPeriod(p);setPage(1);if(p!=="직접 설정")setDates(range(p));}}>{p}</button>)}</div>
      <div className="stats-dates"><label>시작일 <input type="date" value={dates.from} max={dates.to} disabled={period!=="직접 설정"} onChange={e=>{setPage(1);setDates(old=>({...old,from:e.target.value}));}}/></label><label>종료일 <input type="date" value={dates.to} max={kstDay()} disabled={period!=="직접 설정"} onChange={e=>{setPage(1);setDates(old=>({...old,to:e.target.value}));}}/></label><button type="button" onClick={()=>setRevision(r=>r+1)}>새로고침</button></div>
      <p className="stats-note">KST · 방문·공유 수집 시작: {data?.startedAt?date(data.startedAt):"시작 전"} · 최근 통계 조회: {lastFetchedAt?date(lastFetchedAt):"조회 전"} · 개별 통계 보존: 최근 90일</p>
    </div>
    <nav className="stats-tabs" aria-label="통계 항목">{tabs.map(t=><button type="button" key={t} aria-pressed={t===tab} onClick={()=>setTab(t)}>{t}</button>)}</nav>
    {loading?<p role="status">통계를 불러오는 중…</p>:error?<p role="alert">{error}</p>:data&&<>
      {tab==="종합 현황"&&<><Cards items={[...["visitors","joins","withdrawals","created","orders","published","refunds"].map(k=>[metrics[k],count(k)]),["환불 제외 매출",salesCards[3][1]]]}/><Trend key={summaryMetric} collectionDay={collectionDay} dates={dates} daily={data.daily} defaultMetric={summaryMetric} keys={["visitors","joins","withdrawals","created","orders","published","refunds","sales","refundAmount"]}/><p className="stats-note">가입은 현재 Auth에 남은 회원의 가입일 기준이며, 탈퇴 회원의 과거 가입 건은 복원되지 않습니다.</p></>}
      {tab==="방문·전환"&&<><SourceChart rows={data.sources} channelLabels={channelLabels} collected={collected}/><Funnel data={data.funnel} collected={collected}/><TrackingLink key={`tracking-${JSON.stringify(data.channels)}`} channels={data.channels}/><ChannelSettings key={`settings-${JSON.stringify(data.channels)}`} channels={data.channels} onSaved={()=>setRevision(r=>r+1)}/></>}
      {tab==="판매·매출"&&<><Cards items={salesCards}/><Trend daily={data.daily} dates={dates} keys={salesKeys} title="날짜별 매출 및 이용권 (KST)"/><section className="stats-panel"><h2>이용권 지급·사용 구분</h2><Table heads={["지급 구분","지급","사용"]} rows={[["smartstore","유상 구매"],["admin","관리자 지급"],["review","리뷰 이벤트"],["other","기타·미분류"]].map(([key,label])=>[label,fmt(data.creditSources?.[key]?.grant),fmt(data.creditSources?.[key]?.spend)])}/></section><p className="stats-note">확인된 전액 환불 기록 기준입니다. 부분 환불금액은 현재 저장되지 않아 정산액과 차이가 날 수 있습니다.</p></>}
      {tab==="템플릿"&&<><section className="stats-panel"><h2>행사 유형별 제작·발행</h2><VerticalChart rows={kindRows} series={[{key:"created",label:"제작"},{key:"published",label:"발행"}]} label="행사 유형별 제작 및 발행 비교"/><Table heads={["행사 유형","제작","발행"]} rows={kindRows.map(r=>[r.label,fmt(r.created),fmt(r.published)])}/></section><section className="stats-panel"><div className="stats-panel-head"><h2>완성 템플릿별 발행 순위</h2><label>행사 유형 <select aria-label="행사 유형" value={templateKind} onChange={e=>setTemplateKind(e.target.value)}><option value="">전체</option>{Object.entries(kinds).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div><Table heads={["순위","완성 템플릿","발행","조회","카카오톡 클릭","링크 복사","공유 합계"]} rows={(data.templateRank||[]).map((r,i)=>[i+1,r.name,fmt(r.published),detailValue(r.views),detailValue(r.kakao),detailValue(r.copies),detailValue(shareClicks(r))])}/><p className="stats-note">현재 확인 가능한 발행 초대장 기준이며 개별 조회·공유 원본은 최근 90일 범위입니다.</p></section></>}
      {tab==="초대장"&&<><section className="stats-panel"><h2>전체 초대장 비식별 일별 통계</h2>{!collected?<p className="stats-empty">수집 전입니다.</p>:<Table heads={["날짜","조회수","순 방문자 추정 합계","카카오톡 클릭","링크 복사"]} rows={(data.invitationHistory||[]).map(r=>[r.day,fmt(r.views),fmt(r.visitors),fmt(r.kakao),fmt(r.copies)])}/>}</section><section className="stats-panel"><h2>개별 초대장 조회</h2><form className="stats-filters" onSubmit={e=>{e.preventDefault();setPage(1);setApplied({...filters});}}>
        <label>행사 유형<select aria-label="행사 유형" value={filters.kind} onChange={e=>setFilter("kind",e.target.value)}><option value="">전체</option>{Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label>완성 템플릿<select value={filters.template} onChange={e=>setFilter("template",e.target.value)}><option value="">전체</option>{data.templates.filter(r=>r.template).map(r=><option key={r.template} value={r.template}>{r.name}</option>)}</select></label>
        <label>회원<input placeholder="회원명 또는 ID" value={filters.member} onChange={e=>setFilter("member",e.target.value)}/></label><label>초대장 검색<input placeholder="제목·주소·ID" value={filters.search} onChange={e=>setFilter("search",e.target.value)}/></label>
        <label>정렬<select value={filters.sort} onChange={e=>setFilter("sort",e.target.value)}>{[["published","최근 발행일"],["views","조회수"],["shares","공유 합계"],["visitors","순 방문자 추정"],["kakao","카카오톡 클릭"],["copies","링크 복사"]].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button type="submit">검색</button>
      </form><Table heads={["초대장","회원","행사 유형","템플릿","발행일","조회수","순 방문자 추정","카카오톡 클릭","링크 복사","공유 합계"]} rows={data.invitations.map(r=>[<button key={r.id} type="button" className="stats-title-link" onClick={()=>setDetail(r)}>{r.title||r.slug}</button>,r.member||r.owner_id,kinds[r.kind]||r.kind,r.template_name,date(r.published_at),...["views","visitors","kakao","copies"].map(k=>detailValue(r[k])),detailValue(shareClicks(r))])}/>
      <div className="stats-pages"><button type="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>이전</button><span>{page} 페이지 · {fmt(data.invitationCount)}건</span><button type="button" disabled={page*50>=data.invitationCount} onClick={()=>setPage(p=>p+1)}>다음</button></div>
      <h2>검색 대상 일별 방문 추이</h2><Bars items={data.invitationDaily.map(r=>[r.day,r.views])}/><p className="stats-note">순 방문자는 브라우저 일별 세션 추정치입니다. 공유 클릭은 수신 인원과 다릅니다.</p></section></>}
      {tab==="운영 비용"&&<><Cards items={[["이번 달 API 사용량",fmt(usage.calls)],["월간 한도",fmt(usage.limit)],["사용률",usage.percent.toFixed(1)+"%"],["총 잔여량",fmt(usage.remaining)],["구매 복귀 예약분",fmt(usage.reserve)],["일반 조회 가능 잔여량",fmt(usage.generalRemaining)]]}/><section className="stats-panel"><h2>스마트스토어 API 사용량</h2><div className="stats-usage-meter"><i style={{width:Math.min(100,usage.percent)+"%"}}/></div><p className="stats-note">이번 달 {fmt(usage.calls)} / {fmt(usage.limit)}회 · 일반 조회 한도 {fmt(usage.limit-usage.reserve)}회</p><VerticalChart rows={[...data.usage].reverse().map(r=>({label:r.month_start.slice(0,7),calls:r.calls}))} series={[{key:"calls",label:"호출 횟수"}]} label="월별 API 호출량"/><Table heads={["월 (KST)","호출 횟수"]} rows={data.usage.map(r=>[r.month_start.slice(0,7),fmt(r.calls)])}/><p className="stats-note">저장된 호출 횟수만 조회합니다. 외부 서비스 비용 및 광고비 자동 연동은 추후 구현 예정입니다.</p></section></>}
    </>}
    {detail&&<InvitationDetail row={detail} dates={dates} onClose={()=>setDetail(null)}/>}
  </main>;
}
