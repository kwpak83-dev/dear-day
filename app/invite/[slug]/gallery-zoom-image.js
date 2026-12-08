"use client";

import { useEffect, useRef } from "react";
import { boundGalleryZoom, gallerySwipeDirection, zoomGalleryAround } from "../../../lib/gallery-lightbox-zoom.mjs";

const initialZoom = { scale: 1, x: 0, y: 0 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export default function GalleryZoomImage({ src, alt, onSwipe }) {
  const viewport = useRef(null);
  const image = useRef(null);
  const zoom = useRef(initialZoom);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const tap = useRef(null);
  const pointerType = useRef(null);

  const apply = next => {
    const frame = viewport.current;
    const photo = image.current;
    if (!photo?.offsetWidth || !photo.offsetHeight || !frame) return;
    const value = boundGalleryZoom(next.scale, next.x, next.y, photo.offsetWidth, photo.offsetHeight,
      frame.clientWidth, frame.clientHeight);
    zoom.current = value;
    photo.style.transform = value.scale === 1 ? "" : "translate(" + value.x + "px," + value.y + "px) scale(" + value.scale + ")";
    frame.toggleAttribute("data-zoomed", value.scale > 1);
  };

  useEffect(() => {
    const frame = viewport.current;
    const reset = () => {
      pointers.current.clear();
      gesture.current = null;
      tap.current = null;
      apply(initialZoom);
    };
    window.addEventListener("resize", reset);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reset);
    if (frame) observer?.observe(frame);
    return () => {
      window.removeEventListener("resize", reset);
      observer?.disconnect();
    };
  }, []);

  const point = event => {
    const rect = viewport.current.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
  };

  const rebase = multi => {
    const [first, second] = pointers.current.values();
    gesture.current = first ? {
      start: first,
      multi,
      zoom: zoom.current,
      pinch: second ? { center: midpoint(first, second), distance: distance(first, second) } : null,
    } : null;
  };

  const toggle = at => apply(zoom.current.scale > 1 ? initialZoom : zoomGalleryAround(zoom.current, 2, at));

  const start = event => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointerType.current = event.pointerType;
    if (pointers.current.size) tap.current = null;
    pointers.current.set(event.pointerId, point(event));
    event.currentTarget.setPointerCapture(event.pointerId);
    rebase(pointers.current.size > 1);
  };

  const move = event => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, point(event));
    const [first, second] = pointers.current.values();
    const current = gesture.current;
    if (current.pinch && second && current.pinch.distance > 0) {
      const scale = current.zoom.scale * distance(first, second) / current.pinch.distance;
      apply(zoomGalleryAround(current.zoom, scale, current.pinch.center, midpoint(first, second)));
    } else if (!second && current.zoom.scale > 1) {
      apply({
        scale: current.zoom.scale,
        x: current.zoom.x + first.x - current.start.x,
        y: current.zoom.y + first.y - current.start.y,
      });
    }
  };

  const finish = (event, cancelled = false) => {
    if (!pointers.current.has(event.pointerId)) return;
    const current = gesture.current;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size) {
      tap.current = null;
      rebase(true);
      return;
    }
    gesture.current = null;
    if (cancelled || current.multi) { tap.current = null; return; }
    const end = point(event);
    const swipe = gallerySwipeDirection(current.start, end, current.zoom.scale > 1);
    if (event.pointerType !== "mouse" && swipe) { tap.current = null; onSwipe(swipe); return; }
    if (event.pointerType !== "touch" || distance(current.start, end) > 12) { tap.current = null; return; }
    const previous = tap.current;
    const now = performance.now();
    if (previous && now - previous.time < 300 && distance(previous.point, end) < 26) {
      tap.current = null;
      toggle(end);
    } else {
      tap.current = { point: end, time: now };
    }
  };

  return <div ref={viewport} className="gallery-viewer-image gallery-viewer-image--zoom"
    onPointerDown={start} onPointerMove={move} onPointerUp={finish}
    onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
    onDoubleClick={event => { if (pointerType.current === "mouse") toggle(point(event)); }}>
    <img ref={image} src={src} alt={alt} decoding="async" draggable={false} />
  </div>;
}


