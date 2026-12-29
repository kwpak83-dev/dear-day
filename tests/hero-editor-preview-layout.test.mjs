import assert from "node:assert/strict";
import test from "node:test";
import { heroEditorPreviewDimensions, livePreviewPhoneScale, parseInvitationComparisonWidth } from "../lib/invitation-preview-layout.mjs";

test("collection comparison accepts only explicit mobile design widths", () => {
  for (const width of [320, 360, 390, 414, 430, 540]) {
    assert.equal(parseInvitationComparisonWidth(String(width)), width);
  }
  for (const invalid of [null, "", "319", "541", "390px", "390.0", "3e2", " 390", 390]) {
    assert.equal(parseInvitationComparisonWidth(invalid), undefined);
  }
});

test("inline HERO sizing uses the available width and preserves the entire tall HERO", () => {
  const dimensions = heroEditorPreviewDimensions(582, 693);
  assert.deepEqual(dimensions, { width: 245, height: 693 * (245 / 390), scale: 245 / 390 });
  assert.equal(heroEditorPreviewDimensions(180, 693).width, 180);
});

test("an independent modal height fits a tall HERO without flooring its fractional frame", () => {
  const availableHeight = 197.625;
  const dimensions = heroEditorPreviewDimensions(306, 693, availableHeight);
  assert.equal(dimensions.height, availableHeight);
  assert.equal(dimensions.width, 390 * dimensions.scale);
  assert.deepEqual(heroEditorPreviewDimensions(306, 693, availableHeight), dimensions);
  assert.equal(heroEditorPreviewDimensions(306, 240, 197.625).width, 245);
});

test("hidden previews do not replace their last measured dimensions", () => {
  assert.equal(heroEditorPreviewDimensions(0, 693), null);
  assert.equal(heroEditorPreviewDimensions(306, 0), null);
  assert.equal(heroEditorPreviewDimensions(306, 693, 0), null);
});

test("the desktop wording preview can use the full 390px canvas when space allows", () => {
  assert.deepEqual(heroEditorPreviewDimensions(420, 354, 680, 390), { width: 390, height: 354, scale: 1 });
  assert.equal(heroEditorPreviewDimensions(420, 354, 680).width, 245);
  assert.equal(heroEditorPreviewDimensions(365.5, 354, 680, 390).width, 365.5);
  assert.equal(heroEditorPreviewDimensions(420, 693, 580.375, 390).height, 580.375);
  assert.equal(heroEditorPreviewDimensions(0, 693, 580.375, 390), null);
});

test("the desktop phone scales uniformly by its tighter viewport constraint", () => {
  assert.equal(livePreviewPhoneScale(406, 647, 420, 359), 359 / 647);
  assert.equal(livePreviewPhoneScale(406, 647, 270, 600), 270 / 406);
  assert.equal(livePreviewPhoneScale(406, 647, 800, 900), 1);
  assert.equal(livePreviewPhoneScale(406, 647, 0, 900), null);
});
