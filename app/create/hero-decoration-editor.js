"use client";

import PhotoFilePicker from "../../components/photo-file-picker";
import { applyHeroDecorOverride, heroDecorLabel, HERO_DECOR_RANGES } from "../../lib/hero-decor-overrides.mjs";

const ranges = [
  ["x", "가로 위치", 1], ["y", "세로 위치", 1], ["width", "크기", 1],
  ["rotation", "회전", 1], ["opacity", "투명도", 0.01],
];

export default function HeroDecorationEditor({ layers, overrides, assets, disabled, uploadTarget, onUpload, onChange }) {
  if (!layers.length) return null;
  return <div className="form-section">
    <h3>표지 장식 이미지</h3>
    {layers.map(layer => {
      const override = overrides?.[layer.id] || {};
      const rendered = applyHeroDecorOverride(layer, override);
      const label = heroDecorLabel(layer);
      const image = override.url || assets?.[layer.assetId];
      return <fieldset key={layer.id} disabled={disabled} style={{ border: "1px solid #eadfd8", borderRadius: 10, padding: 12, margin: "0 0 10px", minWidth: 0 }}>
        <legend>{label}</legend>
        {image && <img src={image} alt={label} loading="lazy" style={{ width: 92, height: 76, objectFit: "contain" }} />}
        <PhotoFilePicker registered={Boolean(override.url)} uploading={uploadTarget === `decor:${layer.id}`}
          aria-label={`${label} 이미지`} accept="image/jpeg,image/png,image/webp" onChange={event => onUpload(event, layer.id)} disabled={disabled} />
        <p>※ 표지 배경이 흰색이 아닌 경우, 배경이 투명한 PNG 또는 WebP 이미지를 사용하면 더욱 자연스럽게 표현됩니다.</p>
        <label><input type="checkbox" checked={rendered.visible !== false}
          onChange={event => onChange(layer.id, current => ({ ...current, visible: event.target.checked }))} /> 이미지 표시</label>
        <details>
          <summary>위치·크기 편집</summary>
          {ranges.map(([key, title, step]) => <label key={key} style={{ display: "grid", margin: "8px 0" }}>
            {title} · {key === "opacity" ? `${Math.round(rendered[key] * 100)}%` : `${rendered[key]}${key === "rotation" ? "°" : "%"}`}
            <input type="range" min={HERO_DECOR_RANGES[key][0]} max={HERO_DECOR_RANGES[key][1]} step={step} value={rendered[key]}
              onChange={event => onChange(layer.id, current => ({ ...current, [key]: event.target.valueAsNumber }))} />
          </label>)}
          <button type="button" className="save-button" onClick={() => onChange(layer.id, ({ url, visible }) => ({
            ...(url ? { url } : {}), ...(visible === undefined ? {} : { visible }),
          }))}>편집 설정 초기화</button>
        </details>
        <button type="button" className="save-button" onClick={() => onChange(layer.id, ({ url, ...rest }) => ({ ...rest, visible: true }))}>샘플 이미지 복원</button>
        {override.url && <button type="button" className="save-button" onClick={() => onChange(layer.id, ({ url, ...rest }) => ({ ...rest, visible: false }))}>사용자 이미지 삭제</button>}
      </fieldset>;
    })}
  </div>;
}
