"use client";
import { useEffect,useRef,useState } from "react";
import { openSmartstorePurchase } from "../../../lib/smartstore-config";
import { parseInvitationComparisonWidth } from "../../../lib/invitation-preview-layout.mjs";
import TemplatePreviewCanvas from "../../../components/invitation/template-preview-canvas";
import InvitationRenderer from "../../../components/invitation/invitation-renderer";
import ShareActions from "../../../components/share-actions";
import InvitationMap from "../../../components/invitation/invitation-map";
import DearDayBrandFooter from "../../../components/invitation/dearday-brand-footer";
import AccountCopy from "../../invite/[slug]/account-copy";
import TransportGuide from "../../../components/invitation/transport-guide";
import ParentsIntro from "../../../components/invitation/parents-intro";
import GrowthTimeline from "../../../components/invitation/growth-timeline";
import ExtendedEventInfo from "../../../components/invitation/extended-event-info";
import InvitationNotice from "../../invite/[slug]/invitation-notice";
import { sampleContentToInvitation, completedTemplateCategoryToEventKind } from "../../../lib/completed-template-sample";
import OptionalInvitationSections from "../../invite/[slug]/optional-invitation-sections";
import Gallery from "../../invite/[slug]/gallery";
import PublishedInvitationLoading from "../../invite/[slug]/published-invitation-loading";
import { normalizeNotice } from "../../../lib/invitation-notice";
function Tail({invitation,eventTypeConfig}){const gallery=(invitation.galleryImages||[]).map((url,i)=>({id:`sales-preview-${i}`,url}));return <div className="public-invitation-sections"><Gallery photos={gallery} idPrefix="sales-template-gallery" title={eventTypeConfig?.fields?.gallery?.label||"우리의 순간들"} /><TransportGuide invitation={invitation} title={eventTypeConfig?.fields?.transport?.label||"교통·주차"} /><AccountCopy invitation={invitation} eventKind={invitation.eventKind} eventTypeConfig={eventTypeConfig}/><OptionalInvitationSections invitation={invitation} eventTypeConfig={eventTypeConfig} previewMode="sales-preview"/><DearDayBrandFooter/></div>}
export default function TemplatePreviewPage({params}){
 const [state,setState]=useState({loading:true,error:"",data:null,eventTypeConfigs:[]});
 const [comparisonWidth,setComparisonWidth]=useState(undefined);
 useEffect(()=>{setComparisonWidth(parseInvitationComparisonWidth(new URLSearchParams(window.location.search).get("previewWidth")));},[]);
 const [noticeDismissed,setNoticeDismissed]=useState(false);
 const [previewToast,setPreviewToast]=useState("");
 const previewToastTimer=useRef(null);
 useEffect(()=>()=>window.clearTimeout(previewToastTimer.current),[]);
 const showPreviewToast=()=>{window.clearTimeout(previewToastTimer.current);setPreviewToast("미리보기에서는 사용할 수 없는 기능입니다.");previewToastTimer.current=window.setTimeout(()=>setPreviewToast(""),2500);};
 const blockPreviewAction=(event)=>{
  const target=event.target instanceof Element ? event.target : event.target?.parentElement;
  const action=target?.closest('a[href^="tel:"],a[href^="sms:"],.invitation-navigation-links a');
  if(!action || !event.currentTarget.contains(action))return;
  event.preventDefault();event.stopPropagation();showPreviewToast();
 };
 useEffect(()=>{let alive=true;(async()=>{try{const p=await params;const [r,typesR]=await Promise.all([fetch(`/api/templates/collection/${encodeURIComponent(p.key)}`,{cache:"no-store"}),fetch("/api/event-types",{cache:"no-store"})]);const [j,typesJ]=await Promise.all([r.json(),typesR.json()]);if(!r.ok)throw new Error(j.error);if(alive)setState({loading:false,error:"",data:j,eventTypeConfigs:Array.isArray(typesJ.types)?typesJ.types:[]});}catch(e){if(alive)setState({loading:false,error:e.message,data:null,eventTypeConfigs:[]});}})();return()=>{alive=false;};},[params]);
 if(state.loading)return <PublishedInvitationLoading preview />;
 if(state.error)return <main style={{padding:40,textAlign:"center"}}>{state.error}</main>;
 const {item,templateConfig,templateAssets}=state.data,eventKind=completedTemplateCategoryToEventKind(item.category),eventTypeConfig=state.eventTypeConfigs.find(x=>x.kind===eventKind)||null;
 const invitation=sampleContentToInvitation(item.sample_content,item.category,{coverPhotoUrl:templateAssets?.heroPhotoUrl||item.sample_content?.hero_image_url||"",templateId:item.body_template_id,heroPresetId:item.hero_preset_id});
 const notice=normalizeNotice(invitation.notice);
 const hasOpeningNotice=notice.enabled && Boolean(notice.title) && Boolean(notice.body) && eventTypeConfig?.fields?.notice?.state!=="none";
 const introReady=!hasOpeningNotice || noticeDismissed;
 const waitForIntroLayout=hasOpeningNotice && noticeDismissed && templateConfig?.hero?.intro?.enabled && Boolean(templateConfig.hero.intro.text?.trim());
 const make=()=>{window.localStorage.setItem("dear-day-template-start",JSON.stringify({completedTemplateId:item.id,templateKey:item.template_key,eventKind,heroPresetId:item.hero_preset_id,templateId:item.body_template_id}));window.location.assign("/create?template="+encodeURIComponent(item.template_key));};
 return <main style={{touchAction:"pan-x pan-y",minHeight:"100vh",background:"#f7f4f2",padding:"18px 12px 100px"}}>
  <div className="dd-template-preview-header"><a href="/templates" style={{color:"#555555",fontWeight:700,textDecoration:"none"}}>← 컬렉션</a><div style={{textAlign:"right"}}><strong>{item.name}</strong>{comparisonWidth && <small style={{display:"block"}}>비교 기준 {comparisonWidth}px</small>}</div></div>
<div onClickCapture={blockPreviewAction} onKeyDownCapture={(event)=>{if(event.key==="Enter" || event.key===" ")blockPreviewAction(event);}}><TemplatePreviewCanvas matchPublicViewport desktopFixedWidth renderWidth={comparisonWidth} canvasClassName={waitForIntroLayout ? "dd-template-preview-await-intro" : ""}>{hasOpeningNotice && <InvitationNotice pagePortal notice={invitation.notice} slug={`sales-template-preview-${item.id || item.template_key}`} imageUrl={invitation.notice?.imagePath||null} preview autoOpen onClose={()=>setNoticeDismissed(true)} />}{introReady && <InvitationRenderer invitation={invitation} eventKind={eventKind} eventTypeConfig={eventTypeConfig} templateId={item.body_template_id} templateConfig={templateConfig} templateAssets={templateAssets} placeActions={<><div className="public-address-copy"><button type="button" disabled>주소 복사</button></div><InvitationMap address={invitation.venueAddress} venue={invitation.venue} staticView /></>}><><ParentsIntro invitation={invitation} eventKind={eventKind} eventTypeConfig={eventTypeConfig}/><GrowthTimeline invitation={invitation} eventKind={eventKind} eventTypeConfig={eventTypeConfig}/><ExtendedEventInfo invitation={invitation} eventTypeConfig={eventTypeConfig}/><Tail invitation={invitation} eventTypeConfig={eventTypeConfig}/><ShareActions previewOnly className="public-share-copy" path={`/templates/${encodeURIComponent(item.template_key)}`} title={`${item.name} | DearDay 템플릿 미리보기`} text="DearDay 템플릿 미리보기를 확인해 주세요." /></></InvitationRenderer>}</TemplatePreviewCanvas></div>
  {previewToast && <div role="status" aria-live="polite" style={{position:"fixed",left:"50%",bottom:"calc(max(12px, env(safe-area-inset-bottom)) + 190px)",transform:"translateX(-50%)",zIndex:10050,maxWidth:"calc(100vw - 32px)",width:"max-content",boxSizing:"border-box",padding:"12px 18px",borderRadius:12,background:"rgba(35,35,35,.92)",color:"#fff",fontSize:13,textAlign:"center",boxShadow:"0 5px 18px #0003",pointerEvents:"none"}}>{previewToast}</div>}
  <a className="dd-sales-preview-close" href="/templates" aria-label="템플릿 미리보기 닫기" style={{position:"fixed",right:16,bottom:"calc(max(12px, env(safe-area-inset-bottom)) + 128px)",zIndex:51,display:"inline-flex",alignItems:"center",justifyContent:"center",minHeight:32,padding:"6px 12px",borderRadius:999,background:"#333",border:"1px solid #333",color:"#fff",fontFamily:"Pretendard, sans-serif",fontSize:11,fontWeight:500,lineHeight:"18px",textDecoration:"none",boxShadow:"0 2px 8px rgba(0,0,0,.09)"}}>닫기</a>
  <div style={{position:"fixed",left:0,right:0,bottom:0,padding:"12px 16px",background:"rgba(255,255,255,.96)",borderTop:"1px solid #eee",zIndex:50}}>
    <div style={{display:"grid",gridTemplateColumns:"minmax(0,2fr) minmax(0,3fr)",gap:8,width:"min(390px,100%)",margin:"0 auto"}}>
      <button type="button" onClick={()=>openSmartstorePurchase({kind:eventKind})} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:5,minWidth:0,height:52,boxSizing:"border-box",border:"1px solid #C8B6A6",borderRadius:12,padding:"0 4px",background:"#fff",color:"#594B40",fontSize:"clamp(11px,3.3vw,14px)",fontWeight:700,whiteSpace:"nowrap",cursor:"pointer"}}><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" style={{flexShrink:0}}><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V6Z"/><path d="M15 6v12" strokeDasharray="2 2"/></svg>이용권 구매</button>
      <button type="button" onClick={make} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:5,minWidth:0,height:52,boxSizing:"border-box",border:"1px solid #594B40",borderRadius:12,padding:"0 4px",background:"#594B40",color:"#fff",boxShadow:"0 4px 10px rgba(0,0,0,.12)",fontSize:"clamp(11px,3.3vw,14px)",fontWeight:700,whiteSpace:"nowrap",cursor:"pointer"}}>이 디자인으로 제작<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" style={{transform:"translateY(-2px)",flexShrink:0}}><path d="M2.5 9 12 3l9.5 6v12h-19V9Z" fill="#F7DDD5" stroke="#C99487" strokeWidth="1.1"/><path d="M3 9 12 16l9-7" stroke="#C99487" strokeWidth="1.1"/><path d="m3 21 7-6m11 6-7-6" stroke="#C99487" strokeWidth="1.1"/><path d="M12 12.5c-3.2-2.6-4.5-3.8-4.5-5.3 0-1.2.9-2 2-2 1.1 0 1.9.6 2.5 1.4.6-.8 1.4-1.4 2.5-1.4s2 .8 2 2c0 1.5-1.3 2.7-4.5 5.3Z" fill="#E9A49A"/><path d="M3 21 12 14.5 21 21H3Z" fill="#F2CFC6" stroke="#C99487" strokeWidth="1.1"/></svg></button>
    </div>
  </div>
 </main>;
}
