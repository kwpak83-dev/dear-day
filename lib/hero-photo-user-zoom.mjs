// Admin preset zoom is absolute; the user control is a multiplier of it.
export const HERO_USER_ZOOM_MIN = 100;
export const HERO_USER_ZOOM_MAX = 200;
export const HERO_USER_ZOOM_STEP = 5;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const presetZoom = value => typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= 3 ? value : 1;
const validFactor = value => typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 2;

export function heroUserZoomControl(factor) {
  const value = Number(factor ?? 1);
  const relative = Number.isFinite(value) ? value : 1;
  return {
    percent: clamp(Math.round(relative * 100 / HERO_USER_ZOOM_STEP) * HERO_USER_ZOOM_STEP, HERO_USER_ZOOM_MIN, HERO_USER_ZOOM_MAX),
    legacyOutsideRange: relative < 1 || relative > 2,
  };
}

export function resolveHeroSlotZoom(base, override) {
  const preset = presetZoom(base);
  if (validFactor(override?.imageZoomFactor)) return preset * override.imageZoomFactor;
  // Pre-existing invitations stored an absolute slot zoom. Keep it unchanged
  // until the owner deliberately adjusts or resets this slot.
  const legacy = override?.imageZoom;
  return legacy != null && Number.isFinite(Number(legacy)) ? clamp(Number(legacy), 0.1, 3) : preset;
}

export function heroSlotZoomControl(base, override) {
  return heroUserZoomControl(validFactor(override?.imageZoomFactor) ? override.imageZoomFactor : resolveHeroSlotZoom(base, override) / presetZoom(base));
}

export function updateHeroSlotZoom(override, factor) {
  if (!validFactor(factor)) return override;
  const {imageZoom: _legacy, ...rest} = override || {};
  return {...rest, imageZoomFactor: factor};
}
