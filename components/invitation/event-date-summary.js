"use client";

import { useLayoutEffect, useRef } from "react";

function FittedEventDate({ date, className }) {
  const summary = useRef(null);
  const { koreanDate, koreanTime, englishDate, englishTime, targetDateTime } = date;

  useLayoutEffect(() => {
    const element = summary.current;
    const lines = Array.from(element.children);
    // An offscreen-sized copy keeps font metrics and padding separate from
    // the displayed lines. Changes to the fitted scale cannot resize it.
    const probe = document.createElement("span");
    probe.className = "dd-event-date-probe";
    probe.setAttribute("aria-hidden", "true");
    const copies = lines.map(line => line.cloneNode(true));
    probe.append(...copies);
    element.append(probe);

    const scaleProperty = "--dd-event-date-scale";
    const fits = () => copies.every((copy, index) => copy.offsetWidth <= lines[index].clientWidth);
    const apply = (scale, singleLine) => {
      element.style.setProperty(scaleProperty, String(scale));
      element.toggleAttribute("data-date-single-line", singleLine);
    };
    const update = () => {
      if (lines.some(line => !line.clientWidth)) return;
      if (fits()) {
        apply(1, true);
        return;
      }

      const baseSizes = copies.map(copy => parseFloat(getComputedStyle(copy).fontSize));
      // Protect both languages while preserving their original size ratio.
      // If a theme starts below these floors, keep its own base sizes.
      const minimum = Math.min(1, Math.max(12 / baseSizes[0], 11 / baseSizes[1]));
      try {
        probe.style.setProperty(scaleProperty, String(minimum));
        if (!fits()) {
          apply(minimum, false);
          return;
        }
        let low = minimum;
        let high = 1;
        for (let step = 0; step < 7; step++) {
          const middle = (low + high) / 2;
          probe.style.setProperty(scaleProperty, String(middle));
          if (fits()) low = middle;
          else high = middle;
        }
        apply(low, true);
      } finally {
        probe.style.setProperty(scaleProperty, "1");
      }
    };

    probe.style.setProperty(scaleProperty, "1");
    let frame = 0;
    let width;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(entries => {
      const resized = entries.some(entry => {
        if (entry.target !== element) return true;
        const next = entry.contentRect.width;
        if (next === width) return false;
        width = next;
        return true;
      });
      if (resized) schedule();
    });
    observer?.observe(element);
    copies.forEach(copy => observer?.observe(copy));
    if (!observer) window.addEventListener("resize", schedule);
    document.fonts?.addEventListener("loadingdone", schedule);
    document.fonts?.addEventListener("loadingerror", schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      document.fonts?.removeEventListener("loadingdone", schedule);
      document.fonts?.removeEventListener("loadingerror", schedule);
      probe.remove();
    };
  }, [koreanDate, koreanTime, englishDate, englishTime, className]);

  return <time ref={summary} className={className} data-event-date-summary dateTime={targetDateTime}>
    <span className="dd-event-date-line" lang="ko">
      <span className="dd-event-date-text">
        {koreanDate}{koreanTime && <>{" "}<span className="dd-event-date-clock">| {koreanTime}</span></>}
      </span>
    </span>
    <span className="dd-event-date-line dd-event-date-english" lang="en">
      <span className="dd-event-date-text">
        {englishDate}{englishTime && <>{" "}<span className="dd-event-date-clock">| {englishTime}</span></>}
      </span>
    </span>
  </time>;
}

export default function EventDateSummary({ date, fallback, className }) {
  if (!date) return fallback ? <time className={className}>{fallback}</time> : null;
  return <FittedEventDate date={date} className={className} />;
}
