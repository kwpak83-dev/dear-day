// Public invitation articles are viewport-wide up to their existing 540px cap.
export function invitationPreviewWidth(viewportWidth) {
  return Math.min(viewportWidth, 540);
}

// Only pass a height limit when the surrounding layout sizes it independently.
export function heroEditorPreviewDimensions(availableWidth, heroHeight, availableHeight = Infinity) {
  if (availableWidth <= 0 || heroHeight <= 0 || availableHeight <= 0) return null;

  const scale = Math.min(245 / 390, availableWidth / 390, availableHeight / heroHeight);
  return { width: 390 * scale, height: heroHeight * scale, scale };
}
