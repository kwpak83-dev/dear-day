import { HERO_FONTS, getHeroFont } from "./hero-fonts.js";
import { activeHeroLayerOverrides } from "./hero-text-binding.js";

export const BODY_TITLE_FONT_IDS = ["nanum-myeongjo","gowun-batang","hahmlet","song-myung","nanum-pen-script","hi-melody","gowun-dodum","cormorant-garamond","great-vibes","dancing-script","bm-euljiro","pocheon-makgeolli","gamja-flower","barlow-condensed-extrabold-italic","kalam-regular","rock-salt","caveat-regular","alex-brush"];
export const HERO_WORDING_FONT_IDS = [...new Set([...BODY_TITLE_FONT_IDS, ...HERO_FONTS.filter(font => font.latinCss).map(font => font.id)])];

export function selectedHeroWordingFontId(layer, overrides = {}) {
  const baseId = layer.fontId ?? "great-vibes";
  return overrides.fontId && overrides.fontId !== baseId ? overrides.fontId : "";
}

export function heroWordingFontChoices(layer, overrides = {}) {
  const base = getHeroFont(layer.fontId ?? "great-vibes");
  const current = selectedHeroWordingFontId(layer, overrides);
  const ids = [...new Set([...HERO_WORDING_FONT_IDS, current].filter(id => id && id !== base.id))];
  return [
    { ...base, id: "", fontId: base.id, name: "템플릿 기본 글꼴", category: base.name, weight: base.weight ?? layer.fontWeight },
    ...ids.map(id => HERO_FONTS.find(font => font.id === id)).filter(Boolean),
  ];
}

export function applyHeroWordingFont(invitation, layer, fontId) {
  if (fontId && !HERO_FONTS.some(font => font.id === fontId)) return invitation;
  const overrides = { ...activeHeroLayerOverrides(invitation) };
  const next = { ...overrides[layer.id] };
  if (!fontId || fontId === (layer.fontId ?? "great-vibes")) delete next.fontId;
  else next.fontId = fontId;
  if (Object.keys(next).length) overrides[layer.id] = next;
  else delete overrides[layer.id];
  return { ...invitation, heroLayerOverridesPresetId: invitation.heroPresetId, heroLayerOverrides: overrides };
}
