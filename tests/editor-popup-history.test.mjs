import assert from "node:assert/strict";
import test from "node:test";
import { createEditorPopupHistory } from "../lib/editor-popup-history.js";

test("editor popup history coalesces replacements, back/forward and queued closes", async () => {
  const originalWindow = globalThis.window;
  const history = {
    entries: [{ page: "previous" }, { page: "editor" }], position: 1,
    get state() { return this.entries[this.position]; },
    pushState(state) { this.entries.splice(++this.position, Infinity, state); },
    replaceState(state) { this.entries[this.position] = state; },
    go(delta) {
      queueMicrotask(() => {
        this.position += delta;
        controller.onPopState(this.state);
      });
    },
    back() { this.go(-1); },
  };
  const controller = createEditorPopupHistory();
  globalThis.window = { history, location: { href: "http://fixture/create" } };
  const states = {};
  const set = (name, value, closed = false) => controller.change(name, name, value, closed, next => { states[name] = next; });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  try {
    controller.activate();
    const initialDepth = history.position;
    set("hero-text", true);
    await settle();
    assert.equal(history.position, initialDepth + 1);
    history.back();
    await settle();
    assert.equal(states["hero-text"], false);
    assert.equal(history.position, initialDepth);
    history.go(1);
    await settle();
    assert.equal(states["hero-text"], true);
    set("hero-text", false);
    await settle();
    for (let i = 0; i < 3; i++) {
      set("hero-text", true);
      await settle();
      set("hero-text", false);
      await settle();
    }
    assert.equal(history.position, initialDepth);
    assert.equal(history.entries.length, initialDepth + 2);

    set("preview", true);
    await settle();
    set("gallery", 0, null);
    await settle();
    history.back();
    await settle();
    assert.equal(states.gallery, null);
    assert.equal(states.preview, true);
    set("preview", false);
    set("publish-confirm", true);
    await settle();
    assert.equal(history.position, initialDepth + 1);
    assert.equal(states.preview, false);
    assert.equal(states["publish-confirm"], true);
    set("publish-confirm", false);
    await settle();
    set("decor", "logo", null);
    await settle();
    set("decor", null, null);
    // Reopen another popup before the programmatic popstate is delivered.
    queueMicrotask(() => set("font", "body", null));
    await settle();
    assert.equal(states.font, "body");
    assert.equal(history.position, initialDepth + 1);
    history.back();
    await settle();
    assert.equal(states.font, null);
    assert.equal(history.position, initialDepth);
    set("preview", true);
    await settle();
    set("gallery", 0, null);
    await settle();
    history.back();
    history.back();
    await settle();
    assert.equal(states.gallery, null);
    assert.equal(states.preview, false);
    assert.equal(history.position, initialDepth);
    history.go(1);
    await settle();
    assert.equal(states.preview, true);
    history.go(1);
    await settle();
    assert.equal(states.gallery, 0);
    history.back();
    history.back();
    await settle();
    assert.equal(controller.onPopState(history.entries[initialDepth - 1]), false);
  } finally {
    controller.deactivate();
    globalThis.window = originalWindow;
  }
});
