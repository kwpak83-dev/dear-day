import assert from "node:assert/strict";
import test from "node:test";
import { composeHeroTextLayers } from "../lib/hero-text-binding.js";
import { heroTextWidthLayout, heroTextWidthPercent, isHeroTextWidthPercent } from "../lib/hero-text-width.mjs";
import { normalizeTemplateConfig } from "../lib/template-config.js";

test("template normalization preserves legacy shape, opt-out and persisted width", () => {
  const options = [{}, { textWidthEnabled: true }, { textWidthEnabled: false, textWidthPercent: 67 },
    { textWidthEnabled: null, textWidthPercent: 120 }];
  const hero = { textLayers: options.map((option, index) => ({ id: String(index), text: "샘플", ...option })) };
  const [legacy, enabled, disabled, invalid] = normalizeTemplateConfig({ hero: JSON.parse(JSON.stringify(hero)) }).hero.textLayers;
  assert.equal(Object.hasOwn(legacy, "textWidthEnabled"), false);
  assert.equal(Object.hasOwn(legacy, "textWidthPercent"), false);
  assert.equal(enabled.textWidthPercent, 80);
  assert.deepEqual([disabled.textWidthEnabled, disabled.textWidthPercent], [false, 67]);
  assert.deepEqual([invalid.textWidthEnabled, invalid.textWidthPercent], [false, 80]);
});

test("old and disabled layers keep the previous width and center", () => {
  assert.deepEqual(heroTextWidthLayout({ x: 0 }), { x: 0, width: 100 });
  const stored = JSON.parse(JSON.stringify({ textWidthEnabled: false, textWidthPercent: 53 }));
  assert.deepEqual(heroTextWidthLayout(stored), { x: 50, width: 100 });
  assert.deepEqual(heroTextWidthLayout({ ...stored, textWidthEnabled: true }), { x: 50, width: 53 });
});

test("percentages require an integer within the supported range", () => {
  for (const value of [null, undefined, "80", 19, 101, 80.5, NaN, Infinity]) {
    assert.equal(isHeroTextWidthPercent(value), false);
    assert.equal(heroTextWidthPercent(value), 80);
  }
  for (const width of [20, 50, 80, 100]) {
    assert.equal(isHeroTextWidthPercent(width), true);
    assert.equal(heroTextWidthLayout({ textWidthEnabled: true, textWidthPercent: width }).width, width);
  }
});

test("enabled text fits the horizontal space and retains a usable box at both edges", () => {
  for (const [x, center, width] of [[0, 10, 20], [10, 10, 20], [30, 30, 60], [40, 40, 80],
    [50, 50, 80], [70, 70, 60], [80, 80, 40], [90, 90, 20], [100, 90, 20]]) {
    const layer = { x, textWidthEnabled: true, textWidthPercent: 80 };
    assert.deepEqual(heroTextWidthLayout(layer), { x: center, width });
    assert.equal(layer.x, x);
  }
});

test("user overrides can change text, style and position while preserving admin width", () => {
  const layer = { id: "subtitle", text: "Original", textWidthEnabled: true, textWidthPercent: 75 };
  const invitation = { heroTextOverrides: { subtitle: "직접\n편집" },
    heroLayerOverrides: { subtitle: { x: 30, fontSize: 40, textWidthEnabled: false, textWidthPercent: 100 } } };
  const [edited] = composeHeroTextLayers([layer], invitation);
  assert.equal(edited.text, "직접\n편집");
  assert.equal(edited.fontSize, 40);
  assert.equal(edited.textWidthEnabled, true);
  assert.equal(edited.textWidthPercent, 75);
  assert.deepEqual(heroTextWidthLayout(edited), { x: 30, width: 60 });
  const [restored] = composeHeroTextLayers([layer], { ...invitation, heroTextOverrides: {} });
  assert.equal(restored.text, layer.text);
  assert.equal(restored.textWidthPercent, 75);
  assert.equal(composeHeroTextLayers([{ id: layer.id, text: layer.text }], invitation)[0].textWidthEnabled, undefined);
});
