import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";
import {
  ADMIN_SCREEN_ORNAMENT_CATEGORIES,
  getScreenOrnament,
  resolveInvitationScreenEffect,
  SCREEN_EFFECT_MOTIONS,
  USER_SCREEN_ORNAMENT_GROUPS,
} from "../lib/screen-effect-catalog.mjs";
import { normalizeTemplateConfig } from "../lib/template-config.js";
import { EVENT_KIND_OPTIONS } from "../lib/event-config.js";

const adminOptions = ADMIN_SCREEN_ORNAMENT_CATEGORIES.flatMap(([, , options]) => options);
const userOptions = USER_SCREEN_ORNAMENT_GROUPS.flatMap(([, options]) => options);
const assetUrl = path => new URL(`../public${path}`, import.meta.url);

test("catalog preserves exposure and all effect images resolve", async () => {
  assert.equal(adminOptions.length, 72);
  assert.equal(userOptions.length, 58);
  assert.equal(new Set(adminOptions.map(([id]) => id)).size, 72);
  assert.equal(new Set(userOptions.map(([id]) => id)).size, 58);
  assert.equal(getScreenOrnament("blossom").userVisible, false);
  assert.equal(getScreenOrnament("music").userVisible, false);
  assert.equal(getScreenOrnament("cherry-petal-real").userVisible, true);
  assert.deepEqual(getScreenOrnament("autumn-mixed").paths, [
    "/screen-effects/autumn-maple.svg",
    "/screen-effects/autumn-mixed-ginkgo.svg",
    "/screen-effects/autumn-mixed-brown.svg",
  ]);
  for (const [id] of adminOptions) {
    const { paths } = getScreenOrnament(id);
    assert.ok(paths.length > 0);
    for (const path of paths) {
      assert.ok(path, `Missing member for ${id}`);
      if (!path.startsWith("data:")) await access(assetUrl(path));
    }
  }
  const added = adminOptions.slice(30).map(([id]) => getScreenOrnament(id));
  assert.equal(added.filter(entry => entry.type === "mixed").length, 7);
  const singles = added.filter(entry => entry.type === "single").flatMap(entry => entry.paths);
  assert.equal(new Set(singles).size, 35);
  assert.equal(singles.filter(path => path.startsWith("/program-clipart/")).length, 11);
  const newAssets = singles.filter(path => path.startsWith("/screen-effects/"));
  assert.equal(newAssets.length, 24);
  for (const path of newAssets) {
    const image = sharp(await readFile(assetUrl(path)));
    const { format, width, height, hasAlpha } = await image.metadata();
    assert.deepEqual([format, width, height, hasAlpha], ["webp", 256, 256, true], path);
    assert.equal((await image.stats()).channels[3].min, 0, path);
  }
});

test("existing settings and new mixes survive JSON round trips", () => {
  const normalize = screenEffect => normalizeTemplateConfig(JSON.parse(JSON.stringify({ effects: { screenEffect } }))).effects.screenEffect;
  for (const [id] of adminOptions) {
    for (const [motion] of SCREEN_EFFECT_MOTIONS) {
      const effect = normalize({ ornament: id, motion, count: 24, rotate: false });
      assert.deepEqual([effect.ornament, effect.motion, effect.count, effect.rotate], [id, motion, 24, false]);
    }
  }
  assert.equal(normalize({ ornament: "unknown" }), null);
  assert.equal(normalize({ ornament: "green", motion: "unknown" }).motion, "fall");
  const assetId = "efcb76ae-5982-4132-ace4-9cc7eaeb3400";
  assert.equal(normalize({ ornament: "custom", assetId }).assetId, assetId);
  assert.equal(normalize({ ornament: "unknown", assetId }).ornament, "custom");
  const template = normalize({ ornament: "autumn-mixed", motion: "rise", count: 7 });
  assert.equal(resolveInvitationScreenEffect({ screenEffectMode: "background" }, template), template);
  assert.deepEqual(resolveInvitationScreenEffect({ screenEffectMode: "user", userScreenEffectOrnament: "lucky-doljabi" }, template), { ...template, ornament: "lucky-doljabi" });
  assert.equal(resolveInvitationScreenEffect({ screenEffectMode: "user", userScreenEffectOrnament: "music" }, template).ornament, "green");
  assert.equal(resolveInvitationScreenEffect({ petalEffectEnabled: true }, template).ornament, "blossom");
  assert.equal(resolveInvitationScreenEffect({ petalEffectEnabled: true, screenEffectMode: "none" }, template), null);
  assert.equal(EVENT_KIND_OPTIONS.length, 6);
  for (const [eventKind] of EVENT_KIND_OPTIONS) {
    const invitation = { eventKind, screenEffectMode: "user", userScreenEffectOrnament: "coffee-time" };
    assert.equal(resolveInvitationScreenEffect(invitation, template).ornament, "coffee-time");
    const replacement = normalize({ ornament: "star", motion: "float", count: 3 });
    const selected = resolveInvitationScreenEffect(JSON.parse(JSON.stringify(invitation)), replacement);
    assert.deepEqual([selected.ornament, selected.motion, selected.count], ["coffee-time", "float", 3]);
  }
});
