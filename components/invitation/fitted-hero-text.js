"use client";
import CurvedHeroText from "./curved-hero-text";
import { isHeroCurvature } from "../../lib/hero-text-curve.mjs";
import { heroTextWidthLayout } from "../../lib/hero-text-width.mjs";

// Keep the user's chosen font size. Long text wraps within the HERO width
// instead of shrinking based on the distance to the next text layer.
export default function FittedHeroText({ children, text, layer, textStyle, className, animationStyle }) {
  const { x, width } = heroTextWidthLayout(layer);
  if (layer.curvature && isHeroCurvature(layer.curvature)) {
    return <CurvedHeroText {...{ layer, text, textStyle, className, animationStyle, x, width }} />;
  }
  return <div className="dd-template-hero-text-layer" style={{
    left: `${x}%`,
    top: `${Math.min(100, Math.max(0, Number(layer.y ?? 50)))}%`,
    transform: `translate(-50%, -50%) rotate(${layer.rotation ?? 0}deg)`,
    width: "max-content", maxWidth: `${width}%`, textAlign: "center",
  }}><span className={className} style={{ ...textStyle, display: "inline-block", maxWidth: "100%", ...animationStyle }}>{children}</span></div>;
}
