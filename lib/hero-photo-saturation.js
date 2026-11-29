import { readHeroPhotoChoice, readHeroPhotoGrayscaleChoice, validHeroPhotoOverrides } from "./hero-photo-grayscale.js";

const validSaturation = value => Number.isInteger(value) && value >= 0 && value <= 200;
export const validHeroPhotoSaturationOverrides = value => validHeroPhotoOverrides(value, validSaturation);

export function readHeroPhotoSaturationChoice(value, presetId, slotId = null) {
  const choice = readHeroPhotoChoice(value, presetId, slotId);
  return validSaturation(choice) ? choice : undefined;
}

export function heroPhotoSaturationValue(invitation, hero, layer) {
  const args = [invitation.heroPresetId, layer?.id ?? null];
  const explicit = readHeroPhotoSaturationChoice(invitation.heroPhotoSaturationOverrides, ...args);
  if (explicit !== undefined) return explicit;
  const legacy = readHeroPhotoGrayscaleChoice(invitation.heroPhotoGrayscaleOverrides, ...args);
  const adminGray = layer ? layer.grayscale : hero?.photoGrayscale;
  const grayscale = legacy === undefined
    ? (Number.isFinite(adminGray) && adminGray >= 0 && adminGray <= 100 ? adminGray : 0)
    : legacy ? 100 : 0;
  const frameSaturation = hero?.photoEffects?.saturation;
  const base = !layer && hero?.mode === "frame" && Number.isFinite(frameSaturation) && frameSaturation >= 0 && frameSaturation <= 200
    ? frameSaturation : 100;
  return Math.round(base * (1 - grayscale / 100));
}

// Resetting a photo removes only its own choice; every other slot and preset survives.
export function updateHeroPhotoChoice(overrides, presetId, slotId, value) {
  const result = { ...overrides };
  const preset = { ...result[presetId] };
  if (slotId === null) {
    if (value === undefined) delete preset.cover;
    else preset.cover = value;
  } else {
    const slots = { ...preset.slots, [slotId]: value };
    if (value === undefined) delete slots[slotId];
    if (Object.keys(slots).length) preset.slots = slots;
    else delete preset.slots;
  }
  if (Object.keys(preset).length) result[presetId] = preset;
  else delete result[presetId];
  return result;
}
