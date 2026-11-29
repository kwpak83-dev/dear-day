import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { normalizeTimelineClipart, normalizeTimelineSampleClipart } from "../lib/timeline-clipart.js";

const hook = registerHooks({ resolve(specifier, context, next) {
  return next(specifier === "./invitation-program" || specifier === "./wedding-story" ? specifier + ".js" : specifier, context);
} });
const { sampleContentToInvitation, mergeCompletedTemplateSamples } = await import("../lib/completed-template-sample.js");
hook.deregister();

test("timeline option accepts existing illustrated choices and defaults invalid or legacy values to none", () => {
  for (const option of ["none", "bee", "heart", "star"]) assert.equal(normalizeTimelineClipart(option), option);
  for (const option of [undefined, null, "BEE", "", [], "unknown"]) assert.equal(normalizeTimelineClipart(option), "none");
});

test("sample normalization preserves inheritance, explicit OFF, and milestone data", () => {
  const field = "timeline_moving_clipart";
  const items = [{ id: "a", date: "2026-11-29", text: "첫걸음", photoUrl: "/photo.webp" }];
  const common = { timeline_enabled: true, timeline_items: items, ...normalizeTimelineSampleClipart({ [field]: "heart" }) };
  assert.deepEqual(normalizeTimelineSampleClipart({}), {});
  const preview = own => sampleContentToInvitation(mergeCompletedTemplateSamples(common, normalizeTimelineSampleClipart(own)), "first-birthday");
  assert.equal(preview({}).timelineMovingClipart, "heart");
  assert.equal(preview({ [field]: "star" }).timelineMovingClipart, "star");
  for (const value of ["none", null, "invalid"]) assert.equal(preview({ [field]: value }).timelineMovingClipart, "none");
  assert.deepEqual(preview({}).timelineItems, items);
  assert.equal(sampleContentToInvitation({}, "first-birthday").timelineMovingClipart, "none");
  assert.equal(sampleContentToInvitation(common, "wedding").timelineMovingClipart, undefined);
});
