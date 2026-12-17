"use client";

import { useLayoutEffect, useRef } from "react";

const SECTION_SELECTOR = [
  ".romantic-message", ".modern-message", ".classic-message",
  ".romantic-information", ".modern-information", ".classic-information", ".classic-date", ".dd-wedding-contacts",
  ".dd-couple-intro", ".dd-love-story",
  ".dd-extended-event-info",
  ".public-rsvp", ".guestbook-section",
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
    const targets = template ? [...template.querySelectorAll(SECTION_SELECTOR)] : [];
    if (!template || !targets.length || typeof IntersectionObserver === "undefined" ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      template?.classList.remove("dd-reveal-initial");
      return undefined;
    }

    targets.forEach((target) => target.classList.add("dd-reveal-target"));
    template.classList.add("dd-reveal-ready", `dd-reveal-${mode}`);
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-revealed");
        observer.unobserve(entry.target);
      });
    }, { root: findScrollRoot(template), rootMargin: `0px 0px -${trigger}%`, threshold: 0.08 });
    targets.forEach((target) => observer.observe(target));

    const shareTarget = targets.find((target) => target.classList.contains("dd-public-share-section"));
    const revealShareAtBottom = () => {
      if (!shareTarget || shareTarget.classList.contains("is-revealed")) return;
      const root = findScrollRoot(template);
      const atBottom = root
        ? root.scrollTop + root.clientHeight >= root.scrollHeight - 4
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        shareTarget.classList.add("is-revealed");
        observer.unobserve(shareTarget);
      }
    };
    const scrollRoot = findScrollRoot(template);
    const scrollTarget = scrollRoot || window;
    scrollTarget.addEventListener("scroll", revealShareAtBottom, { passive: true });
    revealShareAtBottom();

    return () => {
      scrollTarget.removeEventListener("scroll", revealShareAtBottom);
      observer.disconnect();
      template.classList.remove("dd-reveal-ready", "dd-reveal-initial", `dd-reveal-${mode}`);
      targets.forEach((target) => target.classList.remove("dd-reveal-target", "is-revealed"));
    };
  }, [mode, trigger]);

  return <span ref={markerRef} className="dd-template-effects-marker" hidden aria-hidden="true" />;
}
