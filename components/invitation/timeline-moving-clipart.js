"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { TIMELINE_CLIPART_OPTIONS } from "../../lib/timeline-clipart";

export default function TimelineMovingClipart({ clipart, milestoneIds }) {
  const ref = useRef(null);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    const art = ref.current;
    const list = art.parentElement;
    const dots = [...list.querySelectorAll(".dd-growth-timeline-marker > i")];
    const viewport = list.closest(".preview-content, .full-preview-scroll, .admin-draft-preview-scroll, .admin-draft-full-preview, .dd-template-preview-scroll, .dd-preview-scroll");
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = list.getBoundingClientRect();
      const bounds = viewport?.getBoundingClientRect();
      const top = Math.max(0, bounds?.top ?? 0);
      const bottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight);
      const visible = bottom > top && rect.bottom > top && rect.top < bottom && rect.height > 0 && rect.width > 0;
      art.style.opacity = visible ? "1" : "0";
      if (!visible) return;
      const focus = top + (bottom - top) * 0.55;
      let nearest;
      for (const dot of dots) {
        const box = dot.getBoundingClientRect();
        const center = box.top + box.height / 2;
        if (!nearest || Math.abs(center - focus) < Math.abs(nearest.center - focus)) nearest = { box, center };
      }
      if (!nearest) return;
      // A scaled preview reports visual pixels. Translate the dot center back into list layout pixels.
      art.style.top = (nearest.center - rect.top) * list.offsetHeight / rect.height + "px";
      art.style.left = (nearest.box.left + nearest.box.width / 2 - rect.left) * list.offsetWidth / rect.width + "px";
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    document.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(list);
    if (viewport) resize?.observe(viewport);
    for (const dot of dots) resize?.observe(dot.closest(".dd-growth-timeline-item"));
    return () => {
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      resize?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [milestoneIds]);

  return <span className="dd-growth-timeline-clipart" ref={ref} aria-hidden="true">
    {failed ? TIMELINE_CLIPART_OPTIONS.find(([key]) => clipart === key)?.[2]
      : <img src={`/images/love-story-${clipart}.webp`} alt="" onError={() => setFailed(true)} />}
  </span>;
}
