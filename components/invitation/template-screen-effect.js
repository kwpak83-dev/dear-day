"use client";

import { getScreenOrnament, resolveScreenEffectMotion } from "../../lib/screen-effect-catalog.mjs";
import { useEffect, useRef } from "react";

export default function TemplateScreenEffect({ config, assets = {} }) {
  const effectRef = useRef(null);
  const effect = config?.effects?.screenEffect;
  const paths = getScreenOrnament(effect?.ornament)?.paths;
  const customSrc = effect?.assetId ? assets[effect.assetId] : null;
  const hasEffect = Boolean(effect && (paths?.length || customSrc));
  const motion = resolveScreenEffectMotion(effect?.motion);
  const clipToBody = motion === "rise" || motion === "float";
  const range = (min, max, index, factor) => min + ((index * factor) % 101) / 100 * (max - min);

  useEffect(() => {
    const layer = effectRef.current;
    if (!layer || motion === "sparkle") return;
    const article = layer.parentElement;
    if (!article?.matches(".invitation-template")) return;
    const hero = article.querySelector(":scope > [data-share-hero]");
    if (!hero && !clipToBody) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const layerRect = layer.getBoundingClientRect();
      // Preview canvases can scale the viewport rectangles. CSS top uses layout pixels.
      const scale = layer.offsetWidth ? layerRect.width / layer.offsetWidth : 1;
      if (!scale) return;
      const bodyStart = Math.max(0, hero ? (hero.getBoundingClientRect().bottom - layerRect.top) / scale : 0);
      if (clipToBody) {
        const bodyEnd = (article.getBoundingClientRect().bottom - layerRect.top) / scale;
        layer.style.setProperty("--dd-screen-body-clip", "inset(" + bodyStart + "px 0 " + (-bodyEnd) + "px)");
        return;
      }
      // The sticky layer has zero layout height. Extend the clip into the
      // falling path but never paint above the cover's bottom edge.
      layer.style.setProperty("--dd-screen-body-clip", `inset(${bodyStart}px -100vw -150vh -100vw)`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    if (hero) observer?.observe(hero);
    observer?.observe(article);
    observer?.observe(layer);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      layer.style.removeProperty("--dd-screen-body-clip");
    };
  }, [hasEffect, motion, clipToBody]);
  if (!hasEffect) return null;
  return <div ref={effectRef} className={`dd-template-screen-effect dd-template-screen-effect--${motion}`} aria-hidden="true">
    {Array.from({ length: Math.min(24, effect.count || 8) }, (_, index) => {
      const src = paths ? paths[index % paths.length] : customSrc;
      const size = range(effect.minSize ?? 18, effect.maxSize ?? 36, index, 47);
      const duration = range(effect.minDuration ?? 10, effect.maxDuration ?? 18, index, 61);
      return <img key={index} src={src} alt="" style={{
        "--dd-screen-x": `${range(2, 96, index, 37)}%`,
        "--dd-screen-y": `${range(8, 85, index, 53)}vh`,
        ...(clipToBody ? { "--dd-screen-height-ratio": range(0.08, 0.85, index, 53) } : {}),
        "--dd-screen-size": `${size}px`,
        "--dd-screen-duration": `${duration}s`,
        "--dd-screen-delay": `-${range(0, duration, index, 71)}s`,
        "--dd-screen-sway": `${index % 2 ? effect.sway ?? 30 : -(effect.sway ?? 30)}px`,
        "--dd-screen-rotation": effect.rotate ? `${180 + (index % 5) * 72}deg` : "0deg",
        "--dd-screen-opacity": effect.opacity ?? 0.8,
      }} />;
    })}
  </div>;
}
