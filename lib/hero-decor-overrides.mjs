export const HERO_DECOR_LABEL = "업체 로고";
export const HERO_DECOR_ADDITION_LIMIT = 2;
export const HERO_DECOR_LABEL_LIMIT = 40;
export const HERO_DECOR_MAX_PRESETS = 24;
export const HERO_DECOR_MAX_LAYERS = 24;
export const HERO_DECOR_RANGES = { x: [0, 100], y: [0, 100], width: [1, 100], rotation: [-180, 180], opacity: [0, 1] };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const layerId = /^[a-z0-9_-]{1,100}$/i;
const record = value => value && typeof value === "object" && !Array.isArray(value);

export function isHeroDecorAddition(layer) {
  return layer.userReplaceable === true && layer.additionSlot === true;
}

export function validHeroDecorAdditionSlots(layers) {
  return layers.filter(isHeroDecorAddition).length <= HERO_DECOR_ADDITION_LIMIT
    && layers.every(layer => layer.additionSlot === undefined || layer.additionSlot === false || isHeroDecorAddition(layer));
}

export function heroDecorImageSource(layer, assets) {
  return layer.customUrl || (!isHeroDecorAddition(layer) ? assets[layer.assetId] : undefined);
}

export function heroDecorLabel(layer, fallback = HERO_DECOR_LABEL) {
  return typeof layer.replacementLabel === "string"
    ? layer.replacementLabel.trim().slice(0, HERO_DECOR_LABEL_LIMIT) || fallback
    : fallback;
}

export function heroDecorOverrides(value) {
  if (!record(value) || Object.keys(value).length > HERO_DECOR_MAX_PRESETS) return null;
  for (const [preset, layers] of Object.entries(value)) {
    if (!uuid.test(preset) || !record(layers) || Object.keys(layers).length > HERO_DECOR_MAX_LAYERS) return null;
    for (const [id, override] of Object.entries(layers)) {
      if (!layerId.test(id) || id === "__proto__" || !record(override)) return null;
      for (const [key, field] of Object.entries(override)) {
        if (key === "url" && typeof field === "string" && field.length <= 2048) continue;
        if (key === "visible" && typeof field === "boolean") continue;
        if (!Object.hasOwn(HERO_DECOR_RANGES, key)) return null;
        const [min, max] = HERO_DECOR_RANGES[key];
        if (!Number.isFinite(field) || field < min || field > max) return null;
      }
    }
  }
  return value;
}

export function heroDecorPhotoPath(url, origin, ownerId, eventId) {
  if (!origin || !uuid.test(ownerId || "") || !uuid.test(eventId || "") || typeof url !== "string") return null;
  const path = `${ownerId}/photo/${eventId}/`;
  const prefix = `${origin.replace(/\/$/, "")}/storage/v1/object/public/invitation-photos/${path}`;
  if (!url.startsWith(prefix)) return null;
  const filename = url.slice(prefix.length);
  return filename.endsWith(".webp") && uuid.test(filename.slice(0, -5)) ? path + filename : null;
}

export function scopedHeroDecorOverrides(input, origin, ownerId, eventId) {
  const overrides = heroDecorOverrides(input);
  if (!overrides) return undefined;
  return Object.fromEntries(Object.entries(overrides).map(([preset, layers]) => [preset,
    Object.fromEntries(Object.entries(layers).map(([id, { url, ...rest }]) => [id,
      heroDecorPhotoPath(url, origin, ownerId, eventId) ? { ...rest, url } : rest]))]));
}

export function applyHeroDecorOverride(layer, override) {
  if (layer.userReplaceable !== true || !record(override)) return layer;
  const layout = Object.fromEntries(Object.entries(HERO_DECOR_RANGES).flatMap(([key, [min, max]]) =>
    Number.isFinite(override[key]) && override[key] >= min && override[key] <= max ? [[key, override[key]]] : []));
  const customUrl = typeof override.url === "string" && /^https?:\/\//i.test(override.url) ? override.url : undefined;
  return { ...layer, ...layout, ...(customUrl ? { scaleY: layer.scaleX ?? 100 } : {}),
    ...(typeof override.visible === "boolean" ? { visible: override.visible } : {}),
    customUrl };
}
