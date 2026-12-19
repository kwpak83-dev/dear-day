import CoupleIntro from "./couple-intro";
import LoveStory from "./love-story";
import WeddingContacts from "./wedding-contacts";
import ClassicTemplate from "./templates/classic-template";
import ModernTemplate from "./templates/modern-template";
import RomanticTemplate from "./templates/romantic-template";
import { getInvitationPresentation } from "./presentation";
import { normalizeTemplateConfig } from "../../lib/template-config";
import { resolveHeroSlotZoom } from "../../lib/hero-photo-user-zoom.mjs";
import { applyHeroDecorOverride } from "../../lib/hero-decor-overrides.mjs";
import { applyBodyStyleOverrides } from "../../lib/body-style-overrides";
import { readHeroPhotoGrayscaleChoice } from "../../lib/hero-photo-grayscale";
import { readHeroPhotoSaturationChoice } from "../../lib/hero-photo-saturation";
import TemplateBgm from "./template-bgm";
import SharedTemplateBgm from "./shared-template-bgm";
import TemplateScreenEffect from "./template-screen-effect";

export const TEMPLATE_IDS = {
  classic: "10000000-0000-4000-8000-000000000001",
  romantic: "10000000-0000-4000-8000-000000000002",
  modern: "10000000-0000-4000-8000-000000000003",
};

export const TEMPLATE_REGISTRY = {
  [TEMPLATE_IDS.classic]: ClassicTemplate,
  [TEMPLATE_IDS.romantic]: RomanticTemplate,
  [TEMPLATE_IDS.modern]: ModernTemplate,
};

export default function InvitationRenderer({ invitation, eventKind, eventTypeConfig, templateId, templateConfig, templateAssets, userBgmUrl, placeActions, afterMessage, children, previewSection, heroDemo = true }) {
  const Template = TEMPLATE_REGISTRY[templateId] || ClassicTemplate;
  const basePresentation = getInvitationPresentation(invitation, eventKind);
  const matrixFields = eventTypeConfig?.fields || {};
  const presentation = {
    ...basePresentation,
    heroTextContext: { invitation, fields: matrixFields, allowDemo: heroDemo },
    ...(matrixFields.subject?.state === "none" ? { title: "", heroTitle: "" } : {}),
    ...(matrixFields.host?.state === "none" ? { detail: "" } : {}),
    ...(matrixFields.schedule?.state === "none" ? { eventDate: "", eventTime: "", heroSchedule: "", schedule: "" } : {}),
    ...(matrixFields.venue?.state === "none" ? { venue: "", address: "", addressDetail: "" } : {}),
    ...(matrixFields.message?.state === "none" ? { message: "" } : {}),
  };
  const normalizedConfig = normalizeTemplateConfig(applyBodyStyleOverrides(templateConfig, invitation?.bodyStyleOverrides));
  normalizedConfig.messageDecorationEnabled = invitation?.messageDecorationEnabled !== false;
  // Per-slot photo adjustments reuse the existing HERO crop/zoom renderer.
  // Only image properties are user-editable; the admin frame geometry stays fixed.
  const slotAdjustments = invitation?.heroSlotAdjustments && typeof invitation.heroSlotAdjustments === "object" ? invitation.heroSlotAdjustments : {};
  if (Array.isArray(normalizedConfig?.hero?.photoLayers)) {
    normalizedConfig.hero = {...normalizedConfig.hero,photoLayers:normalizedConfig.hero.photoLayers.map(layer=>{
      const override=slotAdjustments[layer.id];
      if (!override || typeof override !== "object") return layer;
      const bounded=(value,min,max,fallback)=>Number.isFinite(Number(value))?Math.min(max,Math.max(min,Number(value))):fallback;
      return {...layer,imageX:bounded(override.imageX,0,100,layer.imageX??50),imageY:bounded(override.imageY,0,100,layer.imageY??50),imageZoom:resolveHeroSlotZoom(layer.imageZoom,override),imageFit:override.imageFit==="contain"?"contain":"cover"};
    })};
  }
  // Apply per-invitation choices after preset normalization, without mutating admin defaults.
  const grayscaleChoices = invitation?.heroPhotoGrayscaleOverrides;
  const saturationChoices = invitation?.heroPhotoSaturationOverrides;
  const selectedPresetId = invitation?.heroPresetId;
  const decorOverrides = invitation?.heroDecorOverrides?.[selectedPresetId];
  if (decorOverrides && Array.isArray(normalizedConfig.hero?.decorLayers)) {
    normalizedConfig.hero.decorLayers = normalizedConfig.hero.decorLayers.map(layer => applyHeroDecorOverride(layer, decorOverrides[layer.id]));
  }
  const coverSaturationChoice = readHeroPhotoSaturationChoice(saturationChoices, selectedPresetId);
  const coverGrayscaleChoice = readHeroPhotoGrayscaleChoice(grayscaleChoices, selectedPresetId);
  if (coverSaturationChoice !== undefined && ["photo", "frame"].includes(normalizedConfig?.hero?.mode)) {
    normalizedConfig.hero = { ...normalizedConfig.hero, userSaturationOverride: coverSaturationChoice };
  } else if (coverGrayscaleChoice !== undefined && normalizedConfig?.hero) {
    normalizedConfig.hero = { ...normalizedConfig.hero, photoGrayscale: coverGrayscaleChoice ? 100 : 0 };
  }
  if (Array.isArray(normalizedConfig?.hero?.photoLayers)) {
    normalizedConfig.hero = {
      ...normalizedConfig.hero,
      photoLayers: normalizedConfig.hero.photoLayers.map(layer => {
        const saturation = readHeroPhotoSaturationChoice(saturationChoices, selectedPresetId, layer.id);
        if (saturation !== undefined) return { ...layer, userSaturationOverride: saturation };
        const choice = readHeroPhotoGrayscaleChoice(grayscaleChoices, selectedPresetId, layer.id);
        return choice === undefined ? layer : { ...layer, userGrayscaleOverride: choice ? 100 : 0 };
      }),
    };
  }
  // Multi-photo HERO slots replace the legacy single cover visually, but keep
  // invitation.coverPhotoUrl saved for switching back to a single-photo HERO.
  if (Array.isArray(normalizedConfig?.hero?.photoLayers) && normalizedConfig.hero.photoLayers.length > 0) {
    presentation.coverPhotoUrl = "";
  }
  // User-specific photo focus overrides the rendered crop, never the shared Hero preset.
  const photoFrame = normalizedConfig?.hero?.photoFrame;
  const showEntirePhoto = invitation?.heroPhotoFit === "contain" && ["photo", "frame"].includes(normalizedConfig?.hero?.mode);
  if (showEntirePhoto) normalizedConfig.hero = { ...normalizedConfig.hero, userPhotoFit: "contain" };
  const focusX = Number(invitation?.heroPhotoFocusX);
  const focusY = Number(invitation?.heroPhotoFocusY);
  const photoZoom = Number(invitation?.heroPhotoZoom);
  const hasPhotoZoom = invitation?.heroPhotoZoom != null && Number.isFinite(photoZoom) && photoZoom >= 0.7 && photoZoom <= 2;
  const hasFocusX = invitation?.heroPhotoFocusX != null && Number.isFinite(focusX) && focusX >= 0 && focusX <= 100;
  const hasFocusY = invitation?.heroPhotoFocusY != null && Number.isFinite(focusY) && focusY >= 0 && focusY <= 100;
  if (normalizedConfig?.hero?.mode === "frame" && photoFrame && (hasFocusX || hasFocusY || hasPhotoZoom || showEntirePhoto)) {
    normalizedConfig.hero = {
      ...normalizedConfig.hero,
      photoFrame: {
        ...photoFrame,
        imageX: hasFocusX ? focusX : photoFrame.imageX,
        imageY: hasFocusY ? focusY : photoFrame.imageY,
        imageZoom: showEntirePhoto ? (hasPhotoZoom ? photoZoom : 1) : hasPhotoZoom ? (Number(photoFrame.imageZoom) > 0 ? Number(photoFrame.imageZoom) : 1) * photoZoom : photoFrame.imageZoom,
      },
    };
  } else if (normalizedConfig?.hero?.mode === "photo" && (hasFocusX || hasFocusY || hasPhotoZoom || showEntirePhoto)) {
    normalizedConfig.hero = {
      ...normalizedConfig.hero,
      positionX: hasFocusX ? focusX : normalizedConfig.hero.positionX,
      positionY: hasFocusY ? focusY : normalizedConfig.hero.positionY,
      zoom: showEntirePhoto ? (hasPhotoZoom ? photoZoom : 1) : hasPhotoZoom ? (Number(normalizedConfig.hero.zoom) > 0 ? Number(normalizedConfig.hero.zoom) : 1) * photoZoom : normalizedConfig.hero.zoom,
    };
  }
  // Keep user-uploaded slot photos separate from the shared admin preset assets.
  // Only active slot IDs are resolved, so changing HERO presets cannot leak old images.
  const slotPhotos = invitation?.heroSlotPhotos && typeof invitation.heroSlotPhotos === "object" && !Array.isArray(invitation.heroSlotPhotos) ? invitation.heroSlotPhotos : {};
  const resolvedAssets = { ...(templateAssets || {}) };
  for (const layer of normalizedConfig?.hero?.photoLayers || []) {
    const userUrl = slotPhotos[layer.id];
    if (typeof userUrl === "string" && /^https:\/\//i.test(userUrl)) resolvedAssets[`photo-slot:${layer.id}`] = userUrl;

  }
  const templateBgmUrl = normalizedConfig.bgm?.mode === "asset" ? resolvedAssets?.[normalizedConfig.bgm.assetId] : null;
  const bgmMode = invitation.bgmMode || "background";
  const bgmUrl = bgmMode === "none" ? null : (bgmMode === "user" || bgmMode === "upload") ? (userBgmUrl || null) : templateBgmUrl;
  const mode = invitation.screenEffectMode || (invitation.petalEffectEnabled === true ? "legacy-blossom" : "none");
  const allowedOrnaments = new Set(["green", "autumn", "snow", "snowman", "rose", "cherry-petal-real", "palm-leaf", "lavender", "daisy", "heart", "color-confetti", "gold-silver-confetti", "balloon", "bubble", "coffee-bean", "popcorn"]);
  const selectedOrnament = allowedOrnaments.has(invitation.userScreenEffectOrnament) ? invitation.userScreenEffectOrnament : "green";
  const templateScreenEffect = normalizedConfig.effects?.screenEffect;
  const defaultUserScreenEffect = { motion: "fall", count: 12, minSize: 18, maxSize: 24, minDuration: 20, maxDuration: 25, sway: 40, rotate: true, opacity: 0.8 };
  const screenEffect = mode === "background" ? templateScreenEffect : mode === "user" ? { ...defaultUserScreenEffect, ...(templateScreenEffect || {}), ornament: selectedOrnament } : mode === "legacy-blossom" ? { ornament: "blossom", motion: "flutter", count: 10, minSize: 14, maxSize: 28, minDuration: 10, maxDuration: 18, sway: 35, rotate: true, opacity: 0.75 } : null;
  const effectConfig = { ...normalizedConfig, effects: { ...normalizedConfig.effects, screenEffect } };
  if (["coupleIntro","loveStory"].includes(previewSection)) return <Template presentation={presentation} eventKind="wedding" templateConfig={{...normalizedConfig,effects:{...normalizedConfig.effects,scrollReveal:"none"}}} templateAssets={resolvedAssets} sectionPreview={<div className="dd-wedding-after-message">{previewSection==="coupleIntro"?<CoupleIntro invitation={invitation}/>:<LoveStory invitation={invitation}/>}</div>} screenEffect={<TemplateScreenEffect config={effectConfig} assets={resolvedAssets}/>}/>;
  return <Template presentation={presentation} templateConfig={normalizedConfig} templateAssets={resolvedAssets} eventKind={eventKind || invitation.eventKind || "wedding"} placeActions={placeActions} weddingContacts={(eventKind || invitation.eventKind) === "wedding" ? null : <WeddingContacts invitation={invitation} eventTypeConfig={eventTypeConfig} />} bgmControl={bgmMode === "background" && normalizedConfig.bgm?.mode === "shared" ? <SharedTemplateBgm trackId={normalizedConfig.bgm.assetId} /> : <TemplateBgm src={bgmUrl} />} screenEffect={<TemplateScreenEffect config={effectConfig} assets={resolvedAssets} />} afterMessage={(eventKind || invitation.eventKind) === "wedding" ? <div className="dd-wedding-after-message">{afterMessage}<WeddingContacts invitation={invitation} eventTypeConfig={eventTypeConfig} /><CoupleIntro invitation={{ ...invitation, eventKind: "wedding" }} /><LoveStory invitation={{ ...invitation, eventKind: "wedding" }} /></div> : afterMessage}>{children}</Template>;
}
