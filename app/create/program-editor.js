"use client";
import { useEffect, useId, useRef, useState } from "react";
import InvitationProgram from "../../components/invitation/invitation-program";
import ProgramIcon, { PROGRAM_ICONS, PROGRAM_ICON_CATEGORIES } from "../../components/invitation/program-icons";
import { normalizeProgram, PROGRAM_LIMITS, PROGRAM_DEFAULTS } from "../../lib/invitation-program";
import { useEditorPopupState } from "../../lib/editor-popup-history";

export default function ProgramEditor({ value, eventKind, onChange, defaultProgram, onRestore }) {
  const program = normalizeProgram(value);
  const titleId = useId();
  const [restoreOpen,setRestoreOpen,managedHistory] = useEditorPopupState(false,"program-restore");
  const restoreButton = useRef(null);
  const restoreCancel = useRef(null);
  const canRestore = program.enabled && Boolean(defaultProgram && onRestore);
  const comparable = value => {
    const normalized = normalizeProgram(value);
    return JSON.stringify({...normalized,items:normalized.items.map(({id,...item})=>item)});
  };
  const restoreDisabled = !canRestore || comparable(program) === comparable(defaultProgram);
  const closeRestore = () => {
    setRestoreOpen(false);
    requestAnimationFrame(()=>restoreButton.current?.focus());
  };
  useEffect(() => {
    if (!restoreOpen) return;
    restoreCancel.current?.focus();
    const escape = event => { if (event.key === "Escape") closeRestore(); };
    if(!managedHistory)document.addEventListener("keydown",escape);
    return () => document.removeEventListener("keydown",escape);
  },[restoreOpen,managedHistory]);
  const [pickerId,setPickerId] = useEditorPopupState(null,"program-clipart");
  const [category,setCategory] = useState("all");
  const [previewOpen,setPreviewOpen] = useEditorPopupState(false,"program-preview");
  const editorRef = useRef(null);
  const resizeTitle = node => { if (!node) return; node.style.height = "auto"; node.style.height = `${node.scrollHeight}px`; };
  useEffect(() => { editorRef.current?.querySelectorAll(".dd-program-title-autosize").forEach(resizeTitle); }, [program.items]);
  const pickerRef = useRef(null);
  const openerRef = useRef(null);
  useEffect(() => { if(!pickerId) return; const escape=e=>{if(e.key==="Escape") setPickerId(null)}; if(!managedHistory)document.addEventListener("keydown",escape); pickerRef.current?.focus(); return ()=>document.removeEventListener("keydown",escape); },[pickerId,managedHistory]);
  useEffect(() => { if (!previewOpen || managedHistory) return; const onKey = e => { if (e.key === "Escape") setPreviewOpen(false); }; document.addEventListener("keydown",onKey); return () => document.removeEventListener("keydown",onKey); },[previewOpen,managedHistory]);
  const closePicker=()=>{setPickerId(null);requestAnimationFrame(()=>openerRef.current?.focus());};
  const commit = next => {
    const normalized = normalizeProgram(next);
    if (JSON.stringify(normalized) !== JSON.stringify(program)) onChange(normalized);
  };
  const patch = values => commit({ ...program, ...values });
  const updateItem = (id, values) => patch({ items: program.items.map(item => item.id === id ? { ...item, ...values } : item) });
  return <div className="dd-program-editor" ref={editorRef}>
    {restoreOpen && canRestore && <div className="modal-backdrop dd-publish-dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)closeRestore();}}>
      <section className="publish-confirm-card dd-publish-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId+"-restore"}>
        <h2 id={titleId+"-restore"}>기본 식순을 복원할까요?</h2>
        <p>현재 작성한 식순·일정이 기본 식순으로 변경됩니다.<br/><strong>기존에 수정한 내용은 사라집니다.</strong></p>
        <div className="dd-publish-dialog-actions">
          <button ref={restoreCancel} type="button" className="dd-publish-dialog-action dd-publish-dialog-secondary" onClick={closeRestore}>취소</button>
          <button type="button" className="dd-publish-dialog-action dd-publish-dialog-primary" onClick={()=>{onRestore();closeRestore();}} disabled={restoreDisabled}>복원하기</button>
        </div>
      </section>
    </div>}
    <div className="form-section dd-program-editor-fields">
        {onRestore ? <div className="form-field"><div className="dd-program-title-row"><label htmlFor={titleId}>제목</label>{canRestore&&<button ref={restoreButton} type="button" className="dd-program-restore-button" disabled={restoreDisabled} onClick={()=>setRestoreOpen(true)}>↶ 기본 식순 복원</button>}</div><input id={titleId} value={program.title} maxLength={PROGRAM_LIMITS.title} placeholder={PROGRAM_DEFAULTS[eventKind]?.title || "행사 일정"} onChange={event => patch({ title: event.target.value })} /></div>
          : <label className="form-field"><span>제목</span><input value={program.title} maxLength={PROGRAM_LIMITS.title} placeholder={PROGRAM_DEFAULTS[eventKind]?.title || "행사 일정"} onChange={event => patch({ title: event.target.value })} /></label>}
        <div className="dd-program-style-chooser"><strong>식순 디자인</strong><div className="dd-program-style-options">{[["editorial","감성 타임라인형","중앙 아이콘 타임라인"],["card","카드형","기존 리스트 디자인"]].map(([id,label,desc])=><button key={id} type="button" aria-pressed={program.style===id} className={program.style===id?"is-selected":""} onClick={()=>patch({style:id})}><span className="dd-program-style-symbol" aria-hidden="true">{id==="card"?"▤":"♧"}</span><strong>{label}</strong></button>)}</div><button type="button" className="dd-program-preview-button" style={{width:"100%",marginTop:10,minHeight:32,padding:"6px 10px",display:"flex",alignItems:"center",justifyContent:"center",gap:6,fontSize:12,lineHeight:"16px",border:"1px solid #b3b3b3",borderRadius:9,background:"#fff",color:"#222",boxShadow:"0 4px 10px rgba(0,0,0,.11), 0 1px 2px rgba(0,0,0,.05)",cursor:"pointer"}} onClick={()=>setPreviewOpen(true)}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg><span>식순 미리보기</span></button></div>
        <div style={{marginTop:10}}><label className="dd-transport-guide-toggle" style={{fontSize:13,fontWeight:500,lineHeight:1.5,display:"flex",alignItems:"center",gap:7}}><input type="checkbox" checked={program.displayMode === "time"} onChange={event => patch({ displayMode: event.target.checked ? "time" : "number" })} /> 시간 입력 사용</label><p style={{fontSize:12,lineHeight:1.5,margin:"5px 0 0",color:"#777"}}>최대 {PROGRAM_LIMITS.items}개까지 등록할 수 있어요. 시간 입력을 꺼도 기존 시간과 식순 내용은 유지됩니다.</p></div>
        {program.items.map((item, index) => <div key={item.id} className="dd-program-editor-item dd-program-editor-item--compact">
          <div className="dd-program-item-leading">
            {<button type="button" className="dd-program-icon-trigger" aria-label={`항목 ${index+1} 클립아트 선택`} onClick={event=>{openerRef.current=event.currentTarget;setCategory("all");setPickerId(item.id)}}>{item.iconId?<ProgramIcon id={item.iconId} size={38}/>:<span>＋<small>클립아트</small></span>}</button>}
            <div className="dd-program-move-controls">
              <button type="button" disabled={index===0} aria-label={`항목 ${index+1} 위로 이동`} onClick={()=>{const items=[...program.items];[items[index-1],items[index]]=[items[index],items[index-1]];patch({items});}}>↑</button>
              <button type="button" disabled={index===program.items.length-1} aria-label={`항목 ${index+1} 아래로 이동`} onClick={()=>{const items=[...program.items];[items[index],items[index+1]]=[items[index+1],items[index]];patch({items});}}>↓</button>
            </div>
          </div>
          <div className={`dd-program-editor-item-fields${program.displayMode === "time" ? " dd-program-editor-item-fields--time" : ""}`}>
            <div className="dd-program-item-heading"><span>항목 {index + 1} 제목</span><button type="button" className="dd-program-delete-button" aria-label={`항목 ${index + 1} 삭제`} onClick={() => patch({ items: program.items.filter(row => row.id !== item.id) })}>삭제</button></div>
            <label className="form-field"><textarea className="dd-program-title-autosize" rows={1} style={{resize:"none",overflow:"hidden",minHeight:0}} value={item.title} maxLength={PROGRAM_LIMITS.itemTitle} onInput={event => resizeTitle(event.currentTarget)} onChange={event => updateItem(item.id, { title: event.target.value })} aria-label={`항목 ${index+1} 제목`} /></label>
            <label className="form-field"><span>항목 {index + 1} 설명 (선택)</span><textarea rows={2} value={item.description || ""} maxLength={PROGRAM_LIMITS.itemDescription} placeholder="제목 아래에 표시할 설명을 입력해 주세요." onChange={event => updateItem(item.id, { description: event.target.value })} aria-label={`항목 ${index+1} 설명`} style={{resize:"none"}} /></label>
            {program.displayMode === "time" && <div className="form-field"><span>항목 {index + 1} 시간</span><div className="dd-time-selects"><select aria-label={`항목 ${index + 1} 시간 선택`} value={/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time || "") ? item.time.slice(0,2) : ""} onChange={event => updateItem(item.id,{time:`${event.target.value}:${/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time || "") ? item.time.slice(3,5) : "00"}`})}><option value="" disabled>시간 선택</option>{Array.from({length:24},(_,hour)=>{const value=String(hour).padStart(2,"0");return <option key={value} value={value}>{hour===0?"밤 12시":hour<12?`오전 ${hour}시`:hour===12?"낮 12시":`오후 ${hour-12}시`}</option>})}</select><select aria-label={`항목 ${index + 1} 분 선택`} value={/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time || "") ? item.time.slice(3,5) : ""} onChange={event => updateItem(item.id,{time:`${/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time || "") ? item.time.slice(0,2) : "12"}:${event.target.value}`})}><option value="" disabled>분 선택</option>{Array.from({length:12},(_,index)=>String(index*5).padStart(2,"0")).concat(/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time || "") && Number(item.time.slice(3,5))%5!==0 ? [item.time.slice(3,5)] : []).sort().map(value=><option key={value} value={value}>{value}분</option>)}</select></div></div>}
          </div>
        </div>)}
        <button type="button" className="dd-program-add-button" disabled={program.items.length >= PROGRAM_LIMITS.items} onClick={() => patch({ items: [...program.items, { id: globalThis.crypto?.randomUUID?.() || `program-${Date.now()}-${Math.random().toString(36).slice(2)}`, title: "", time: "" }] })}>+ 항목 추가</button>
        <button type="button" className="dd-program-preview-button" style={{width:"100%",marginTop:10,minHeight:32,padding:"6px 10px",display:"flex",alignItems:"center",justifyContent:"center",gap:6,fontSize:12,lineHeight:"16px",border:"1px solid #b3b3b3",borderRadius:9,background:"#fff",color:"#222",boxShadow:"0 4px 10px rgba(0,0,0,.11), 0 1px 2px rgba(0,0,0,.05)",cursor:"pointer"}} onClick={()=>setPreviewOpen(true)}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg><span>식순 미리보기</span></button>
    </div>
    {previewOpen && <div role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setPreviewOpen(false)}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(0,0,0,.55)",display:"flex",alignItems:"center",justifyContent:"center",padding:"16px"}}><section role="dialog" aria-modal="true" aria-label="식순 미리보기" style={{background:"#fff",width:"min(100%,430px)",maxHeight:"min(90dvh,800px)",borderRadius:22,display:"flex",flexDirection:"column",overflow:"hidden",boxShadow:"0 16px 50px rgba(0,0,0,.22)"}}><header style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"16px 20px",borderBottom:"1px solid #eee"}}><strong>식순 미리보기</strong><button type="button" onClick={()=>setPreviewOpen(false)} aria-label="미리보기 닫기" style={{border:0,background:"transparent",fontSize:26,cursor:"pointer"}}>×</button></header><div className={`dd-program-preview-content invitation-bottom-sheet--program${program.style === "editorial" ? " invitation-bottom-sheet--program-editorial" : ""}`} style={{overflowY:"auto",overscrollBehavior:"contain",padding:0}}>{program.items.some(item=>item.title.trim())?<InvitationProgram program={{...program,enabled:true}} eventKind={eventKind}/>:<p style={{padding:28,textAlign:"center",color:"#777"}}>식순 항목을 입력하면 미리보기가 표시됩니다.</p>}</div></section></div>}
    {pickerId && <div className="dd-program-icon-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)closePicker()}}><section className="dd-program-icon-picker" role="dialog" aria-modal="true" aria-label="클립아트 선택" tabIndex={-1} ref={pickerRef}><header><strong>클립아트 선택</strong><button type="button" onClick={closePicker} aria-label="닫기">×</button></header><div className="dd-program-icon-categories">{PROGRAM_ICON_CATEGORIES.map(cat=><button type="button" key={cat.id} aria-pressed={category===cat.id} onClick={()=>setCategory(cat.id)}>{cat.label}</button>)}</div><div className="dd-program-icon-grid"><button type="button" onClick={()=>{updateItem(pickerId,{iconId:""});closePicker()}}><span className="dd-program-no-icon">없음</span><small>아이콘 없음</small></button>{PROGRAM_ICONS.filter(icon=>category==="all"||icon.category===category||(category==="concert"&&["microphone","music"].includes(icon.id))).map(icon=><button type="button" key={icon.id} aria-pressed={program.items.find(item=>item.id===pickerId)?.iconId===icon.id} onClick={()=>{updateItem(pickerId,{iconId:icon.id});closePicker()}}><ProgramIcon id={icon.id} size={37} lazy/><small>{icon.label}</small></button>)}</div></section></div>}
  </div>;
}
