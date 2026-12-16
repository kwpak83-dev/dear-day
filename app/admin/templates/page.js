"use client";

import { useEffect, useRef, useState } from "react";
import AdminDesignNav from "../admin-design-nav";
import { getSupabaseBrowserClient } from "../../../lib/supabase/browser";
import TemplateAssets from "./template-assets";
import TemplateVersions from "./template-versions";
import { EVENT_KIND_OPTIONS } from "../../../lib/event-config";

const statusOptions = [["draft", "제작중"], ["on_sale", "사용중"], ["stopped", "사용중지"]];
const emptyForm = { name: "", template_key: "", description: "", event_kind: "wedding", status: "draft", is_visible: false, sort_order: 0 };
const fieldStyle = { display: "grid", gap: 4, minWidth: 0 };
const inputStyle = { width: "100%", boxSizing: "border-box" };
const cardStyle = { border: "1px solid #eadfd8", borderRadius: 14, padding: 16, background: "#fff" };

export default function AdminTemplatesPage() {
  const [state, setState] = useState({ loading: true, error: "", status: 0, templates: [] });
  const [editing, setEditing] = useState(null);
  const [eventFilter,setEventFilter]=useState("all");
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [backgroundSourceTemplateId, setBackgroundSourceTemplateId] = useState("");
  const [notice, setNotice] = useState("");
  const [assetRevision, setAssetRevision] = useState(0);
  const [assetChangesPending, setAssetChangesPending] = useState(false);
  const assetOperations = useRef([]);
  const assetBusy = useRef(false);

  const load = async () => {
    const supabase = getSupabaseBrowserClient();
    const { data: { session } } = supabase ? await supabase.auth.getSession() : { data: {} };
    if (!session) { setState({ loading: false, error: "로그인이 필요합니다.", status: 401, templates: [] }); return; }
    const response = await fetch("/api/admin/templates", { headers: { Authorization: `Bearer ${session.access_token}` } });
    const result = await response.json().catch(() => ({}));
    setState({ loading: false, error: response.ok ? "" : result.error || "템플릿 목록을 불러오지 못했어요.", status: response.status, templates: result.templates || [] });
  };
  useEffect(() => { load().catch(() => setState({ loading: false, error: "템플릿 목록을 불러오지 못했어요.", status: 500, templates: [] })); }, []);

  const openForm = (template = null) => {
    if (editing && (assetOperations.current.length || assetBusy.current)) { setNotice("진행 중인 편집을 저장하거나 취소해 주세요."); return; }
    assetOperations.current = [];
    setAssetChangesPending(false);
    setEditing(template ? template.id : "new");
    setBackgroundSourceTemplateId(state.templates.find((item) => item.id !== template?.id && /spring|blossom|벚꽃|봄/i.test(`${item.template_key} ${item.name}`))?.id || "");
    setForm(template ? { name: template.name, template_key: template.template_key, description: template.description || "", event_kind: template.event_kind || "wedding", status: template.status, is_visible: template.is_visible, sort_order: template.sort_order } : { ...emptyForm });
    setNotice("");
  };
  const save = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (assetBusy.current) { setNotice("Asset 처리가 끝난 뒤 저장해 주세요."); return; }
    setSaving(true); setNotice("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = supabase ? await supabase.auth.getSession() : { data: {} };
      if (!session) { setNotice("로그인이 필요합니다."); return; }
      const response = await fetch("/api/admin/templates", { method: editing === "new" ? "POST" : "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ ...form, template_key: form.template_key.trim(), ...(editing !== "new" ? { id: editing } : { backgroundSourceTemplateId: backgroundSourceTemplateId || null }) }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { setNotice(result.error || "저장하지 못했어요."); return; }
      assetOperations.current = [];
      await load();
      setEditing(null);
      setNotice("템플릿 기본정보를 저장했습니다.");
    } catch { setNotice("저장하지 못했어요. 다시 시도해 주세요."); }
    finally { setSaving(false); }
  };

  const inheritExistingDraft = async () => {
    if (!editing || editing === "new" || saving || !backgroundSourceTemplateId) return;
    const source = state.templates.find(item => item.id === backgroundSourceTemplateId);
    if (!window.confirm(`현재 편집 Draft의 디자인 설정을 "${source?.name || "선택한 템플릿"}" 설정으로 덮어쓸까요? 업로드 Asset은 복사하지 않으며 판매 버전은 변경되지 않습니다.`)) return;
    setSaving(true); setNotice("");
    try {
      const supabase = getSupabaseBrowserClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("로그인이 필요합니다.");
      const response = await fetch("/api/admin/templates", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ action: "inherit-draft-design", templateId: editing, sourceTemplateId: backgroundSourceTemplateId }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "디자인을 상속하지 못했어요.");
      setAssetRevision(value => value + 1);
      setNotice("현재 설정에 디자인을 상속했습니다.");
    } catch (error) { setNotice(error.message || "디자인을 상속하지 못했어요."); }
    finally { setSaving(false); }
  };
  const cancel = async () => {
    if (saving) return;
    if (assetBusy.current) { setNotice("Asset 처리가 끝난 뒤 취소해 주세요."); return; }
    setSaving(true); setNotice("");
    try {
      while (assetOperations.current.length) {
        const operation = assetOperations.current[assetOperations.current.length - 1];
        if (!operation.receipt) throw new Error("Asset 취소 정보가 없어 화면을 닫지 않았어요.");
        const supabase = getSupabaseBrowserClient();
        const { data: { session } } = supabase ? await supabase.auth.getSession() : { data: {} };
        if (!session) throw new Error("다시 로그인한 뒤 취소해 주세요.");
        const response = await fetch("/api/admin/templates/assets", {
          method: "DELETE",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ templateId: editing, receipt: operation.receipt }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Asset 변경을 취소하지 못했어요.");
        assetOperations.current.pop();
      }
      setEditing(null);
    } catch (error) {
      setNotice(error.message || "Asset 변경을 취소하지 못했어요. 다시 시도해 주세요.");
    } finally { setSaving(false); }
  };
  return <main className="dd-admin-theme-page" style={{ maxWidth: editing && editing !== "new" ? 1480 : 880, margin: "0 auto", padding: "32px 16px 64px" }}>
    <p className="section-kicker">ADMIN · BODY THEMES</p><h1>본문 테마 관리</h1><p>본문 배경·장식·색상·Quick Menu를 관리합니다. Hero는 별도 프리셋으로 분리합니다.</p><AdminDesignNav current="body"/>
    {state.loading ? <p>템플릿 목록을 불러오는 중이에요.</p> : state.error ? <section className="my-notice"><p>{state.error}</p>{state.status === 401 && <a className="my-login-button" href="/?login=required&returnUrl=%2Fadmin%2Ftemplates">로그인하기</a>}</section> : <>
      {editing ? <button type="button" className="save-button" disabled={saving} onClick={cancel}>← 템플릿 목록으로</button> : <button type="button" className="save-button" onClick={() => openForm()}>새 템플릿 등록</button>}
      {notice && <p role="status">{notice}</p>}
      {editing && <form className="admin-template-form" onSubmit={save} style={{ ...cardStyle, display: "grid", gap: 12, margin: "16px 0" }}>
        <h2 style={{ margin: 0 }}>{editing === "new" ? "새 템플릿 등록" : "템플릿 수정"}</h2>
        <label style={fieldStyle}>템플릿명<input style={inputStyle} required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label style={fieldStyle}>Template key<input style={inputStyle} required minLength={3} maxLength={80} pattern="[a-z0-9](?:[a-z0-9]|_|-){2,79}" value={form.template_key} disabled={editing !== "new"} onChange={(e) => setForm({ ...form, template_key: e.target.value.trim() })} /></label>
        {editing === "new" && <label style={fieldStyle}>신규 디자인 기본값 <small style={{ fontWeight: 400, color: "#806f66" }}>선택한 템플릿의 저장된 배경 설정만 상속합니다. 업로드 이미지와 Asset은 복사하지 않습니다.</small><select style={inputStyle} value={backgroundSourceTemplateId} onChange={(e)=>setBackgroundSourceTemplateId(e.target.value)}><option value="">기본 설정 없이 시작</option>{state.templates.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        {editing !== "new" && <div style={{ ...cardStyle, display: "grid", gap: 8 }}><strong>현재 설정에 디자인 다시 적용</strong><small>Typography·Colors·버튼·퀵메뉴 등 디자인을 상속합니다. 현재 설정의 해당 항목은 덮어쓰며 업로드 Asset은 복사하지 않습니다.</small><select style={inputStyle} value={backgroundSourceTemplateId} onChange={e=>setBackgroundSourceTemplateId(e.target.value)}><option value="">원본 템플릿 선택</option>{state.templates.filter(item=>item.id!==editing).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select><button type="button" className="save-button" disabled={saving || !backgroundSourceTemplateId} onClick={inheritExistingDraft}>현재 설정에 디자인 상속</button></div>}
        <label style={fieldStyle}>행사 유형<select style={inputStyle} value={form.event_kind||"wedding"} onChange={e=>setForm({...form,event_kind:e.target.value})}>{EVENT_KIND_OPTIONS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label style={fieldStyle}>설명<textarea style={inputStyle} maxLength={2000} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <div style={{display:"grid",gridTemplateColumns:"220px 160px 1fr",gap:8,alignItems:"end"}}><label style={fieldStyle}>상태<select style={inputStyle} value={form.status==="archived"?"stopped":form.status} onChange={e=>setForm({...form,status:e.target.value})}>{statusOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label style={fieldStyle}>정렬순서<input style={inputStyle} type="number" value={form.sort_order} onChange={e=>setForm({...form,sort_order:Number(e.target.value)})}/></label><label style={{paddingBottom:12}}><input type="checkbox" checked={form.is_visible} onChange={(e)=>setForm({ ...form, is_visible: e.target.checked })} /> 사용자 선택에 노출</label></div>
        <label style={fieldStyle}>표시 순서<input style={inputStyle} type="number" min={-10000} max={10000} required value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} /></label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="submit" className="save-button" disabled={saving}>{saving ? "저장 중..." : "저장하기"}</button><button type="button" className="save-button" disabled={saving} onClick={cancel}>취소</button></div>
      </form>}
      {editing === "new" && <p>먼저 템플릿 기본정보를 저장한 뒤 Asset을 등록할 수 있어요.</p>}
      {editing && editing !== "new" && <TemplateVersions key={`versions-${editing}`} templateId={editing} eventKind={form.event_kind || "wedding"} assetRevision={assetRevision} assetChangesPending={assetChangesPending} onWorkflowChange={(changes) => { setForm((current) => ({ ...current, ...changes })); void load(); }} />}
      {editing && editing !== "new" && <TemplateAssets key={`assets-${editing}`} templateId={editing} onOperation={(operation) => { assetOperations.current.push(operation); setAssetRevision((value) => value + 1); }} onPermanentDelete={(assetId) => { assetOperations.current = assetOperations.current.filter((operation) => operation.id !== assetId); setAssetChangesPending(assetOperations.current.length > 0); setAssetRevision((value) => value + 1); }} deletionBlocked={assetChangesPending} onBusyChange={(busy) => { assetBusy.current = busy; }} />}
      {!editing && <><div style={{marginTop:16}}><div id="body-theme-filter-label" style={{marginBottom:8}}>행사 유형 필터</div><div role="group" aria-labelledby="body-theme-filter-label" style={{display:"flex",flexWrap:"wrap",gap:6}}>{[["all","전체"],...EVENT_KIND_OPTIONS].map(([value,label])=><button key={value} type="button" aria-pressed={eventFilter===value} onClick={()=>setEventFilter(value)} style={{padding:"9px 12px",border:"1px solid "+(eventFilter===value?"#203c83":"#cbd5e1"),borderRadius:8,background:eventFilter===value?"#203c83":"#fff",color:eventFilter===value?"#fff":"#192e4d",fontSize:14,fontWeight:600,whiteSpace:"nowrap",cursor:"pointer"}}>{label}</button>)}</div></div>{state.templates.filter(template=>eventFilter==="all"||(template.event_kind||"wedding")===eventFilter).length ? <div className="dd-admin-template-list" style={{ display: "grid", gap: 12, marginTop: 16 }}>{state.templates.filter(template=>eventFilter==="all"||(template.event_kind||"wedding")===eventFilter).map((template) => <article className="dd-admin-template-card" key={template.id} style={cardStyle}><h2 style={{ margin: "0 0 10px", fontSize: 18 }}>{template.name}</h2><dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "6px 10px", margin: "0 0 12px" }}><dt>행사 유형</dt><dd style={{margin:0}}>{EVENT_KIND_OPTIONS.find(([value])=>value===(template.event_kind||"wedding"))?.[1]||template.event_kind}</dd><dt>Template key</dt><dd style={{ margin: 0, overflowWrap: "anywhere" }}>{template.template_key}</dd><dt>상태</dt><dd style={{ margin: 0 }}>{statusOptions.find(([value]) => value === template.status)?.[1] || template.status}</dd><dt>노출</dt><dd style={{ margin: 0 }}>{template.is_visible ? "노출" : "숨김"}</dd></dl><button type="button" className="save-button" onClick={() => openForm(template)}>수정하기</button></article>)}</div> : <p>해당 행사 유형의 본문 테마가 없습니다.</p>}</>}
    </>}
  </main>;
}
