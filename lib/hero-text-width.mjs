export const HERO_TEXT_WIDTH_MIN = 20;
export const HERO_TEXT_WIDTH_MAX = 100;
export const HERO_TEXT_WIDTH_DEFAULT = 80;

export function isHeroTextWidthPercent(value) {
  return Number.isInteger(value) && value >= HERO_TEXT_WIDTH_MIN && value <= HERO_TEXT_WIDTH_MAX;
}

export function heroTextWidthPercent(value) {
  return isHeroTextWidthPercent(value) ? value : HERO_TEXT_WIDTH_DEFAULT;
}

export function heroTextWidthLayout(layer) {
  const x = Math.min(100, Math.max(0, Number(layer.x ?? 50)));
  if (layer.textWidthEnabled !== true) return { x, width: 100 };

  // Keep a usable box at the edges without changing the stored coordinates.
  const inset = HERO_TEXT_WIDTH_MIN / 2;
  const center = Math.min(100 - inset, Math.max(inset, x));
  return { x: center, width: Math.min(heroTextWidthPercent(layer.textWidthPercent), 2 * Math.min(center, 100 - center)) };
}
