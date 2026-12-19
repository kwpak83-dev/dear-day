// Keep the cover-fit scale continuous at 1x, but size the full source image
// before clipping it to the independently sized frame.
export function heroZoomOutImageStyle({ zoom, positionX = 50, positionY = 50, originX = positionX, originY = positionY, offsetX = 0, offsetY = 0 }, ratio) {
  if (!(zoom > 0 && zoom < 1) || !(ratio > 0 && Number.isFinite(ratio))) return null;
  const percent = zoom * 100;
  const anchor = (position, origin, offset) => `calc(${zoom * position + (1 - zoom) * origin}% + ${zoom * offset}px)`;
  return {
    position: "absolute", inset: "auto", margin: 0,
    width: `max(${percent}cqw, ${percent * ratio}cqh)`,
    height: `max(${percent}cqh, ${percent / ratio}cqw)`,
    minWidth: 0, minHeight: 0, maxWidth: "none", maxHeight: "none",
    left: anchor(positionX, originX, offsetX),
    top: anchor(positionY, originY, offsetY),
    objectFit: "contain", objectPosition: "center",
    transform: `translate(${-positionX}%, ${-positionY}%)`,
    transformOrigin: "center",
  };
}
