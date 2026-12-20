import test from "node:test";
import assert from "node:assert/strict";
import { HERO_WORDING_FONT_IDS, BODY_TITLE_FONT_IDS, heroWordingFontChoices, selectedHeroWordingFontId, applyHeroWordingFont } from "../lib/hero-wording-fonts.js";
import { composeHeroTextLayers } from "../lib/hero-text-binding.js";
import { invitationFontStylesheets } from "../lib/invitation-local-fonts.js";

const layer = { id: "title", fontId: "great-vibes", text: "행사에 초대합니다", fontWeight: 700 };
test("21 registered choices, no duplicate default, all samples have stylesheet", () => {
  assert.equal(BODY_TITLE_FONT_IDS.length, 18);
  assert.equal(HERO_WORDING_FONT_IDS.length, 21);
  const choices = heroWordingFontChoices({...layer,fontId:"cinzel"});
  assert.equal(choices.length,22);
  assert.equal(choices[0].id,"");
  assert.equal(choices[0].fontId,"cinzel");
  assert.equal(heroWordingFontChoices(layer).length,21);
  for (const font of choices) {
    assert.ok(font.sample);
    assert.equal(invitationFontStylesheets({hero:{textLayers:[{fontId:font.fontId||font.id,text:font.sample}]}}).length,1);
  }
  assert.ok(heroWordingFontChoices(layer,{fontId:"cinzel"}).some(font=>font.id==="cinzel"));
});
test("font changes and reset preserve other style and text settings", () => {
  const initial={heroPresetId:"hero-a",heroLayerOverridesPresetId:"hero-a",heroLayerOverrides:{title:{x:33,fontSize:28,visible:false},other:{y:22}},heroTextOverrides:{title:"직접 입력"}};
  const changed=applyHeroWordingFont(initial,layer,"hahmlet");
  assert.equal(selectedHeroWordingFontId(layer,changed.heroLayerOverrides.title),"hahmlet");
  assert.deepEqual(changed.heroLayerOverrides.title,{x:33,fontSize:28,visible:false,fontId:"hahmlet"});
  const composed=composeHeroTextLayers([layer],JSON.parse(JSON.stringify(changed)))[0];
  assert.equal(composed.fontId,"hahmlet");
  assert.equal(composed.text,"직접 입력");
  assert.deepEqual(applyHeroWordingFont(changed,layer,""),initial);
  assert.equal(applyHeroWordingFont(initial,layer,"invalid"),initial);
});
test("preset-scoped overrides do not leak", () => {
  const initial={heroPresetId:"hero-b",heroLayerOverridesPresetId:"hero-a",heroLayerOverrides:{title:{x:33},other:{y:22}}};
  const changed=applyHeroWordingFont(initial,layer,"water-brush");
  assert.equal(changed.heroLayerOverridesPresetId,"hero-b");
  assert.deepEqual(changed.heroLayerOverrides,{title:{fontId:"water-brush"}});
});
