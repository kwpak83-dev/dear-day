export const TIMELINE_CLIPART_OPTIONS = [
  ["none", "사용 안 함"],
  ["bee", "🐝 꿀벌", "🐝"],
  ["heart", "❤️ 두근두근 하트", "❤️"],
  ["star", "⭐ 반짝이는 별", "⭐"],
];

export function normalizeTimelineClipart(value) {
  return TIMELINE_CLIPART_OPTIONS.some(([key]) => value === key) ? value : "none";
}

// Leave omitted individual sample fields absent so the common value can be inherited.
export function normalizeTimelineSampleClipart(sample) {
  return Object.hasOwn(sample, "timeline_moving_clipart")
    ? { timeline_moving_clipart: normalizeTimelineClipart(sample.timeline_moving_clipart) }
    : {};
}
