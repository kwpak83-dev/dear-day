"use client";

import { useLayoutEffect, useRef } from "react";

function FittedEventDate({ date, className }) {
  const summary = useRef(null);
  const refresh = useRef(null);
  const { koreanDate, koreanTime, englishDate, englishTime, targetDateTime } = date;

  useLayoutEffect(() => {
    const element = summary.current;
    const invitation = element.closest(".invitation-template");
    const lines = Array.from(element.children);
    // An offscreen-sized copy keeps font metrics and padding separate from
    // the displayed lines. Changes to the fitted scale cannot resize it.
    const probe = document.createElement("span");
    probe.className = "dd-event-date-probe";
    probe.setAttribute("aria-hidden", "true");
    const copies = lines.map(line => line.cloneNode(true));
    probe.append(...copies);
    element.append(probe);
    const rangeFor = line => {
      const range = document.createRange();
      range.selectNodeContents(line.firstElementChild);
      return range;
    };
    const textRanges = copies.map(rangeFor);
    const visibleRanges = lines.map(rangeFor);

    const scaleProperty = "--dd-event-date-scale";
    const update = () => {
      if (invitation?.offsetWidth) {
        const article = invitation.getBoundingClientRect();
        const previewScale = article.width / invitation.offsetWidth;
        const box = element.getBoundingClientRect();
        if (previewScale > 0 && box.width > 0) {
          const style = getComputedStyle(element);
          const paddingOffset = (parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / 2;
          const center = (article.left + article.width / 2 - box.left - box.width / 2) / previewScale - paddingOffset;
          const inset = Math.min(50, Math.max(25, invitation.clientWidth * 0.09));
          element.style.setProperty("--dd-event-date-width", `${Math.max(1, invitation.clientWidth - inset * 2)}px`);
          element.style.setProperty("--dd-event-date-offset", `${center}px`);
        }
      }
      const boxes = lines.map(line => line.getBoundingClientRect());
      const widths = boxes.map(box => box.width);
      if (widths.some(width => !width)) return;
      const fitRatio = (reserve = 0) => Math.min(...textRanges.map((range, index) =>
        widths[index] * (1 - reserve) / range.getBoundingClientRect().width));
      const ratio = fitRatio();
      if (ratio >= 1) {
        element.style.setProperty(scaleProperty, "1");
        return;
      }
      // Both rectangles include the same preview transform. CSS zoom scales
      // the complete inline run, including letter spacing and the clock.
      let scale = fitRatio(0.02);
      try {
        for (let step = 0; step < 4; step++) {
          probe.style.setProperty(scaleProperty, String(scale));
          const correction = fitRatio(0.02);
          if (correction >= 1) break;
          scale *= correction;
        }
        element.style.setProperty(scaleProperty, String(scale));
        // Account for side bearings and subpixel positioning in the live row.
        for (let step = 0; step < 3; step++) {
          const correction = Math.min(...visibleRanges.map((range, index) => {
            const rect = range.getBoundingClientRect();
            const box = boxes[index];
            const center = (box.left + box.right) / 2;
            return box.width / (2 * Math.max(center - rect.left, rect.right - center));
          }));
          if (correction >= 1) break;
          scale *= correction * 0.98;
          element.style.setProperty(scaleProperty, String(scale));
        }
      } finally {
        probe.style.setProperty(scaleProperty, "1");
      }
    };

    probe.style.setProperty(scaleProperty, "1");
    let frame = 0;
    const observedWidths = new WeakMap();
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(entries => {
      let resized = false;
      for (const entry of entries) {
        const next = entry.contentRect.width;
        resized ||= next !== observedWidths.get(entry.target);
        observedWidths.set(entry.target, next);
      }
      if (resized) schedule();
    });
    observer?.observe(element);
    if (invitation) observer?.observe(invitation);
    copies.forEach(copy => observer?.observe(copy));
    if (!observer) window.addEventListener("resize", schedule);
    document.fonts?.addEventListener("loadingdone", schedule);
    document.fonts?.addEventListener("loadingerror", schedule);
    refresh.current = schedule;
    update();
    return () => {
      cancelAnimationFrame(frame);
      refresh.current = null;
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      document.fonts?.removeEventListener("loadingdone", schedule);
      document.fonts?.removeEventListener("loadingerror", schedule);
      probe.remove();
    };
  }, [koreanDate, koreanTime, englishDate, englishTime, className]);
  useLayoutEffect(() => { refresh.current?.(); });

  return <time ref={summary} className={className} data-event-date-summary dateTime={targetDateTime}>
    <span className="dd-event-date-line" lang="ko">
      <span className="dd-event-date-text">
        {koreanTime ? `${koreanDate} | ${koreanTime}` : koreanDate}
      </span>
    </span>
    <span className="dd-event-date-line dd-event-date-english" lang="en">
      <span className="dd-event-date-text">
        {englishTime ? `${englishDate} | ${englishTime}` : englishDate}
      </span>
    </span>
  </time>;
}

export default function EventDateSummary({ date, fallback, className }) {
  if (!date) return fallback ? <time className={className}>{fallback}</time> : null;
  return <FittedEventDate date={date} className={className} />;
}
