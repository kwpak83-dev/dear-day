"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { getHeroFont } from "../../lib/hero-fonts";

const exitAnimation = "dd-hero-intro-exit";

function measureLines(node, text) {
  const textNode = node?.firstChild;
  if (!textNode || textNode.nodeType !== 3 || !text) return [];
  const lines = [];
  const range = document.createRange();
  // Use actual glyph positions, not character counts: wrapping depends on the selected font.
  for (let i = 0; i < text.length;) {
    const next = i + (text.codePointAt(i) > 0xffff ? 2 : 1);
    range.setStart(textNode, i);
    range.setEnd(textNode, next);
    const rect = range.getBoundingClientRect();
    const top = Math.round(rect.top * 2) / 2;
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.top - top) < 2) last.text += text.slice(i, next);
    else lines.push({ top, text: text.slice(i, next) });
    i = next;
  }
  range.detach?.();
  return lines.map(line => line.text.trim()).filter(Boolean);
}

export default function HeroIntro({ intro }) {
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, "_");
  const measureRef = useRef(null);
  const viewportRef = useRef(null);
  const introRef = useRef(null);
  const [phase, setPhase] = useState("preparing");
  const [canvasScale, setCanvasScale] = useState(1);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const updateScale = () => setCanvasScale(Math.min(1, viewport.clientWidth / 390));
    updateScale();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateScale) : null;
    observer?.observe(viewport);
    if (!observer) window.addEventListener("resize", updateScale);
    return () => { observer?.disconnect(); if (!observer) window.removeEventListener("resize", updateScale); };
  }, []);
  const [lines, setLines] = useState(null);
  const [writingFrames, setWritingFrames] = useState(null);
  const linesRef = useRef(null);
  const fontFamily = getHeroFont(intro.fontId).family;
  const total = intro.writeDuration + intro.holdDuration + intro.fadeDuration;
  const text = intro.text || "";

  useEffect(() => {
    window.__introDebug?.push({ ms: Math.round(performance.now() * 10) / 10, event: "intro-hydration-effect", detail: "Intro client effect committed; not global hydration completion" });
  }, []);

  useLayoutEffect(() => {
    const node = measureRef.current;
    if (!node) return;
    let active = true;
    let frame = 0;
    let observer;
    let fontTimeout;
    const update = () => {
      if (!active) return;
      const next = measureLines(node, text);
      setLines(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    // Never measure or reveal the lettering in a fallback font. The selected
    // font stylesheet can arrive after hydration in Kakao's in-app browser.
    const waitForFont = async () => {
      if (document.fonts?.load) {
        try {
          // Wait for the selected local font stylesheet to register its faces.
          const sheets = [...document.querySelectorAll('link[rel="stylesheet"]')]
            .filter(link => link.href.includes("/fonts/"));
          await Promise.all(sheets.map(link => new Promise(resolve => {
            if (link.sheet) return resolve();
            const done = () => { link.removeEventListener("load", done); link.removeEventListener("error", done); resolve(); };
            link.addEventListener("load", done, { once: true });
            link.addEventListener("error", done, { once: true });
            setTimeout(done, 2500);
          })));
          await document.fonts.load(`${intro.fontSize || 36}px ${fontFamily}`, text);
          await document.fonts.ready;
        } catch {
          // Font loading failures should not leave the intro stuck forever.
        }
      }
    };
    const prepare = async () => {
      await Promise.race([waitForFont(), new Promise(resolve => { fontTimeout = setTimeout(resolve, 5000); })]);
      clearTimeout(fontTimeout);
      if (!active) return;
      schedule();
      observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
      observer?.observe(node);
    };
    setLines(null);
    setWritingFrames(null);
    prepare();
    return () => {
      active = false;
      clearTimeout(fontTimeout);
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [text, fontFamily, intro.fontSize]);

  // Measure character boundaries on the intact rendered line, preserving cursive joins.
  // Each line keeps its original DOM text; only its reveal mask gains a writing rhythm.
  useLayoutEffect(() => {
    if (!lines?.length || !linesRef.current) return;
    const elements = [...linesRef.current.querySelectorAll(".dd-hero-intro-line")];
    const styles = elements.map((element, index) => {
      const node = element.firstChild;
      const line = lines[index];
      if (!node || !line) return "";
      const full = element.getBoundingClientRect();
      if (!full.width) return "";
      const range = document.createRange();
      const chars = Array.from(line);
      const weights = chars.map(ch => /\s/u.test(ch) ? 0.35 : 1);
      const totalWeight = weights.reduce((a, b) => a + b, 0);
      let offset = 0;
      let progress = 0;
      const frames = ["0%{clip-path:inset(-1em calc(100% + 1em) -1em -1em)}"];
      chars.forEach((ch, i) => {
        offset += ch.length;
        range.setStart(node, 0);
        range.setEnd(node, offset);
        const rect = range.getBoundingClientRect();
        const visible = Math.max(0, Math.min(100, (rect.right - full.left) / full.width * 100));
        const remaining = Math.max(-1, 100 - visible);
        const share = weights[i] / totalWeight * 100;
        const start = progress;
        progress += share;
        // A short settling moment between letters, without changing the total duration.
        const movingEnd = Math.max(start, progress - Math.min(share * 0.12, 0.65));
        frames.push(`${movingEnd.toFixed(3)}%{clip-path:inset(-1em calc(${remaining.toFixed(3)}% + 0em) -1em -1em)}`);
        if (i < chars.length - 1) frames.push(`${progress.toFixed(3)}%{clip-path:inset(-1em calc(${remaining.toFixed(3)}% + 0em) -1em -1em)}`);
      });
      range.detach?.();
      frames.push("100%{clip-path:inset(-1em -1em -1em -1em)}");
      return `@keyframes dd-intro-${instanceId}-letter-${index}{${frames.join("")}}`;
    });
    const next = styles.every(Boolean) ? styles.join("\n") : null;
    setWritingFrames(current => current === next ? current : next);
  }, [lines, fontFamily, intro.fontSize, canvasScale, instanceId]);

  const ready = Array.isArray(lines) && lines.length > 0;
  useLayoutEffect(() => {
    const element = introRef.current;
    if (!element?.parentElement.classList.contains("classic-hero")) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const skip = () => { if (motion.matches) setPhase("complete"); };
    skip();
    motion.addEventListener?.("change", skip);
    return () => motion.removeEventListener?.("change", skip);
  }, []);

  useLayoutEffect(() => {
    const element = introRef.current;
    if (!element?.parentElement.classList.contains("classic-hero") || lines === null) return;
    if (!ready || getComputedStyle(element).display === "none") {
      setPhase("complete");
      return;
    }
    setPhase(current => current === "preparing" ? "writing" : current);
    if (phase === "complete") return;
    let active = true;
    const finish = () => { if (active) setPhase("complete"); };
    const matchesExit = event => event.target === element && event.animationName === exitAnimation;
    const start = event => {
      if (matchesExit(event)) setPhase(current => current === "complete" ? current : "fading");
    };
    const end = event => { if (matchesExit(event)) finish(); };
    element.addEventListener("animationstart", start);
    element.addEventListener("animationend", end);
    element.addEventListener("animationcancel", end);
    const timer = requestAnimationFrame(() => {
      if (element.getAnimations) {
        const exit = element.getAnimations().find(animation => animation.animationName === exitAnimation);
        if (!exit) finish();
        else exit.finished.then(finish, finish);
      } else if (!getComputedStyle(element).animationName.split(", ").includes(exitAnimation)) finish();
    });
    // Older browsers without Web Animations can miss the CSS completion event.
    const fallback = element.getAnimations ? null : setTimeout(finish, total * 1000 + 500);
    return () => {
      active = false;
      cancelAnimationFrame(timer);
      clearTimeout(fallback);
      element.removeEventListener("animationstart", start);
      element.removeEventListener("animationend", end);
      element.removeEventListener("animationcancel", end);
    };
  }, [ready, lines === null, total, phase === "complete"]);

  const count = ready ? lines.reduce((sum, line) => sum + Array.from(line).length, 0) : 0;
  let elapsed = 0;
  const animatedLines = ready ? lines.map((line, index) => {
    const duration = intro.writeDuration * Array.from(line).length / count;
    const delay = elapsed;
    elapsed += duration;
    return <span key={index} className={`dd-hero-intro-line${writingFrames ? " dd-hero-intro-letter-write" : ""}`} style={{ ...(writingFrames ? { animationName: `dd-intro-${instanceId}-letter-${index}` } : {}), "--dd-intro-line-delay": `${delay}s`, "--dd-intro-line-duration": `${duration}s` }}>{line}</span>;
  }) : null;

  return <div ref={introRef} data-intro-phase={phase} className={`dd-hero-intro${ready || phase !== "preparing" ? " dd-hero-intro-ready" : ""}`} style={{ backgroundColor:intro.backgroundColor, "--dd-intro-write":`${intro.writeDuration}s`, "--dd-intro-hold":`${intro.holdDuration}s`, "--dd-intro-fade":`${intro.fadeDuration}s`, "--dd-intro-total":`${total}s` }} aria-hidden="true">
    <span ref={viewportRef} className="dd-hero-intro-viewport" style={{display:"flex",width:"100%",justifyContent:"center",alignItems:"center"}}><span className="dd-hero-intro-text-wrap" style={{ width:343.2, maxWidth:"none", flex:"none", zoom:canvasScale, fontFamily, fontSize:`${intro.fontSize}px`, color:intro.textColor }}>
      <span ref={measureRef} className="dd-hero-intro-measure">{text}</span>
      {writingFrames && <style>{writingFrames}</style>}
      {ready && <span ref={linesRef} className="dd-hero-intro-lines">{animatedLines}</span>}
    </span></span>
  </div>;
}
