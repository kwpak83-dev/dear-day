"use client";

import { useId, useLayoutEffect, useState } from "react";
import { heroArc } from "../../lib/hero-text-curve.mjs";

// Measure native line breaks outside the scaled/rotated preview, in the
// same 390-unit design space as the straight HERO layers (8px side padding).
function measureLines(text, width, font, whiteSpace) {
  const probe = document.createElement("div");
  Object.assign(probe.style, font, {
    position: "fixed", visibility: "hidden", left: "0", top: "0",
    width: Math.max(1, width - 16) + "px", whiteSpace,
    overflowWrap: "anywhere", lineHeight: "2", textAlign: "left",
  });
  document.body.append(probe);
  try {
    const range = document.createRange();
    const lines = [];
    for (const paragraph of text.split(/\r?\n/)) {
      if (!paragraph) { lines.push({ value: "", length: 0 }); continue; }
      probe.textContent = paragraph;
      const node = probe.firstChild;
      let start = 0, offset = 0, center;
      const finish = end => {
        range.setStart(node, start);
        range.setEnd(node, end);
        lines.push({ value: paragraph.slice(start, end), length: range.getBoundingClientRect().width });
        start = end;
      };
      for (const char of paragraph) {
        range.setStart(node, offset);
        range.setEnd(node, offset + char.length);
        const rect = range.getBoundingClientRect();
        if (center !== undefined && rect.top > center) finish(offset);
        center = rect.top + rect.height / 2;
        offset += char.length;
      }
      finish(offset);
    }
    return lines;
  } finally {
    probe.remove();
  }
}

export default function CurvedHeroText({ layer, text, textStyle, className, animationStyle, x, width, sample = false }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [lines, setLines] = useState([]);
  const { fontFamily, fontStyle, fontWeight, color, opacity } = textStyle;
  const whiteSpace = textStyle.whiteSpace === "nowrap" ? "nowrap" : "pre-wrap";
  const size = Math.max(8, Math.min(100, layer.fontSize ?? 32));
  const spacing = layer.letterSpacing ?? 0;
  const available = 390 * width / 100;

  useLayoutEffect(() => {
    const font = { fontFamily, fontStyle, fontWeight, fontSize: size + "px", letterSpacing: spacing + "px" };
    const measure = () => setLines(measureLines(text, available, font, whiteSpace));
    const onLoad = event => {
      if (event.fontfaces.some(face => fontFamily.includes(face.family.replace(/['"]/g, "")))) measure();
    };
    measure();
    // HeroFontGate starts loading stylesheets during hydration.
    document.fonts?.addEventListener("loadingdone", onLoad);
    return () => document.fonts?.removeEventListener("loadingdone", onLoad);
  }, [text, available, fontFamily, fontStyle, fontWeight, size, spacing, whiteSpace]);

  if (!lines.length) return null;
  const boxWidth = Math.min(available, Math.max(...lines.map(line => line.length)) + 16);
  let height = 0;
  const rows = lines.map(({ value, length }) => {
    const arc = heroArc(length, size, value.length > 1 ? layer.curvature : 0);
    const rowHeight = size * (layer.lineHeight ?? 1.5) + arc.height;
    height += rowHeight;
    return { value, path: arc.path, y: height - rowHeight / 2 };
  });
  const gradient = layer.gradient?.enabled ? layer.gradient : null;
  const stroke = layer.stroke?.enabled ? layer.stroke : null;
  // Only move an edge layer inward if the rotated box would cross the cover.
  // Keep the stored anchor intact, including when switching back to straight.
  const radians = (layer.rotation ?? 0) * Math.PI / 180;
  const sin = Math.abs(Math.sin(radians)), cos = Math.abs(Math.cos(radians));
  const insetX = Math.min(50, (boxWidth * cos + height * sin) / 7.8);
  const insetY = `min(50%, ${(height * cos + boxWidth * sin) / 7.8}cqw)`;
  return <div className={sample ? undefined : "dd-template-hero-text-layer"} style={sample ? { width: (boxWidth / 3.9) + "%", margin: "auto" } : {
    left: Math.max(insetX, Math.min(100 - insetX, x)) + "%",
    top: `clamp(${insetY}, ${Number(layer.y ?? 50)}%, 100% - ${insetY})`,
    transform: `translate(-50%, -50%) rotate(${layer.rotation ?? 0}deg)`,
    padding: 0, width: (boxWidth / 3.9) + "%", textShadow: "none",
  }}>
    <svg role="img" aria-label={text} viewBox={`0 0 ${boxWidth} ${height}`}
      className={className} style={{ display: "block", width: "100%", height: "auto", overflow: "visible", ...animationStyle }}>
      <defs>
        {gradient && <linearGradient id={id+"-fill"} gradientTransform={`rotate(${gradient.angle-90} .5 .5)`}>
          <stop stopColor={gradient.start}/><stop offset="1" stopColor={gradient.end}/>
        </linearGradient>}
        {rows.map((row, i) => <path key={i} id={id+"-"+i} d={row.path}/>)}
      </defs>
      <g opacity={opacity} transform={`translate(${boxWidth/2} 0)`}>
        {rows.map((row, i) => row.value && <text key={i} transform={`translate(0 ${row.y})`}
          textAnchor="middle" dominantBaseline="central"
          fill={gradient ? `url(#${id}-fill)` : color} stroke={stroke?.color ?? "none"}
          strokeWidth={stroke?.width} paintOrder="stroke fill"
          style={{ fontFamily, fontWeight, fontStyle, fontSize: size, letterSpacing: spacing + "px",
            whiteSpace: "pre", textShadow: textStyle.textShadow || "none" }}>
          <textPath href={"#"+id+"-"+i} startOffset="50%">{row.value}</textPath>
        </text>)}
      </g>
    </svg>
  </div>;
}
