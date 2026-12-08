export function boundGalleryZoom(scale, x, y, imageWidth, imageHeight, viewportWidth, viewportHeight) {
  scale = Math.max(1, Math.min(4, scale));
  const limitX = scale === 1 ? 0 : Math.max(0, (imageWidth * scale - viewportWidth) / 2);
  const limitY = scale === 1 ? 0 : Math.max(0, (imageHeight * scale - viewportHeight) / 2);
  return {
    scale,
    x: Math.max(-limitX, Math.min(limitX, x)) || 0,
    y: Math.max(-limitY, Math.min(limitY, y)) || 0,
  };
}

export function zoomGalleryAround(previous, scale, from, to = from) {
  scale = Math.max(1, Math.min(4, scale));
  const ratio = scale / previous.scale;
  return {
    scale,
    x: to.x - (from.x - previous.x) * ratio,
    y: to.y - (from.y - previous.y) * ratio,
  };
}

export function gallerySwipeDirection(start, end, zoomedOrPinched) {
  if (zoomedOrPinched) return 0;
  const x = end.x - start.x;
  const y = end.y - start.y;
  return Math.abs(x) >= 50 && Math.abs(x) > Math.abs(y) ? (x < 0 ? 1 : -1) : 0;
}
