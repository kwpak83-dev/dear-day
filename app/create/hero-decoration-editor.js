"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import PhotoFilePicker from "../../components/photo-file-picker";
import { applyHeroDecorOverride, heroDecorLabel, isHeroDecorAddition, HERO_DECOR_RANGES } from "../../lib/hero-decor-overrides.mjs";
import { useEditorPopupState } from "../../lib/editor-popup-history";

const ranges = [
  ["x", "가로 위치", 1], ["y", "세로 위치", 1], ["width", "크기", 1],
  ["rotation", "회전", 1], ["opacity", "투명도", 0.01],
];

export default function HeroDecorationEditor({ presetId, layers, overrides, assets, disabled, uploadTarget, onUpload, onChange, preview }) {
  const [editingId, setEditingId, managedHistory] = useEditorPopupState(null, "hero-decoration");
  const editingLayer = layers.find(layer => layer.id === editingId && (!isHeroDecorAddition(layer) || overrides?.[layer.id]?.url));
  useEffect(() => {
    if (editingId && !editingLayer) setEditingId(null);
  }, [editingId, editingLayer]);
  useEffect(() => {
    if (!editingLayer) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const escape = event => { if (event.key === "Escape") setEditingId(null); };
    if (!managedHistory) window.addEventListener("keydown", escape);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", escape); };
  }, [Boolean(editingLayer), managedHistory]);
  const [additionDisclosure, setAdditionDisclosure] = useState(null);
  const replacementLayers = layers.filter(layer => !isHeroDecorAddition(layer));
  const additionLayers = layers.filter(isHeroDecorAddition);
  const hasAddedImage = additionLayers.some(layer => Boolean(overrides?.[layer.id]?.url));
  const additionsExpanded = Boolean(editingLayer && isHeroDecorAddition(editingLayer)) ||
    (additionDisclosure && additionDisclosure.presetId === presetId ? additionDisclosure.expanded : hasAddedImage);
  if (!layers.length) return null;
  const renderLayer = (layer, index) => {
      const addition = isHeroDecorAddition(layer);
      const additionIndex = index;
      const override = overrides?.[layer.id] || {};
      const rendered = applyHeroDecorOverride(layer, override);
      const label = heroDecorLabel(layer, addition ? `추가 이미지 ${additionIndex + 1}` : undefined);
      const empty = addition && !override.url;
      const image = override.url || (!addition ? assets?.[layer.assetId] : undefined);
      return <div key={layer.id}>
        <fieldset className="dd-hero-decor-card" disabled={disabled} style={{ border: "1px solid #eadfd8", borderRadius: 10, padding: 12, margin: "0 0 10px", minWidth: 0 }}>
        <legend>{label}</legend>
        {image && <img src={image} alt={label} loading="lazy" style={{ width: 92, height: 76, objectFit: "contain" }} />}
        <PhotoFilePicker registered={Boolean(override.url)} uploading={uploadTarget === `decor:${layer.id}`}
          emptyAction={addition ? "+ 이미지 추가하기" : undefined} aria-label={`${label} 이미지`} accept="image/jpeg,image/png,image/webp" onChange={event => onUpload(event, layer.id)} disabled={disabled} />
        <p className="dd-hero-decor-help">※ 표지 배경이 흰색이 아닌 경우, 배경이 투명한 PNG 또는 WebP 이미지를 사용하면 더욱 자연스럽게 표현됩니다.</p>
        {!empty && <>
        <label className="dd-hero-decor-visible"><input type="checkbox" checked={rendered.visible !== false}
          onChange={event => onChange(layer.id, current => ({ ...current, visible: event.target.checked }))} /> 이미지 표시</label>
        <button type="button" className="dd-hero-decor-launch" onClick={() => setEditingId(layer.id)}>위치·크기 편집하기 <span aria-hidden="true">›</span></button>
        <div className="dd-hero-decor-actions">
          {!addition && <button type="button" onClick={() => onChange(layer.id, ({ url, ...rest }) => ({ ...rest, visible: true }))}>샘플 이미지 복원</button>}
          {override.url && <button type="button" className="is-danger" onClick={() => onChange(layer.id, ({ url, ...rest }) => addition ? {} : ({ ...rest, visible: false }))}>사용자 이미지 삭제</button>}
        </div>
        </>}
        {!empty && editingId === layer.id && createPortal(<div className="dd-hero-text-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setEditingId(null); }}>
          <section className="dd-hero-text-modal dd-hero-wording-modal dd-hero-decor-modal" role="dialog" aria-modal="true" aria-label={label + " 편집"}>
            <header className="dd-hero-text-modal-header"><strong>{label} 편집</strong><button type="button" aria-label="편집 닫기" onClick={() => setEditingId(null)}>✕</button></header>
            <div className="dd-hero-text-modal-preview">{preview}</div>
            <div className="dd-hero-text-modal-controls">
              <div className="dd-hero-wording-scroll">
                <fieldset disabled={disabled} className="dd-hero-decor-sliders">
                  {ranges.map(([key, title, step]) => <label key={key}>
                    {title} · {key === "opacity" ? `${Math.round(rendered[key] * 100)}%` : `${rendered[key]}${key === "rotation" ? "°" : "%"}`}
                    <input type="range" min={HERO_DECOR_RANGES[key][0]} max={HERO_DECOR_RANGES[key][1]} step={step} value={rendered[key]} onChange={event => onChange(layer.id, current => ({ ...current, [key]: event.target.valueAsNumber }))} />
                  </label>)}
                  <button type="button" className="dd-hero-user-text-reset" onClick={() => onChange(layer.id, ({ url, visible }) => ({
                    ...(url ? { url } : {}), ...(visible === undefined ? {} : { visible }),
                  }))}>편집 설정 초기화</button>
                </fieldset>
              </div>
              <nav className="dd-hero-text-modal-nav"><button type="button" className="is-primary" onClick={() => setEditingId(null)}>조정 완료</button></nav>
            </div>
          </section>
        </div>, document.body)}
      </fieldset></div>;
  };
  return <div className="form-section">
    <h3>표지 장식 이미지</h3>
    {replacementLayers.map(renderLayer)}
    {additionLayers.length > 0 && <div>
      <label className="dd-hero-decor-visible">
        <input type="checkbox" checked={additionsExpanded} disabled={disabled}
          onChange={event => setAdditionDisclosure({ presetId, expanded: event.target.checked })} /> 추가 이미지 사용
      </label>
      <p className="dd-hero-decor-help">원하는 이미지나 로고를 최대 {additionLayers.length}개까지 추가할 수 있어요. (선택 사항) 접어도 등록된 이미지는 유지돼요.</p>
      {additionsExpanded && additionLayers.map(renderLayer)}
    </div>}
  </div>;
}
