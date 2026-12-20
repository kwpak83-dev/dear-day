"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";

export const EditorPopupHistoryContext = createContext(null);
const GUARD = "dearday-editor-guard";
const STACK = "deardayEditorPopupStack";
const OWNER = "deardayEditorPopupOwner";
const nestedHistory = state => state?.galleryLightbox || state?.ddInvitationSheet || state?.ddInvitationQr;

// One controller per editor. The history contains only opaque popup tokens;
// field values, selection and scroll position remain in the mounted editor.
export function createEditorPopupHistory() {
  const owner = Math.random().toString(36).slice(2);
  const entries = new Map();
  let desired = [];
  let serial = 0;
  let pendingBack = false;
  let queued = false;
  let enabled = true;
  let scrollRestoration;
  let scrollRevision = 0;

  const stackOf = state => state?.[OWNER] === owner && Array.isArray(state[STACK]) ? state[STACK] : null;
  const write = (tokens, replace = false) => {
    const state = { ...window.history.state, [OWNER]: owner, [STACK]: tokens,
      deardayOverlay: tokens.length ? (entries.get(tokens.at(-1))?.name === "preview" ? "dearday-preview" : "dearday-editor-popup") : GUARD };
    delete state.galleryLightbox;
    delete state.ddInvitationSheet;
    delete state.ddInvitationQr;
    window.history[replace ? "replaceState" : "pushState"](state, "", window.location.href);
  };
  function ensureGuard() {
    if (!stackOf(window.history.state)) write([], window.history.state?.deardayOverlay === GUARD);
  }
  const prune = () => {
    for (const token of entries.keys()) if (!desired.includes(token)) entries.delete(token);
  };
  function flush() {
    queued = false;
    if (!enabled || pendingBack) return;
    ensureGuard();
    const actual = stackOf(window.history.state);
    let prefix = 0;
    while (prefix < actual.length && prefix < desired.length && actual[prefix] === desired[prefix]) prefix++;
    if (prefix === actual.length) {
      for (let i = prefix; i < desired.length; i++) write(desired.slice(0, i + 1));
      if (desired.length > actual.length) prune();
    } else if (prefix === actual.length - 1 && actual.length === desired.length && !nestedHistory(window.history.state)) {
      // Replacing preview with publish confirmation keeps a single history level.
      write(desired, true);
      prune();
    } else {
      pendingBack = true;
      window.history.go(prefix - actual.length);
    }
  }
  function schedule() {
    if (queued || !enabled) return;
    queued = true;
    queueMicrotask(flush);
  }
  function restore(tokens) {
    const firstClosed = desired.find(token => !tokens.includes(token));
    const scroll = entries.get(firstClosed)?.scroll;
    for (const token of desired) {
      if (!tokens.includes(token)) {
        const entry = entries.get(token);
        entry?.apply(entry.closed);
      }
    }
    for (const token of tokens) {
      if (!desired.includes(token)) {
        const entry = entries.get(token);
        entry?.apply(entry.value);
      }
    }
    desired = [...tokens];
    if (scroll && typeof window.requestAnimationFrame === "function") {
      const revision = ++scrollRevision;
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        if (enabled && revision === scrollRevision) window.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
      }));
    } else if (tokens.length) ++scrollRevision;
  }
  function change(id, name, value, closed, apply) {
    const index = desired.findIndex(token => entries.get(token)?.id === id);
    if (Object.is(value, closed)) {
      if (index < 0) return;
      restore(desired.slice(0, index));
    } else if (index >= 0) {
      entries.get(desired[index]).value = value;
      apply(value);
      return;
    } else {
      const token = owner + ":" + ++serial;
      ++scrollRevision;
      entries.set(token, { id, name, value, closed, apply, scroll: { x: window.scrollX || 0, y: window.scrollY || 0 } });
      desired = [...desired, token];
      apply(value);
    }
    schedule();
  }
  function onPopState(state) {
    const actual = stackOf(state);
    if (pendingBack) {
      pendingBack = false;
      if (!actual) ensureGuard();
      schedule();
      return true;
    }
    if (actual) {
      if (actual.some(token => !entries.has(token))) {
        // A forward entry for an unmounted editor control is no longer usable.
        window.history.back();
        return true;
      }
      restore(actual);
      return true;
    }
    if (desired.length) {
      restore([]);
      ensureGuard();
      return true;
    }
    return false;
  }
  function unregister(id) {
    const index = desired.findIndex(token => entries.get(token)?.id === id);
    for (const [token, entry] of entries) if (entry.id === id) entries.delete(token);
    if (index >= 0) {
      restore(desired.slice(0, index));
      schedule();
    }
  }
  function closeTop() {
    if (nestedHistory(window.history.state) || !desired.length) return false;
    const entry = entries.get(desired.at(-1));
    change(entry.id, entry.name, entry.closed, entry.closed, entry.apply);
    return true;
  }
  return { ensureGuard, change, onPopState, unregister, closeTop,
    activate() {
      enabled = true;
      if ("scrollRestoration" in window.history) {
        scrollRestoration = window.history.scrollRestoration;
        window.history.scrollRestoration = "manual";
      }
      ensureGuard();
    },
    deactivate() {
      enabled = false;
      if (scrollRestoration !== undefined) window.history.scrollRestoration = scrollRestoration;
    } };
}

// With no editor controller (admin, published invitation), behaves like useState.
export function useEditorPopupState(closed, name, explicitController, initialValue = closed) {
  const context = useContext(EditorPopupHistoryContext);
  const controller = explicitController === undefined ? context : explicitController;
  const id = useId();
  const [value, setValue] = useState(initialValue);
  const current = useRef(value);
  current.current = value;
  const apply = next => { current.current = next; setValue(next); };
  useEffect(() => () => controller?.unregister(id), [controller, id]);
  const set = next => {
    const nextValue = typeof next === "function" ? next(current.current) : next;
    if (Object.is(nextValue, current.current)) return;
    if (controller) controller.change(id, name, nextValue, closed, apply);
    else apply(nextValue);
  };
  return [value, set, Boolean(controller)];
}
