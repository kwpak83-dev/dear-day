import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { normalizeTemplateConfig } from "../lib/template-config.js";
import { HERO_FONTS } from "../lib/hero-fonts.js";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const route = read("app/api/admin/hero-presets/route.js");
// Execute the actual pure save validation without loading Next or Supabase.
const fields = new Function("HERO_FONTS",
  route.slice(route.indexOf("const statuses ="), route.indexOf("async function getAdmin"))
  + route.slice(route.indexOf("const decimal="), route.indexOf("export async function GET"))
  + "\nreturn fields;"
)(HERO_FONTS);
const base = {
  mode: "frame", aspectRatio: "4:5", positionX: 50, positionY: 50, textYPercent: 50,
  scheduleFontSize: 11, zoom: 1, overlayColor: "#000000", overlayOpacity: 0,
  headerVisible: true, mastheadVisible: true, mastheadText: "",
  display: Object.fromEntries(["eyebrow","eventLabel","title","relations","detail","note","schedule","venue"].map(key => [key,true])),
};
const frame = { shape:"circle", width:35, height:35, x:47.1, y:52.3, borderColor:"#ffffff", borderWidth:0, shadow:false, shadowBlur:12, imageX:50, imageY:50 };
const slot = { id:"photo1", role:"general", x:50, y:50, width:45, height:45, imageX:50, imageY:50, radius:12, borderWidth:0, borderColor:"#ffffff", shadow:false, shadowBlur:12, rotation:0 };
const body = config => ({ name:"Zoom test", preset_key:"zoom-test", description:"", status:"draft", is_visible:false, sort_order:0, event_kind:"wedding", config });

test("frame and slot zoom values pass admin save validation and survive JSON and normalization", () => {
  for (const imageZoom of [0.1,0.15,0.5,0.95,1,2,3]) {
    const config = {...base, photoFrame:{...frame,imageZoom}, photoLayers:[{...slot,imageZoom}]};
    const saved = fields(body(config));
    assert.ok(saved, "save accepts " + imageZoom);
    const restored = normalizeTemplateConfig({hero:JSON.parse(JSON.stringify(saved.config))}).hero;
    assert.equal(restored.photoFrame.imageZoom,imageZoom);
    assert.equal(restored.photoLayers[0].imageZoom,imageZoom);
    assert.equal(restored.photoFrame.x,47.1);
    assert.equal(restored.photoFrame.width,35);
  }
});

test("invalid zoom values are rejected on save and normalize to the existing default", () => {
  for (const imageZoom of [0,0.05,-1,3.05,Infinity,NaN,"0.5",null]) {
    assert.equal(fields(body({...base,photoFrame:{...frame,imageZoom}})),null);
    assert.equal(fields(body({...base,photoLayers:[{...slot,imageZoom}]})),null);
    const hero = normalizeTemplateConfig({hero:{...base,photoFrame:{...frame,imageZoom},photoLayers:[{...slot,imageZoom}]}}).hero;
    assert.equal(hero.photoFrame.imageZoom,1);
    assert.equal(hero.photoLayers[0].imageZoom,1);
  }
  assert.ok(fields(body({...base,photoFrame:frame})));
  assert.equal(normalizeTemplateConfig({hero:{...base,photoFrame:frame,photoLayers:[slot]}}).hero.photoFrame.imageZoom,1);
  assert.equal(normalizeTemplateConfig({hero:{...base,photoLayers:[slot]}}).hero.photoLayers[0].imageZoom,1);
});

test("slot overrides retain the preset zoom for focus-only adjustments and accept the slider range", () => {
  const source = read("components/invitation/invitation-renderer.js");
  const apply = new Function("normalizedConfig","invitation",
    source.slice(source.indexOf("const slotAdjustments ="),source.indexOf("// Apply per-invitation choices"))
    + "\nreturn normalizedConfig.hero.photoLayers[0];");
  const render = override => apply(normalizeTemplateConfig({hero:{...base,photoLayers:[{...slot,imageZoom:0.25}]}}),
    {heroSlotAdjustments: override === undefined ? {} : {photo1:override}});
  assert.equal(render().imageZoom,0.25);
  assert.equal(render({imageX:60}).imageZoom,0.25);
  assert.equal(render({imageFit:"contain",imageZoom:null}).imageZoom,0.25);
  for (const imageZoom of [0.1,0.5,1,2,3]) assert.equal(render({imageZoom}).imageZoom,imageZoom);
});

test("admin and user slot controls match the saved range, and the shared HERO renderer uses actual scale", () => {
  const admin = read("app/admin/hero-presets/page.js");
  assert.ok(admin.includes('["imageZoom","사진 내부 확대·축소 (0.1~3배)",.1,3,.05]'));
  assert.ok(admin.includes('["imageZoom","사진 확대·축소",.1,3,.05]'));
  assert.ok(read("app/create/page.js").includes('["imageZoom","사진 확대·축소",10,300,5]'));
  const renderer = read("components/invitation/template-config-render.js");
  assert.ok(renderer.includes('scale(${frame.imageZoom ?? 1})'));
  assert.ok(renderer.includes('scale(${layer.imageZoom??1})'));
});
