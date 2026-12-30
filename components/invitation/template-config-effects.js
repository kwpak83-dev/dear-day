"use client";

import { useLayoutEffect, useRef } from "react";

const SECTION_SELECTOR = [
  ".romantic-message", ".modern-message", ".classic-message",
  ".romantic-information", ".modern-information", ".classic-information", ".classic-date", ".dd-wedding-contacts",
  ".modern-couple", ".romantic-couple",
  ".dd-couple-intro", ".dd-love-story", ".dd-parents-intro", ".dd-growth-timeline",
  ".dd-extended-event-info",
  ".public-rsvp", ".guestbook-section",
  ".invitation-template-sections > :is(.invitation-gallery,.dd-transport-guide,.public-accounts,.public-share-copy)",
  ".invitation-template-sections > .public-invitation-sections > :not(.dearday-brand-footer):not(.invitation-quick-menu)",
].join(",");

function findScrollRoot(element) {
  let parent = element?.parentElement;
  while (parent) {
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (/(auto|scroll|overlay)/.test(overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
    parent = parent.parentElement;
  }
  return null;
}

export default function TemplateConfigEffects({ mode, trigger = 30 }) {
  const markerRef = useRef(null);

  useLayoutEffect(() => {
    if (!mode || mode === "none") return undefined;
    const template = markerRef.current?.closest(".invitation-template");
    if (!template || typeof IntersectionObserver === "undefined" ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      template?.classList.remove("dd-reveal-initial");
      return undefined;
    }

    const targets = new Set();
    template.classList.add("dd-reveal-ready", `dd-reveal-${mode}`);
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || !targets.has(entry.target)) return;
        entry.target.classList.add("is-revealed");
        observer.unobserve(entry.target);
      });
    }, { root: findScrollRoot(template), rootMargin: `0px 0px -${trigger}%`, threshold: 0.08 });
    let shareTarget;
    const scrollRoot = findScrollRoot(template);
    const revealShareAtBottom = () => {
      if (!shareTarget || shareTarget.classList.contains("is-revealed")) return;
      const atBottom = scrollRoot
        ? scrollRoot.scrollTop + scrollRoot.clientHeight >= scrollRoot.scrollHeight - 4
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        shareTarget.classList.add("is-revealed");
        observer.unobserve(shareTarget);
      }
    };

    const syncTargets = () => {
      const current = new Set(template.querySelectorAll(SECTION_SELECTOR));
      targets.forEach((target) => {
        if (current.has(target)) return;
        observer.unobserve(target);
        target.classList.remove("dd-reveal-target", "is-revealed");
        targets.delete(target);
      });
      current.forEach((target) => {
        if (targets.has(target)) return;
        targets.add(target);
        target.classList.add("dd-reveal-target");
        observer.observe(target);
      });
      shareTarget = [...current].find((target) => target.matches(".dd-public-share-section,.public-share-copy"));
      revealShareAtBottom();
    };

    const mutations = new MutationObserver(syncTargets);
    mutations.observe(template, { childList: true, subtree: true });
    syncTargets();

    const scrollTarget = scrollRoot || window;
    scrollTarget.addEventListener("scroll", revealShareAtBottom, { passive: true });

    return () => {
      scrollTarget.removeEventListener("scroll", revealShareAtBottom);
      mutations.disconnect();
      observer.disconnect();
      template.classList.remove("dd-reveal-ready", "dd-reveal-initial", `dd-reveal-${mode}`);
      targets.forEach((target) => target.classList.remove("dd-reveal-target", "is-revealed"));
    };
  }, [mode, trigger]);

  return <span ref={markerRef} className="dd-template-effects-marker" hidden aria-hidden="true" />;
}
