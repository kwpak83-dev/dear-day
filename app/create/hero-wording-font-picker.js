"use client";

import { heroWordingFontChoices, selectedHeroWordingFontId } from "../../lib/hero-wording-fonts";
import { invitationFontStylesheets } from "../../lib/invitation-local-fonts";

export default function HeroWordingFontPicker({ layer, overrides, onClose, onSelect }) {
  const choices = heroWordingFontChoices(layer, overrides);
  const selected = selectedHeroWordingFontId(layer, overrides);
  const stylesheets = invitationFontStylesheets({
    hero: { textLayers: choices.map(font => ({ fontId: font.fontId || font.id, text: font.sample })) },
  });
  return <div className="dd-body-font-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
    {stylesheets.map(href=><link key={href} rel="stylesheet" href={href}/>)}
    <section className="dd-body-font-modal" role="dialog" aria-modal="true" aria-labelledby="dd-hero-wording-font-title">
      <header className="dd-body-font-modal-header">
        <div><strong id="dd-hero-wording-font-title">표지 글꼴 선택</strong><p>예시 글씨를 눌러 바로 적용하세요.</p></div>
        <button type="button" aria-label="글꼴 선택 닫기" autoFocus onClick={onClose}>×</button>
      </header>
      <div className="dd-body-font-modal-scroll"><div className="dd-body-font-modal-grid">
        {choices.map(font=><button key={font.id||"default"} type="button" className={`dd-body-font-card${selected===font.id?" is-selected":""}`} aria-pressed={selected===font.id} onClick={()=>onSelect(font.id)}>
          <span className="dd-body-font-card-name">{font.name}</span>
          <span className="dd-body-font-card-category">{font.category}</span>
          <span className="dd-body-font-card-sample" style={{fontFamily:font.family,fontWeight:font.weight||400,fontStyle:font.style||"normal"}}>{font.sample}</span>
          {selected===font.id&&<span className="dd-body-font-card-selected">✓ 선택됨</span>}
        </button>)}
      </div></div>
    </section>
  </div>;
}
