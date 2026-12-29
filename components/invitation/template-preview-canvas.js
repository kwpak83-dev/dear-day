"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { invitationPreviewWidth } from "../../lib/invitation-preview-layout.mjs";

const DESIGN_WIDTH = 390;

/**
 * Use an explicit design width for admin comparisons or the public viewport
 * policy for user previews. Fit those canvases by scaling the painted result.
 * This component owns layout only; data, navigation and demo permissions stay
 * with the calling page.
 */
export default function TemplatePreviewCanvas({
  children,
  stageClassName = "",
  canvasClassName = "",
  matchPublicViewport = false,
  fixedDesignWidth = false,
  desktopFixedWidth = false,
  renderWidth,
}) {
  const visualScale = matchPublicViewport || fixedDesignWidth || renderWidth !== undefined;
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const [scale, setScale] = useState(1);
  const [layoutWidth, setLayoutWidth] = useState(renderWidth ?? DESIGN_WIDTH);
  const [height, setHeight] = useState(undefined);

  const [measured, setMeasured] = useState(false);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const width = renderWidth ?? (fixedDesignWidth || !matchPublicViewport ? DESIGN_WIDTH : invitationPreviewWidth(window.innerWidth, desktopFixedWidth));
      if (stage.clientWidth <= 0) return;
      const nextScale = Math.min(1, stage.clientWidth / width);
      setLayoutWidth(width);
      setScale(nextScale);
      setMeasured(true);
      if (visualScale && canvasRef.current) setHeight(canvasRef.current.offsetHeight * nextScale);
    };
    measure();
    window.addEventListener("resize", measure);
    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    if (visualScale && canvasRef.current) observer.observe(canvasRef.current);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [matchPublicViewport, fixedDesignWidth, desktopFixedWidth, renderWidth, visualScale]);

  return (
    <div className={`dd-template-preview-stage ${stageClassName}`.trim()} ref={stageRef} style={{ ...(visualScale ? { height } : {}), ...(renderWidth !== undefined || desktopFixedWidth ? { maxWidth: renderWidth ?? DESIGN_WIDTH, marginInline: "auto" } : {}) }}>
      <div
        ref={canvasRef}
        className={`dd-template-preview-canvas full-invitation-renderer dd-bgm-public-style ${canvasClassName}`.trim()}
        style={{ visibility: measured ? "visible" : "hidden", ...(visualScale ? { position:"relative", left:"50%", margin:0, transform:`translateX(-50%) scale(${scale})`, transformOrigin:"top center" } : { zoom:scale }), width: layoutWidth, "--dd-template-preview-layout-width": `${layoutWidth}px`, "--dd-message-preview-layout-width": `${layoutWidth}px` }}
      >
        {children}
      </div>
    </div>
  );
}
