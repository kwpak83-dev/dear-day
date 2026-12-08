import assert from "node:assert/strict";
import test from "node:test";
import { boundGalleryZoom, gallerySwipeDirection, zoomGalleryAround } from "../lib/gallery-lightbox-zoom.mjs";

test("gallery zoom clamps scale and both axes and centers on returning to one", () => {
  assert.deepEqual(boundGalleryZoom(8, 2000, -900, 360, 250, 390, 700), { scale: 4, x: 525, y: -150 });
  assert.deepEqual(boundGalleryZoom(2, 120, 900, 180, 300, 390, 700), { scale: 2, x: 0, y: 0 });
  assert.deepEqual(boundGalleryZoom(0.8, 20, -20, 390, 700, 390, 700), { scale: 1, x: 0, y: 0 });
});

test("gallery zoom keeps the image point underneath the moving pinch center", () => {
  const prior = { scale: 2, x: 10, y: 20 };
  assert.deepEqual(zoomGalleryAround(prior, 8, { x: 30, y: 40 }, { x: 40, y: 50 }), { scale: 4, x: 0, y: 10 });
});

test("gallery swipe is horizontal at one and blocked in zoom or pinch gestures", () => {
  const start = { x: 100, y: 50 }, end = { x: 20, y: 58 };
  assert.equal(gallerySwipeDirection(start, end, false), 1);
  assert.equal(gallerySwipeDirection(end, start, false), -1);
  assert.equal(gallerySwipeDirection(start, end, true), 0);
  assert.equal(gallerySwipeDirection(start, { x: 20, y: 200 }, false), 0);
});
