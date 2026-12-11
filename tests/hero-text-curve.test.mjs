import test from "node:test";
import assert from "node:assert/strict";
import { heroArc, isHeroCurvature } from "../lib/hero-text-curve.mjs";
import { composeHeroTextLayers, resolveHeroText } from "../lib/hero-text-binding.js";
import { normalizeTemplateConfig } from "../lib/template-config.js";

const values = [0, 25, 50, 100, -25, -50, -100];
const restore = layers => normalizeTemplateConfig(JSON.parse(JSON.stringify({ hero: { textLayers: layers } }))).hero.textLayers;

test("HERO curve is optional, integer-only and survives preset round trips", () => {
  const legacy = { id: "label", text: "2025", fontId: "water-brush", rotation: 15, x: 40, y: 48 };
  const [base] = restore([legacy]);
  assert.ok(!Object.hasOwn(base, "curvature"));
  for (const curvature of [...values, 1, -1]) {
    assert.ok(isHeroCurvature(curvature));
    assert.deepEqual(restore([{ ...legacy, curvature }])[0], { ...base, curvature });
  }
  for (const curvature of [101, -101, 0.5, null, "25", false, NaN]) {
    assert.equal(isHeroCurvature(curvature), false);
    assert.deepEqual(restore([{ ...legacy, curvature }])[0], base);
  }
});

test("opposite arcs mirror one another, scale uniformly and do not collapse short lines", () => {
  for (const width of [0, 12, 60, 310]) {
    let previous = 0;
    for (const value of [0, 1, 25, 50, 100]) {
      const up = heroArc(width, 32, value);
      const down = heroArc(width, 32, -value);
      assert.equal(up.height, down.height);
      assert.equal(heroArc(width * 2, 64, value).height, 2 * up.height);
      assert.doesNotMatch(up.path + down.path, /NaN|Infinity/);
      if (value && width) {
        assert.match(up.path, / 0 0 1 /);
        assert.match(down.path, / 0 0 0 /);
        assert.ok(up.height > previous);
      } else assert.equal(up.height, 0);
      previous = up.height;
    }
  }
});

test("automatic names, dates, direct input, restore and user zero override keep independent styles", () => {
  const base = restore([
    { id: "names", text: "", curvature: 50, binding: { type: "name", target: "couple", separator: " · " } },
    { id: "date", text: "", curvature: -25, binding: { type: "schedule", preset: "classic" } },
  ]);
  const invitation = { heroPresetId: "demo", groomFirstName: "정우", brideFirstName: "수지",
    heroLayerOverridesPresetId: "demo", heroLayerOverrides: { names: { curvature: -100, fontSize: 28, x: 38 } } };
  const render = (date = "2026-12-05") => composeHeroTextLayers(base, invitation).map(layer => [
    layer.curvature, resolveHeroText(layer, { eventKind: "wedding", eventDate: date, heroTextContext: { invitation } }),
  ]);
  assert.deepEqual(render(), [[-100, "정우 · 수지"], [-25, "2026. 12. 05 SAT"]]);
  invitation.heroBoundTextOverrides = { demo: { names: "We're Getting Married" } };
  assert.deepEqual(render()[0], [-100, "We're Getting Married"]);
  delete invitation.heroBoundTextOverrides.demo.names;
  invitation.groomFirstName = "우진";
  assert.deepEqual(render("2026-12-06"), [[-100, "우진 · 수지"], [-25, "2026. 12. 06 SUN"]]);
  invitation.heroLayerOverrides.names.curvature = 0;
  assert.equal(render()[0][0], 0);
  invitation.heroPresetId = "other";
  assert.equal(render()[0][0], 50);
});
