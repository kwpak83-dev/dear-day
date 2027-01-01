"use client";

import { useEffect, useRef } from "react";

const select = {
  dock: ".dd-floating-quick",
  top: ".dd-landing-top-button",
  edge: ".dd-landing-fixed-edge",
};

function viewportSnapshot(viewport, dynamicHeight) {
  const dock = document.querySelector(select.dock);
  const top = document.querySelector(select.top);
  const edge = document.querySelector(select.edge);
  const root = edge?.closest("main");
  const visualBottom = viewport ? viewport.height + viewport.offsetTop : null;
  const round = (n) => n == null ? null : Math.round(n * 100) / 100;
  const control = (element) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      rect: [rect.x, rect.y, rect.width, rect.height].map(round),
      bottomCSS: style.bottom,
      gapFromVisualBottom: visualBottom == null ? null : round(visualBottom - rect.bottom),
      visibility: style.visibility,
    };
  };
  return {
    scrollY: round(window.scrollY),
    innerHeight: window.innerHeight,
    clientHeight: document.documentElement.clientHeight,
    dynamicHeight: round(dynamicHeight.getBoundingClientRect().height),
    visualHeight: round(viewport?.height),
    offsetTop: round(viewport?.offsetTop),
    scale: round(viewport?.scale),
    visualBottom: round(visualBottom),
    fixedBottom: round(edge?.getBoundingClientRect().bottom),
    safeArea: edge ? getComputedStyle(edge).paddingBottom : null,
    appliedAdjustment: root?.style.getPropertyValue("--dd-landing-viewport-bottom") || null,
    mobileMedia: matchMedia("(max-width: 800px)").matches,
    portrait: matchMedia("(orientation: portrait)").matches,
    bottomAligned: root?.hasAttribute("data-landing-bottom-aligned") ?? false,
    effectiveBottomInset: root ? getComputedStyle(root).getPropertyValue("--dd-landing-bottom-inset").trim() : null,
    dock: control(dock),
    primaryButton: control(dock?.querySelector(".dd-floating-quick-primary")),
    top: control(top),
    siteTopCount: document.querySelectorAll(select.top).length,
  };
}

export default function ViewportDiagnostic() {
  const panelRef = useRef(null);
  const outputRef = useRef(null);
  const dynamicHeightRef = useRef(null);
  useEffect(() => {
    const panel = panelRef.current;
    const output = outputRef.current;
    const viewport = window.visualViewport;
    const started = performance.now();
    const events = [];
    const taps = [];
    const counts = {};
    let first;
    let latest;
    let frame = 0;
    let settleTimer = 0;
    let pending = new Set();
    const environment = {
      baseline: "f695d25e",
      userAgent: navigator.userAgent,
      viewportAPI: Boolean(viewport),
      referrerOrigin: document.referrer ? new URL(document.referrer).origin : null,
      navigationType: performance.getEntriesByType("navigation")[0]?.type ?? null,
      dpr: devicePixelRatio,
    };
    const render = () => {
      output.textContent = JSON.stringify({ environment, first, latest, counts, events, taps }, null, 2);
    };
    const sample = () => {
      frame = 0;
      const reason = [...pending].join(", ");
      pending.clear();
      latest = { ms: Math.round(performance.now() - started), reason, ...viewportSnapshot(viewport, dynamicHeightRef.current) };
      first ??= latest;
      events.push(Object.fromEntries(Object.entries(latest).filter(([key]) =>
        ["ms","reason","scrollY","innerHeight","clientHeight","dynamicHeight","visualHeight","offsetTop","scale","visualBottom","fixedBottom","safeArea","appliedAdjustment"].includes(key))));
      if (events.length > 14) events.shift();
      render();
    };
    const schedule = (reason) => {
      counts[reason] = (counts[reason] || 0) + 1;
      pending.add(reason);
      if (!frame) frame = requestAnimationFrame(sample);
    };
    const observe = (reason) => () => {
      schedule(reason);
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => schedule("settled"), 180);
    };
    const pointer = (event) => {
      if (!(event.target instanceof Element) || panel.contains(event.target)) return;
      const target = event.target.closest("button, a") || event.target;
      taps.push({ x: event.clientX, y: event.clientY, target: target.tagName, className: target.getAttribute("class") });
      if (taps.length > 8) taps.shift();
      schedule("page pointerdown");
    };
    const listeners = [
      [window, "scroll", observe("window scroll")],
      [window, "resize", observe("window resize")],
      [window, "orientationchange", observe("orientationchange")],
      [window, "pageshow", observe("pageshow")],
      [document, "visibilitychange", observe("visibilitychange")],
      [viewport, "scroll", observe("visual scroll")],
      [viewport, "resize", observe("visual resize")],
    ];
    for (const [target, event, callback] of listeners) target?.addEventListener(event, callback, { passive: true });
    document.addEventListener("pointerdown", pointer, true);
    schedule("first frame");
    return () => {
      for (const [target, event, callback] of listeners) target?.removeEventListener(event, callback);
      document.removeEventListener("pointerdown", pointer, true);
      cancelAnimationFrame(frame);
      clearTimeout(settleTimer);
    };
  }, []);
  return <>
    <span ref={dynamicHeightRef} aria-hidden="true" style={{ position:"fixed", height:"100dvh", width:0, visibility:"hidden", pointerEvents:"none" }} />
    <details ref={panelRef} style={{ position:"fixed", top:8, left:8, right:8, zIndex:120, color:"#fff", font:"12px/1.35 monospace", pointerEvents:"none" }}>
      <summary style={{ width:"fit-content", padding:"5px 8px", borderRadius:6, background:"#25221f", pointerEvents:"auto" }}>뷰포트 진단 · f695d25e</summary>
      <button type="button" style={{ pointerEvents:"auto" }} onClick={async (event)=>{
        const button = event.currentTarget;
        try { await navigator.clipboard.writeText(outputRef.current.textContent); button.textContent = "복사됨"; }
        catch { button.textContent = "아래 결과를 길게 눌러 복사"; }
      }}>진단 결과 복사</button>
      <pre ref={outputRef} style={{ margin:0, maxHeight:"36vh", padding:8, overflow:"auto", background:"#25221f", whiteSpace:"pre-wrap", overflowWrap:"anywhere", pointerEvents:"auto" }} />
    </details>
  </>;
}

