export const INVITATION_PREVIEW_WIDTHS = [360, 390, 430, 540];

export function parseInvitationComparisonWidth(value) {
  if (typeof value !== "string" || !/^\d{3}$/.test(value)) return undefined;
  const width = Number(value);
  return width >= 320 && width <= 540 ? width : undefined;
}

// Public invitation articles are viewport-wide up to their existing 540px cap.
export function invitationPreviewWidth(viewportWidth, desktopFixedWidth = false) {
  return desktopFixedWidth && viewportWidth >= 801 ? 390 : Math.min(viewportWidth, 540);
}

// Only pass a height limit when the surrounding layout sizes it independently.
export function heroEditorPreviewDimensions(availableWidth, heroHeight, availableHeight = Infinity, maxPreviewWidth = 245) {
  if (availableWidth <= 0 || heroHeight <= 0 || availableHeight <= 0) return null;

  const scale = Math.min(maxPreviewWidth / 390, availableWidth / 390, availableHeight / heroHeight);
  return { width: 390 * scale, height: heroHeight * scale, scale };
}

export function livePreviewPhoneScale(phoneWidth, phoneHeight, availableWidth, availableHeight) {
  if (Math.min(phoneWidth, phoneHeight, availableWidth, availableHeight) <= 0) return null;
  return Math.min(1, availableWidth / phoneWidth, availableHeight / phoneHeight);
}
