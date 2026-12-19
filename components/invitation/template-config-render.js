import { heroDecorImageSource } from "../../lib/hero-decor-overrides.mjs";
import { readHeroDirectText, resolveHeroText } from "../../lib/hero-text-binding";
import HeroIntro from "./hero-intro";
import HeroPhotoImage from "./hero-photo-image";
import HeroFontGate from "./hero-font-gate";
import { backgroundPatternStyle } from "../../lib/background-patterns";
import { paperTextureImage, paperTextureOpacity, paperTextureSize } from "../../lib/paper-texture";
import FittedHeroText from "./fitted-hero-text";
import { getHeroFont } from "../../lib/hero-fonts";
import { TEMPLATE_FONT_STACKS, templateDecorationsForSlot } from "../../lib/template-config";

function rgba(hex, opacity) {
  if (!hex || typeof opacity !== "number") return null;
  const value = hex.slice(1);
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
  return `rgba(${channels.join(", ")}, ${opacity})`;
}

const fontStack = (value) => TEMPLATE_FONT_STACKS[value] || null;
const set = (target, name, value, unit = "") => {
  if (value !== null && value !== undefined) target[name] = `${value}${unit}`;
};

export function getTemplateConfigRenderProps(config, assets = {}) {
  const rootStyle = {};
  const heroStyle = {};
  const heroMediaStyle = {};
  const heroImageStyle = {};
  let heroImageZoomOut = null;
  const heroCopyStyle = {};
  const background = config?.background;
  const hero = config?.hero;
  const typography = config?.typography;
  const colors = config?.colors;
  if (config?.userCalendarAccent) rootStyle["--dd-calendar-accent"] = config.userCalendarAccent;
  const buttonStyle = config?.buttonStyle;
  const quickMenu = config?.quickMenu;
  if (config?.effects?.scrollRevealDuration != null) rootStyle["--dd-reveal-duration"] = `${config.effects.scrollRevealDuration}s`;
  const backgroundUrl = background?.assetId ? assets[background.assetId] : null;
  const heroBackgroundUrl = hero?.backgroundAssetId ? assets[hero.backgroundAssetId] : null;
  const showCoverPhoto = hero?.mode !== "illustration";

  if (background?.centerPanel?.enabled) {
    const panel = background.centerPanel;
    set(rootStyle, "--dd-center-panel-width", panel.width, "%");
    rootStyle["--dd-center-panel-color"] = rgba(panel.color, panel.opacity / 100) || "transparent";
    if (panel.paperEnabled === true) {
      rootStyle["--dd-center-panel-texture"] = paperTextureImage(panel.paperStrength);
      rootStyle["--dd-center-panel-texture-size"] = paperTextureSize(panel.paperSize);
      rootStyle["--dd-center-panel-texture-opacity"] = paperTextureOpacity(panel.paperStrength);
      rootStyle["--dd-center-panel-paper-opacity-factor"] = (panel.paperOpacity ?? 42) / 100;
      rootStyle["--dd-center-panel-paper-brightness"] = (panel.paperBrightness ?? 115) / 100;
      rootStyle["--dd-center-panel-paper-contrast"] = (panel.paperContrast ?? 85) / 100;
      rootStyle["--dd-center-panel-paper-blend"] = ["soft-light","overlay","multiply"].includes(panel.paperBlend) ? panel.paperBlend : "soft-light";
    }
  }
  if (background) {
    const custom = background.custom || {};
    const mode = background.mode || (background.assetId ? "image" : "custom");
    rootStyle.backgroundColor = background.color || "#ffffff";
    const overlay = rgba(background.overlayColor, background.overlayOpacity);
    const layers = [];
    if (overlay) layers.push(`linear-gradient(${overlay}, ${overlay})`);
    if (mode === "image" && backgroundUrl) {
      layers.push(`url("${backgroundUrl}")`);
      rootStyle.backgroundSize = "100% auto";
      rootStyle.backgroundPosition = "top center";
      rootStyle.backgroundRepeat = "repeat-y";
    } else if (mode === "custom") {
      if (custom.mode === "paper" || custom.mode === "fiber-paper") {
        const texture = Number(custom.paperStrength) > 0
          ? (custom.mode === "fiber-paper" ? 'url("/paper-texture-fiber.svg")' : 'url("/paper-texture-main.svg")')
          : "none";
        if (texture !== "none") {
          // Keep the center-panel strength curve unchanged. The main paper
          // background uses a linear 0–100% response without early saturation.
          const amount = Math.max(0, Math.min(100, Number(custom.paperStrength) || 0)) / 100;
          const base = rgba(background.color || "#ffffff", 1 - amount);
          layers.push(`linear-gradient(${base}, ${base})`, texture);
          // background-* lists map from top to bottom, including the overlay.
          // Align each entry explicitly so the texture receives the tile size
          // and multiply blend rather than inheriting 'auto' and 'normal'.
          rootStyle.backgroundBlendMode = layers.map((_, index) => index === layers.length - 1 ? "multiply" : "normal").join(", ");
          rootStyle.backgroundSize = layers.map((_, index) => index === layers.length - 1 ? paperTextureSize(custom.paperSize) : "auto").join(", ");
        }
        rootStyle.backgroundRepeat = "repeat";
      } else if (custom.mode === "gradient") {
        layers.push(`linear-gradient(${custom.angle ?? 135}deg, ${background.color || "#ffffff"}, ${custom.endColor || "#f3e8df"})`);
      } else if (custom.mode === "pattern") {
        const ink = rgba(custom.patternColor || "#bca08d", custom.patternOpacity ?? .25);
        const size = custom.patternSize || 20;
        const patternStyle = backgroundPatternStyle(custom.pattern, ink, size);
        layers.push(patternStyle.image);
        rootStyle.backgroundSize = patternStyle.backgroundSize;
        rootStyle.backgroundRepeat = "repeat";
      }
    }
    if (layers.length) rootStyle.backgroundImage = layers.join(", ");
    rootStyle["--dd-template-surface"] = background.color || "#fffaf5";
    rootStyle["--dd-template-share-bg"] = "transparent";
    rootStyle["--dd-template-quick-bg"] = background.color || "#fffaf5";
    if (rootStyle.backgroundImage) rootStyle["--dd-template-quick-image"] = rootStyle.backgroundImage;
  }
  const heroPanel = hero?.heroCenterPanel;
  // The body panel already spans the entire invitation. When sharing it with
  // the Hero, do not paint a second panel on top of the same translucent layer.
  const shareBodyPanel = heroPanel?.enabled === true
    && heroPanel.inheritBody === true
    && background?.centerPanel?.enabled === true;
  if (heroPanel?.enabled && !shareBodyPanel) {
    set(heroStyle, "--dd-hero-center-panel-width", heroPanel.width, "%");
    set(heroStyle, "--dd-hero-center-panel-height", heroPanel.height ?? 100, "%");
    set(heroStyle, "--dd-hero-center-panel-y", heroPanel.y ?? 50, "%");
    set(heroStyle, "--dd-hero-center-panel-x", heroPanel.x ?? 50, "%");
    set(heroStyle, "--dd-hero-center-panel-radius", heroPanel.radius ?? 0, "px");
    const panelColor = rgba(heroPanel.color, heroPanel.opacity / 100) || "transparent";
    const fadeMode = ["radial", "horizontal", "vertical"].includes(heroPanel.fadeMode) ? heroPanel.fadeMode : "solid";
    const fadeStrength = Math.max(0, Math.min(100, heroPanel.fadeStrength ?? 70));
    const fadeEdge = rgba(heroPanel.color, (heroPanel.opacity / 100) * (1 - fadeStrength / 100)) || "transparent";
    heroStyle["--dd-hero-center-panel-color"] = panelColor;
    heroStyle["--dd-hero-center-panel-background"] = fadeMode === "radial"
      ? `radial-gradient(ellipse at center, ${panelColor} 0%, ${panelColor} 25%, ${fadeEdge} 100%)`
      : fadeMode === "horizontal"
        ? `linear-gradient(90deg, ${fadeEdge} 0%, ${panelColor} 50%, ${fadeEdge} 100%)`
        : fadeMode === "vertical"
          ? `linear-gradient(180deg, ${fadeEdge} 0%, ${panelColor} 50%, ${fadeEdge} 100%)`
          : panelColor;
  }
  const backdrop = hero?.heroBackdrop;
  if (backdrop && backdrop.mode !== "inherit") {
    const base = backdrop.color || "#f3ebe2";
    heroStyle.backgroundColor = base;
    if (backdrop.mode === "gradient") heroStyle.backgroundImage = `linear-gradient(${backdrop.angle ?? 135}deg, ${base}, ${backdrop.endColor || "#e8d4c5"})`;
    if (backdrop.mode === "pattern") {
      const ink = rgba(backdrop.patternColor || "#bca08d", backdrop.patternOpacity ?? .25);
      const size = backdrop.patternSize || 20;
      const patternStyle = backgroundPatternStyle(backdrop.pattern, ink, size);
      heroStyle.backgroundImage = patternStyle.image;
      heroStyle.backgroundSize = patternStyle.backgroundSize;
    }
    heroMediaStyle.backgroundColor = heroStyle.backgroundColor;
    heroMediaStyle.backgroundImage = heroStyle.backgroundImage || "none";
    if (heroStyle.backgroundSize) heroMediaStyle.backgroundSize = heroStyle.backgroundSize;
  }
  if (heroBackgroundUrl) {
    heroStyle.backgroundImage = `url("${heroBackgroundUrl}")`;
    heroStyle.backgroundSize = "cover";
    heroStyle.backgroundPosition = "center";
    heroMediaStyle.backgroundColor = "transparent";
    heroMediaStyle.backgroundImage = "none";
  }
  if (shareBodyPanel && !heroBackgroundUrl) {
    // Let the page-wide body background and its single center panel show
    // through the Hero. Keep the photo/frame background on heroMediaStyle.
    heroStyle.backgroundColor = "transparent";
    heroStyle.backgroundImage = "none";
    heroStyle["--dd-hero-center-panel-width"] = "0%";
  }
  if (hero?.photoFadeUp?.enabled && !(hero?.intro?.enabled && hero.intro.text?.trim())) { heroMediaStyle.animation = `dd-hero-photo-fade-up ${hero.photoFadeUp.duration}s ease-out ${Number(hero.photoFadeUp.delay||0)}s both`; }
  const frame = hero?.photoFrame;
  // Photo mode always uses the full-width Hero photo and its own crop controls.
  // Custom frame geometry belongs exclusively to concept-frame mode.
  const customFrameActive = hero?.mode === "frame" && frame && frame.shape !== "default";
  if (customFrameActive) {
    heroStyle.aspectRatio = (hero?.aspectRatio || "4:5").replace(":", " / ");
    heroStyle.position = "relative";
    heroStyle.overflow = "hidden";
    const width = frame.width ?? 100, height = frame.height ?? 100;
    heroMediaStyle.width = `${width}%`;
    heroMediaStyle.height = `${height}%`;
    heroMediaStyle.position = "absolute";
    heroMediaStyle.left = `${frame.x ?? 50}%`;
    heroMediaStyle.top = `${frame.y ?? 50}%`;
    heroMediaStyle.transform = `translate(-50%, -50%) rotate(${frame.rotation ?? 0}deg)`;
    heroMediaStyle.margin = 0;
    heroMediaStyle.aspectRatio = "auto";
    heroMediaStyle.border = `${frame.borderWidth ?? 0}px ${frame.borderStyle || "solid"} ${frame.borderColor || "#ffffff"}`;
    heroMediaStyle.borderRadius = ({rectangle:"0",rounded:"18px",oval:"50%",circle:"50%",arch:"50% 50% 0 0 / 32% 32% 0 0"})[frame.shape] || "0";
    heroMediaStyle.overflow = "hidden";
    heroMediaStyle.boxSizing = "border-box";
    if (frame.shape === "circle") heroMediaStyle.aspectRatio = "1 / 1";
    if (frame.shadow) heroMediaStyle.filter = `drop-shadow(0 6px ${frame.shadowBlur ?? 12}px rgba(0,0,0,.35))`;
    // Keep the image inside the independently sized frame; do not let its intrinsic
    // dimensions or template figure rules stretch it or change the frame geometry.
    heroImageStyle.position = "absolute";
    heroImageStyle.inset = 0;
    heroImageStyle.display = "block";
    heroImageStyle.width = "100%";
    heroImageStyle.height = "100%";
    heroImageStyle.objectFit = "cover";
    // Keep the original cover crop intact. An explicit pixel offset in
    // object-position pans even when the image exactly fits one axis.
    // Do not switch to a translate/scale coordinate system on first edit.
    const hasPanBase = Number.isFinite(frame.panBaseX) && Number.isFinite(frame.panBaseY);
    heroImageZoomOut = {zoom:frame.imageZoom ?? 1,positionX:frame.imageX ?? 50,positionY:frame.imageY ?? 50,originX:frame.imageX ?? 50,originY:frame.imageY ?? 50};
    if (frame.autoPan === true && hasPanBase) {
      const ratio = String(hero?.aspectRatio || "4:5").split(":").map(Number);
      const heroHeight = 390 * (ratio[1] > 0 && ratio[0] > 0 ? ratio[1] / ratio[0] : 1.25);
      const panX = ((Number(frame.panBaseX) - Number(frame.imageX ?? 50)) / 100) * (390 * width / 100);
      const panY = ((Number(frame.panBaseY) - Number(frame.imageY ?? 50)) / 100) * (heroHeight * height / 100);
      heroImageStyle.objectPosition = `calc(${frame.panBaseX}% + ${panX}px) calc(${frame.panBaseY}% + ${panY}px)`;
      heroImageZoomOut = {...heroImageZoomOut,positionX:frame.panBaseX,positionY:frame.panBaseY,offsetX:panX,offsetY:panY};
    } else {
      heroImageStyle.objectPosition = `${frame.imageX ?? 50}% ${frame.imageY ?? 50}%`;
    }
    heroImageStyle.transform = `scale(${frame.imageZoom ?? 1})`;
    heroImageStyle.transformOrigin = `${frame.imageX ?? 50}% ${frame.imageY ?? 50}%`;
  }
  if (hero?.aspectRatio && !customFrameActive) heroMediaStyle.aspectRatio = hero.aspectRatio.replace(":", " / ");
  // In the legacy frame mode the photo uses the same sizing/cropping as photo mode.
  // The decorative frame image is an overlay, not the photo container.
  if (hero?.mode === "frame" && !customFrameActive) {
    heroMediaStyle.width = "100%";
    heroImageStyle.objectFit = "cover";
    heroImageStyle.width = "100%";
    heroImageStyle.height = "100%";
  }
  if (!customFrameActive && hero?.positionX !== null && hero?.positionX !== undefined) heroImageStyle.objectPosition = `${hero.positionX}% ${hero?.positionY ?? 50}%`;
  if (!customFrameActive && hero && hero.zoom !== null) { heroImageStyle.transform = `scale(${hero.zoom})`; heroImageStyle.transformOrigin = `${hero?.positionX ?? 50}% ${hero?.positionY ?? 50}%`; }
  // Opt-in only: preserve legacy cover rendering for every existing invitation.
  if (hero?.userPhotoFit === "contain" && (hero.mode === "photo" || hero.mode === "frame")) {
    heroImageStyle.objectFit = "contain";
    heroImageStyle.objectPosition = `${hero.mode === "frame" ? (frame?.imageX ?? 50) : (hero.positionX ?? 50)}% ${hero.mode === "frame" ? (frame?.imageY ?? 50) : (hero.positionY ?? 50)}%`;
    heroMediaStyle.backgroundColor = heroMediaStyle.backgroundColor || heroStyle.backgroundColor || "#f7f1ec";
  }
  const userSaturation = hero?.userSaturationOverride;
  if (userSaturation === undefined && hero?.photoGrayscale > 0) {
    const grayscaleFilter = `grayscale(${hero.photoGrayscale}%)`;
    heroImageStyle.filter = [heroImageStyle.filter, grayscaleFilter].filter(Boolean).join(" ");
  }
  // Apply photographic effects to the image only; never filter the frame, copy or backdrop.
  if (hero?.mode === "frame" && hero?.photoEffects) {
    const fx = hero.photoEffects;
    const clampFx = (v,min,max,fallback) => Number.isFinite(Number(v)) ? Math.min(max,Math.max(min,Number(v))) : fallback;
    const filters = [
      `brightness(${clampFx(fx.brightness,50,150,100)}%)`,
      `contrast(${clampFx(fx.contrast,50,150,100)}%)`,
      userSaturation === undefined && `saturate(${clampFx(fx.saturation,0,200,100)}%)`,
      `sepia(${clampFx(fx.warmth,0,100,0)/300})`
    ];
    heroImageStyle.filter = [heroImageStyle.filter,...filters].filter(Boolean).join(" ");
    const fade = clampFx(fx.fadeStrength,0,100,40)/100;
    const vignette = clampFx(fx.vignette,0,100,0)/100;
    const mode = ["radial","horizontal","vertical"].includes(fx.fadeMode) ? fx.fadeMode : "none";
    const edge = mode==="none" ? 0 : fade*.43;
    const vEdge = vignette*.5;
    if (edge>0 || vEdge>0) {
      const endAlpha = Math.max(0,1-Math.max(edge,vEdge));
      const inner = 80-Math.max(edge,vEdge)*95;
      const mask = mode==="horizontal" ? `linear-gradient(to right,rgba(0,0,0,${endAlpha}),#000 ${Math.max(5,edge*100)}%,#000 ${100-Math.max(5,edge*100)}%,rgba(0,0,0,${endAlpha}))`
        : mode==="vertical" ? `linear-gradient(to bottom,rgba(0,0,0,${endAlpha}),#000 ${Math.max(5,edge*100)}%,#000 ${100-Math.max(5,edge*100)}%,rgba(0,0,0,${endAlpha}))`
        : `radial-gradient(ellipse at center,#000 ${Math.max(28,inner)}%,rgba(0,0,0,${endAlpha}) 100%)`;
      heroImageStyle.maskImage = mask;
      heroImageStyle.WebkitMaskImage = mask;
    }
  }
  // Apply saturation after warmth so a user-selected 0% has no sepia tint.
  if (userSaturation !== undefined) heroImageStyle.filter = [heroImageStyle.filter, `saturate(${userSaturation}%)`].filter(Boolean).join(" ");
  if (hero?.nameFontFamily && hero.nameFontFamily !== "inherit") set(rootStyle, "--dd-hero-title-font", getHeroFont(hero.nameFontFamily).family);
  if (hero?.nameFontWeight != null) set(rootStyle, "--dd-hero-title-weight", hero.nameFontWeight);
  if (hero?.nameLineHeight != null) set(rootStyle, "--dd-hero-title-line-height", hero.nameLineHeight);
  if (hero?.nameLetterSpacing != null) set(rootStyle, "--dd-hero-title-letter-spacing", hero.nameLetterSpacing, "px");
  if (hero?.nameTextAlign) set(rootStyle, "--dd-hero-title-align", hero.nameTextAlign);
  if (hero?.nameFontSize != null) set(rootStyle, "--dd-hero-name-size", hero.nameFontSize, "px");
  if (hero?.nameColor) set(rootStyle, "--dd-hero-name-color", hero.nameColor);
  if (hero?.separatorFontSize != null) set(rootStyle, "--dd-hero-separator-size", hero.separatorFontSize, "px");
  if (hero?.separatorColor) set(rootStyle, "--dd-hero-separator-color", hero.separatorColor);
  if (hero?.scheduleFontSize !== null && hero?.scheduleFontSize !== undefined) set(rootStyle, "--dd-hero-schedule-size", hero.scheduleFontSize, "px");
  if (hero?.textYPercent !== null && hero?.textYPercent !== undefined) {
    heroCopyStyle.position = "absolute";
    heroCopyStyle.right = 0;
    heroCopyStyle.left = 0;
    heroCopyStyle.top = `${hero.textYPercent}%`;
    heroCopyStyle.bottom = "auto";
    heroCopyStyle.transform = "translateY(-50%)";
  }

  for (const [role, prefix] of [["heroTitle", "hero-title"], ["sectionTitle", "section-title"], ["body", "body"], ["caption", "caption"], ["storyDescription", "story-description"]]) {
    if (role === "heroTitle" && hero?.nameFontFamily && hero.nameFontFamily !== "inherit") continue;
    const item = typography?.[role];
    if (!item) continue;
    set(rootStyle, `--dd-${prefix}-font`, fontStack(item.fontFamily));
    set(rootStyle, `--dd-${prefix}-size`, item.fontSize, "px");
    set(rootStyle, `--dd-${prefix}-weight`, item.fontWeight);
    set(rootStyle, `--dd-${prefix}-line-height`, item.lineHeight);
    set(rootStyle, `--dd-${prefix}-letter-spacing`, item.letterSpacing, "px");
    set(rootStyle, `--dd-${prefix}-align`, item.textAlign);
  }
  for (const [key, variable] of [["text", "text"], ["title", "title"], ["heroTitle", "hero-title"], ["muted", "muted"], ["caption", "caption"], ["accent", "accent"], ["buttonBackground", "button-bg"], ["buttonText", "button-text"], ["divider", "divider"]]) {
    set(rootStyle, `--dd-color-${variable}`, colors?.[key]);
  }
  if (buttonStyle) {
    set(rootStyle, "--dd-button-width", buttonStyle.width, "%");
    set(rootStyle, "--dd-button-height", buttonStyle.height, "px");
    set(rootStyle, "--dd-button-font-size", buttonStyle.fontSize, "px");
    set(rootStyle, "--dd-button-font", fontStack(buttonStyle.fontFamily || "sans"));
    set(rootStyle, "--dd-button-font-weight", buttonStyle.fontWeight || 400);
    set(rootStyle, "--dd-button-radius", buttonStyle.borderRadius, "px");
    set(rootStyle, "--dd-button-border-width", buttonStyle.borderWidth, "px");
    set(rootStyle, "--dd-button-border-color", buttonStyle.borderColor);
    if (buttonStyle.shadowEnabled === true) { const hex = buttonStyle.shadowColor || "#000000"; const opacity = (buttonStyle.shadowOpacity ?? 12) / 100; rootStyle["--dd-button-shadow"] = `0 ${buttonStyle.shadowY ?? 3}px ${buttonStyle.shadowBlur ?? 8}px ${rgba(hex, opacity)}`; } else { rootStyle["--dd-button-shadow"] = "none"; }
    if (buttonStyle.background) set(rootStyle, "--dd-button-bg", buttonStyle.background);
    if (buttonStyle.text) set(rootStyle, "--dd-button-text", buttonStyle.text);
    if (buttonStyle.syncQuickMenu) {
      set(rootStyle, "--dd-quick-menu-font", fontStack(buttonStyle.fontFamily || "sans"));
      set(rootStyle, "--dd-quick-menu-font-weight", buttonStyle.fontWeight || 400);
      set(rootStyle, "--dd-quick-menu-button-height", buttonStyle.height, "px");
      if (buttonStyle.background) set(rootStyle, "--dd-quick-menu-item-bg", buttonStyle.background);
      if (buttonStyle.text) set(rootStyle, "--dd-quick-menu-item-text", buttonStyle.text);
      set(rootStyle, "--dd-quick-menu-item-radius", buttonStyle.borderRadius, "px");
      set(rootStyle, "--dd-quick-menu-item-border", buttonStyle.borderColor);
      set(rootStyle, "--dd-quick-menu-item-border-width", buttonStyle.borderWidth, "px");
    }
  }
  if (quickMenu) {
    set(rootStyle, "--dd-quick-menu-font-size", buttonStyle?.syncQuickMenu ? buttonStyle.fontSize : quickMenu.fontSize, "px");
    set(rootStyle, "--dd-quick-menu-icon-size", quickMenu.iconSize, "px");
    set(rootStyle, "--dd-quick-menu-rsvp-icon", JSON.stringify(quickMenu.rsvpIcon));
    set(rootStyle, "--dd-quick-menu-location-icon", JSON.stringify(quickMenu.locationIcon));
    set(rootStyle, "--dd-quick-menu-guestbook-icon", JSON.stringify(quickMenu.guestbookIcon));
    for (const [key, variable] of [["rsvpIconAssetId", "rsvp"], ["locationIconAssetId", "location"], ["guestbookIconAssetId", "guestbook"]]) {
      const url = quickMenu[key] ? assets[quickMenu[key]] : null;
      if (url) {
        set(rootStyle, `--dd-quick-menu-${variable}-icon-image`, `url("${url}")`);
        set(rootStyle, `--dd-quick-menu-${variable}-icon`, '""');
      }
    }
  }
  const sections = config?.sections;
  if (sections) {
    sections.forEach((section, index) => {
      rootStyle[`--dd-section-${section.key}-order`] = (index + 1) * 10;
    });
  }
  const sectionClasses = sections
    ? ` dd-template-sections-configured${sections.filter((section) => !section.enabled).map((section) => ` dd-section-hidden-${section.key}`).join("")}`
    : "";
  const decorationsConfigured = Boolean(config?.decorations?.length);
  const safeArea = config?.safeArea;
  if (safeArea?.sections) {
    for (const key of ["invitation","date","place","gallery","account","coupleIntro","loveStory","parentsIntro","growthTimeline"]) {
      const section = safeArea.sections[key];
      if (!section?.enabled) continue;
      for (const side of ["top","right","bottom","left"]) rootStyle[`--dd-section-${key}-${side}`] = `${section[side]}px`;
      if (key==="place" && section.transport?.enabled) {
        for (const side of ["top","right","bottom","left"]) rootStyle[`--dd-transport-${side}`] = `${section.transport[side]}px`;
      }
      if (key==="invitation" && section.messageWidth) rootStyle["--dd-message-max-width"] = `${section.messageWidth}px`;
    }
  } else if (safeArea?.messageWidth) rootStyle["--dd-message-max-width"] = `${safeArea.messageWidth}px`;
  if (safeArea && !safeArea.sections) {
    for (const side of ["top", "right", "bottom", "left"]) rootStyle[`--dd-safe-${side}`] = `${safeArea[side]}px`;
  }
  const safeAreaClass = safeArea?.sections ? ` dd-template-section-safe-area${["invitation","date","place","gallery","account","coupleIntro","loveStory","parentsIntro","growthTimeline"].filter(key=>safeArea.sections[key]?.enabled).map(key=>` dd-safe-enabled-${key}`).join("")}${safeArea.sections.place?.enabled && safeArea.sections.place?.transport?.enabled ? " dd-safe-transport" : ""}` : safeArea ? " dd-template-safe-area" : "";
  const configured = Boolean(background || hero || typography || colors);
  return { configured, heroConfigured: Boolean(hero), typographyConfigured: Boolean(typography), colorsConfigured: Boolean(colors), buttonStyleConfigured: Boolean(buttonStyle), backgroundConfigured: Boolean(background), centerPanelConfigured: background?.centerPanel?.enabled === true, decorationsConfigured, sectionClasses, safeAreaClass, rootStyle, heroStyle, heroMediaStyle, heroImageStyle, heroImageZoomOut, heroCopyStyle, showCoverPhoto, illustrationMode: hero?.mode === "illustration", heroBackgroundConfigured: Boolean(heroBackgroundUrl) };
}

export function TemplateConfigHeroPanelCopy({ config, presentation = {} }) {
  const panel = config?.hero?.heroCenterPanelCopy;
  if (!panel?.enabled) return null;
  let adjustedHeight = panel.height ?? 100;
  let adjustedY = panel.y ?? 50;
  if (panel.autoFitToDisplay === true) {
    const layers = config?.hero?.textLayers || [];
    const visibleLayers = (sources, fallbackKey, text) => {
      if (!String(text || "").trim()) return [];
      const matching = layers.filter(layer => sources.includes(layer.source));
      return matching.length
        ? matching.filter(layer => layer.visible !== false)
        : config?.hero?.display?.[fallbackKey] !== false ? [null] : [];
    };
    const scheduleLayers = panel.autoFitSchedule !== false ? visibleLayers(["schedule"], "schedule", presentation.heroSchedule) : [];
    const venueLayers = panel.autoFitVenue !== false ? visibleLayers(["venue", "venue_detail"], "venue", presentation.venue || presentation.addressDetail) : [];
    const active = Number(scheduleLayers.length > 0) + Number(venueLayers.length > 0);
    if (active === 0) return null;
    if (active === 1) {
      adjustedHeight = Math.max(1, adjustedHeight * 0.45);
      const selectedLayers = scheduleLayers.length ? scheduleLayers : venueLayers;
      const positions = selectedLayers.filter(Boolean).map(layer => Number(layer.y)).filter(Number.isFinite);
      if (positions.length) adjustedY = Math.max(0, Math.min(100, positions.reduce((sum, y) => sum + y, 0) / positions.length));
    }
  }
  const center = rgba(panel.color, panel.opacity / 100) || "transparent";
  const strength = Math.max(0, Math.min(100, panel.fadeStrength ?? 70));
  const edge = rgba(panel.color, (panel.opacity / 100) * (1 - strength / 100)) || "transparent";
  const background = panel.fadeMode === "radial"
    ? `radial-gradient(ellipse at center, ${center} 0%, ${center} 25%, ${edge} 100%)`
    : panel.fadeMode === "horizontal"
      ? `linear-gradient(90deg, ${edge}, ${center} 50%, ${edge})`
      : panel.fadeMode === "vertical"
        ? `linear-gradient(180deg, ${edge}, ${center} 50%, ${edge})`
        : center;
  return <div aria-hidden="true" className="dd-hero-panel-copy" style={{
    position:"absolute",pointerEvents:"none",zIndex:0,
    left:`${panel.x ?? 50}%`,top:`${adjustedY}%`,
    transform:"translate(-50%,-50%)",
    width:`${panel.width ?? 90}%`,height:`${adjustedHeight}%`,
    borderRadius:`${panel.radius ?? 0}px`,background
  }}/>;
}

export function TemplateConfigHeroIntro({ config }) {
  const intro = config?.hero?.intro;
  if (!intro?.enabled || !intro.text?.trim()) return null;
  return <HeroIntro intro={intro} />;
}

export function TemplateConfigHeroLayers({ config, assets = {}, presentation = {} }) {
  // Match the editor's 390px canvas while following the actual Hero width.
  const designLength = (value) => `calc(${value} * var(--dd-hero-design-unit, 1px))`;
  const frameUrl = config?.hero?.frameAssetId ? assets[config.hero.frameAssetId] : null;
  const overlay = rgba(config?.hero?.overlayColor, config?.hero?.overlayOpacity);
  return <>
    {overlay && <span className="dd-template-hero-overlay" style={{ background: overlay }} aria-hidden="true" />}
    {config?.hero?.mode === "frame" && (!config?.hero?.photoFrame || config.hero.photoFrame.shape === "default") && frameUrl && <img className="dd-template-hero-frame" src={frameUrl} fetchPriority="high" loading="eager" alt="" aria-hidden="true" />}
    {Array.isArray(config?.hero?.photoLayers) && config.hero.photoLayers.some(layer => assets[`photo-slot:${layer.id}`]) && <div className={`dd-template-hero-photo-layers${config?.hero?.heroCenterPanel?.enabled === true ? "" : " dd-photo-slots-no-center-panel"}`} style={{position:"absolute",inset:0,pointerEvents:"none",zIndex:3}}>
      {config.hero.photoLayers.filter(layer => assets[`photo-slot:${layer.id}`]).map(layer => <div key={layer.id} style={{position:"absolute",left:`${layer.x}%`,top:`${layer.y}%`,width:`${layer.width}%`,height:`${layer.height}%`,transform:`translate(-50%, -50%) rotate(${layer.rotation||0}deg)`,borderRadius:`${layer.radius||0}px`,border:`${layer.borderWidth||0}px solid ${layer.borderColor||"#FFFFFF"}`,boxShadow:layer.shadow?`0 5px ${layer.shadowBlur||0}px rgba(0,0,0,.3)`:"none",overflow:"hidden",boxSizing:"border-box",filter:layer.userSaturationOverride === undefined && layer.userGrayscaleOverride === undefined ? `grayscale(${Math.min(100,Math.max(0,Number(layer.grayscale)||0))}%)` : "none"}}><HeroPhotoImage src={assets[`photo-slot:${layer.id}`]} alt="" loading="eager" decoding="async" zoomOut={{zoom:layer.imageZoom??1,positionX:layer.imageX??50,positionY:layer.imageY??50,originX:100-(layer.imageX??50),originY:100-(layer.imageY??50)}} style={{width:"100%",height:"100%",objectFit:layer.imageFit==="contain"?"contain":"cover",objectPosition:`${layer.imageX??50}% ${layer.imageY??50}%`,transform:`scale(${layer.imageZoom??1})`,transformOrigin:`${100-(layer.imageX??50)}% ${100-(layer.imageY??50)}%`,filter:layer.userSaturationOverride !== undefined ? `saturate(${layer.userSaturationOverride}%)` : layer.userGrayscaleOverride === undefined ? "none" : `grayscale(${layer.userGrayscaleOverride}%)`,display:"block"}}/></div>)}
    </div>}
    {Array.isArray(config?.hero?.decorLayers) && config.hero.decorLayers.some((layer) => layer.visible !== false && heroDecorImageSource(layer, assets)) && <div className="dd-template-hero-decor-layers" aria-hidden="true" style={{position:"absolute",inset:0,pointerEvents:"none",zIndex:4}}>
      {config.hero.decorLayers.filter((layer) => layer.visible !== false && heroDecorImageSource(layer, assets)).map((layer) => <picture key={layer.id} style={{position:"absolute",left:`${Math.min(100,Math.max(0,Number(layer.x??50)))}%`,top:`${Math.min(100,Math.max(0,Number(layer.y??50)))}%`,width:`${Math.min(100,Math.max(1,Number(layer.width??25)))}%`,transform:`translate(-50%, -50%) rotate(${layer.rotation??0}deg) scale(${(layer.scaleX??100)/100}, ${(layer.scaleY??100)/100})`,opacity:layer.opacity??1,zIndex:layer.zIndex??10}}>{!layer.customUrl && assets[`${layer.assetId}:mobile`] && <source media="(max-width: 767px)" srcSet={assets[`${layer.assetId}:mobile`]}/>}<img src={heroDecorImageSource(layer, assets)} alt="" fetchPriority="high" loading="eager" decoding="async" style={{
        display:"block",width:"100%",height:"auto",
      }}/></picture>)}
    </div>}
    {Array.isArray(config?.hero?.textLayers) && config.hero.textLayers.some((layer) => layer.binding || (layer.source && layer.source !== "custom") || layer.text?.trim()) && <>
      <HeroFontGate className="dd-template-hero-text-layers" fonts={config.hero.textLayers.filter(layer => layer.visible !== false).map(layer => { const font = getHeroFont(layer.fontId); return `${font.style || "normal"} ${font.weight ?? (layer.fontWeight === 700 ? 700 : 400)} 16px ${font.family}`; })}>
        {config.hero.textLayers.filter((layer) => layer.visible !== false && (layer.binding || (layer.source && layer.source !== "custom") || layer.text?.trim())).map((layer) => {
          const boundText = resolveHeroText(layer, presentation);
          if (!boundText?.trim()) return null;
          const singleLine = layer.binding?.type === "field" && layer.binding.target === "venueWithDetail"
            && readHeroDirectText(presentation.heroTextContext?.invitation || {}, layer) === undefined;
          const birthdayTitle = presentation.eventKind === "first_birthday"
            ? boundText.match(/^(\S+)(의\s+첫\s*번째\s+생일)$/) : null;
          const renderedText = birthdayTitle
            ? <><span style={{ marginInlineEnd: designLength(4) }}>{birthdayTitle[1]}</span>{birthdayTitle[2]}</>
            : boundText;
          const x = Math.min(100, Math.max(0, Number(layer.x ?? 50)));
          const y = Math.min(100, Math.max(0, Number(layer.y ?? 50)));
          
          const stroke = layer.stroke?.enabled ? layer.stroke : null;
          const shadow = layer.shadow?.enabled ? layer.shadow : null;
          const gradient = layer.gradient?.enabled ? layer.gradient : null;
          const shadowColor = shadow ? rgba(shadow.color, shadow.opacity) : null;
          const shadowLength = layer.curvature ? value => value + "px" : designLength;
          const textShadow = shadowColor ? `${shadowLength(shadow.x)} ${shadowLength(shadow.y)} ${shadowLength(shadow.blur)} ${shadowColor}` : "none";
          const textStyle = {
            fontFamily: getHeroFont(layer.fontId).family,
            fontSize: designLength(Math.min(100, Math.max(8, Number(layer.fontSize ?? 32)))),
            fontWeight: getHeroFont(layer.fontId).weight ?? (layer.fontWeight === 700 ? 700 : 400),
            fontStyle: getHeroFont(layer.fontId).style || "normal",
            color: layer.color || "#ffffff", whiteSpace: singleLine ? "nowrap" : "pre-wrap", overflowWrap: singleLine ? "normal" : "anywhere",
            opacity: layer.opacity ?? 1, letterSpacing: designLength(layer.letterSpacing ?? 0),
            lineHeight: layer.lineHeight ?? 1.5, textShadow,
            ...(stroke ? { WebkitTextStroke: `${designLength(stroke.width)} ${stroke.color}`, paintOrder: "stroke fill" } : {}),
            ...(gradient ? { backgroundImage: `linear-gradient(${gradient.angle}deg, ${gradient.start}, ${gradient.end})`, WebkitBackgroundClip: "text", backgroundClip: "text", WebkitTextFillColor: "transparent" } : {}),
          };
          const introDelay = config?.hero?.intro?.enabled && config.hero.intro.text?.trim() ? Number(config.hero.intro.writeDuration||0) + Number(config.hero.intro.holdDuration||0) + Number(config.hero.intro.fadeDuration||0) : 0;
          const nextY = Math.min(Infinity, ...config.hero.textLayers.filter(other => other !== layer && other.visible !== false && ((other.source && other.source !== "custom") || other.text?.trim()) && Number(other.y ?? 50) > y).map(other => Number(other.y ?? 50)));
          return <FittedHeroText key={layer.id} text={boundText} layer={layer} textStyle={textStyle} nextY={nextY > y ? nextY : null} className={layer.fadeUp?.enabled ? "dd-hero-text-fade-up" : undefined} animationStyle={layer.fadeUp?.enabled ? { animationDuration: `${layer.fadeUp.duration}s`, animationDelay: `${introDelay + Number(layer.fadeUp.delay||0)}s` } : {}}>{renderedText}</FittedHeroText>;
        })}
      </HeroFontGate>
    </>}
  </>;
}

export function TemplateConfigDecorations({ config, assets = {}, slot }) {
  if (slot === "section" && config?.messageDecorationEnabled === false) return null;
  const decorations = templateDecorationsForSlot(config, assets, slot);
  if (!decorations.length) return null;
  return <div className={`dd-template-decoration-layer dd-template-decoration-layer-${slot}`} aria-hidden="true">
    {decorations.map((item) => <img
      key={item.assetId}
      className="dd-template-decoration"
      src={assets[item.assetId]}
      fetchPriority={slot === "hero" ? "high" : "low"}
      alt=""
      loading={slot === "hero" ? "eager" : "lazy"}
      decoding="async"
      style={{
        left: `${item.xPercent}%`, top: `${item.yPercent}%`, width: `${item.widthPercent}%`,
        transform: `rotate(${item.rotationDeg}deg) scale(${(item.scaleX??100)/100}, ${(item.scaleY??100)/100})`, opacity: item.opacity, zIndex: item.zIndex,
      }}
    />)}
  </div>;
}
