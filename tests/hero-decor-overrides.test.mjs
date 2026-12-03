import assert from "node:assert/strict";
import test from "node:test";
import { applyHeroDecorOverride, heroDecorLabel, heroDecorOverrides, heroDecorPhotoPath, scopedHeroDecorOverrides } from "../lib/hero-decor-overrides.mjs";
import { validateHeroDecorSave } from "../lib/validate-hero-decor-save.mjs";
import { normalizeTemplateConfig } from "../lib/template-config.js";

const ownerId = "11111111-1111-4111-8111-111111111111";
const eventId = "22222222-2222-4222-8222-222222222222";
const presetId = "33333333-3333-4333-8333-333333333333";
const assetId = "44444444-4444-4444-8444-444444444444";
const origin = "https://fixture.supabase.co";
const path = `${ownerId}/photo/${eventId}/${assetId}.webp`;
const url = `${origin}/storage/v1/object/public/invitation-photos/${path}`;
const layer = { id: "logo", assetId, userReplaceable: true, replacementLabel: "회사 로고", visible: true };
const input = value => ({ [presetId]: { logo: value } });

test("normalization preserves admin opt-in and labels and leaves legacy decor unchanged", () => {
  const config = normalizeTemplateConfig({ hero: { decorLayers: [layer, { id: "old", assetId }] } });
  assert.equal(config.hero.decorLayers[0].userReplaceable, true);
  assert.equal(heroDecorLabel(config.hero.decorLayers[0]), "회사 로고");
  assert.equal(config.hero.decorLayers[1].userReplaceable, undefined);
  assert.equal(heroDecorLabel({replacementLabel:"  "}), "업체 로고");
});

test("customization keeps the shared asset and hidden image, and is ignored when opt-in is off", () => {
  assert.equal(applyHeroDecorOverride(layer, undefined), layer);
  const rendered = applyHeroDecorOverride(layer, {url, visible:false, x:22, width:40, opacity:.5});
  assert.equal(rendered.assetId, assetId);
  assert.equal(rendered.customUrl, url);
  assert.deepEqual([rendered.visible,rendered.x,rendered.width,rendered.opacity], [false,22,40,.5]);
  const fixed = {...layer,userReplaceable:false};
  assert.equal(applyHeroDecorOverride(fixed, {url,visible:false}),fixed);
  assert.equal(applyHeroDecorOverride(layer, {visible:true}).customUrl,undefined);
});

test("validates exact project, owner, event, extension and bounded numeric settings", () => {
  assert.equal(heroDecorPhotoPath(url, origin, ownerId, eventId),path);
  for (const bad of [url+"?q=1",url.replace("fixture","foreign"),url.replace(eventId,presetId),url.replace(ownerId,presetId),
    url.replace(".webp",".png"),url.replace("invitation-photos","template-assets"),url.replace("/photo/","/gallery/"),
    url.replace("/"+assetId,"/../"+assetId)]) {
    assert.equal(heroDecorPhotoPath(bad,origin,ownerId,eventId),null);
    assert.equal(scopedHeroDecorOverrides(input({url:bad,visible:false}),origin,ownerId,eventId)[presetId].logo.url,undefined);
  }
  for (const bad of [{width:0},{opacity:1.01},{rotation:"90"},{x:-1},{assetId},null]) {
    assert.equal(heroDecorOverrides(input(bad)),null);
  }
});

test("save verifies opt-in and uploaded reservation, while retaining unchanged inactive settings", async () => {
  let active = true, uploaded = true, calls = [];
  const db = { from(table) {
    calls.push(table);
    const filters = {};
    return { select(){return this;},eq(key,value){filters[key]=value;return this;},async in(key, ids) {
      if (table==="hero_presets") {
        assert.deepEqual(ids,[presetId]);
        return {data:[{id:presetId,config:{decorLayers:[{...layer,userReplaceable:active}]}}]};
      }
      assert.deepEqual(filters,{owner_id:ownerId,event_id:eventId,bucket:"invitation-photos",status:"uploaded"});
      assert.equal(key,"storage_path");
      assert.deepEqual(ids,[path]);
      return {data:uploaded?[{storage_path:path}]:[]};
    }};
  }};
  const validate = (value,previous) => validateHeroDecorSave(db,{input:value,previous,ownerId,eventId,origin});
  assert.equal(await validate(input({url,visible:true})),null);
  assert.deepEqual(calls,["hero_presets","invitation_upload_reservations"]);
  uploaded=false;assert.equal(await validate(input({url})),409);
  active=false;assert.equal(await validate(input({url})),409);
  calls=[];
  assert.equal(await validate(input({url,visible:false}),input({url,visible:false})),null);
  assert.equal(await validate({},input({url})),null);
  assert.equal(await validate(input({url:url.replace(eventId,presetId)})),400);
  assert.deepEqual(calls,[]);
});
