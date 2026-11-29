import assert from "node:assert/strict";
import test from "node:test";
import { heroPhotoSaturationValue, readHeroPhotoSaturationChoice, updateHeroPhotoChoice, validHeroPhotoSaturationOverrides } from "../lib/hero-photo-saturation.js";

const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";

test("validates numeric saturation independently for each preset and slot", () => {
  for (const value of [0, 1, 50, 100, 150, 200]) {
    const choices = { [first]: { cover: value, slots: { photo1: value } } };
    assert.ok(validHeroPhotoSaturationOverrides(choices));
    assert.equal(readHeroPhotoSaturationChoice(choices, first, "photo1"), value);
    assert.equal(readHeroPhotoSaturationChoice(choices, second), undefined);
  }
  for (const value of [null, NaN, Infinity, "0", false, -1, 201, 1.5]) {
    assert.equal(validHeroPhotoSaturationOverrides({ [first]: { cover: value } }), false);
  }
  assert.equal(validHeroPhotoSaturationOverrides({ invalid: { cover: 0 } }), false);
  assert.equal(validHeroPhotoSaturationOverrides({ [first]: { slots: { a: 0, b: 1, c: 2, d: 3 } } }), false);
});

test("admin saturation and legacy grayscale determine the initial slider value without writes", () => {
  const invitation = { heroPresetId: first };
  const preset = saturation => ({ mode: "frame", photoEffects: { saturation }, photoGrayscale: 25 });
  assert.equal(heroPhotoSaturationValue(invitation, preset(0)), 0);
  assert.equal(heroPhotoSaturationValue(invitation, preset(200)), 150);
  assert.equal(heroPhotoSaturationValue(invitation, { mode: "photo" }), 100);
  assert.equal(heroPhotoSaturationValue(invitation, preset(50), { id: "photo1", grayscale: 100 }), 0);
  const legacy = cover => ({ ...invitation, heroPhotoGrayscaleOverrides: { [first]: { cover } } });
  assert.equal(heroPhotoSaturationValue(legacy(true), preset(50)), 0);
  assert.equal(heroPhotoSaturationValue(legacy(false), preset(50)), 50);
  assert.equal(heroPhotoSaturationValue({ ...legacy(true), heroPhotoSaturationOverrides: { [first]: { cover: 100 } } }, preset(50)), 100);
  assert.deepEqual(invitation, { heroPresetId: first });
});

test("reset only removes the chosen photo and keeps the remaining template settings", () => {
  const initial = { [first]: { cover: 100, slots: { photo1: 0, photo2: 80 } }, [second]: { cover: 150 } };
  assert.deepEqual(updateHeroPhotoChoice(initial, first, "photo1", undefined),
    { [first]: { cover: 100, slots: { photo2: 80 } }, [second]: { cover: 150 } });
  assert.deepEqual(updateHeroPhotoChoice(initial, second, null, undefined), { [first]: initial[first] });
  assert.equal(initial[first].slots.photo1, 0);
});
