export function isHeroCurvature(value) {
  return Number.isInteger(value) && value >= -100 && value <= 100;
}

// Measure on the text centerline. Equal tangent extensions keep the midpoint
// fixed and leave room for overhangs and browser differences in glyph advances.
export function heroArc(length, size, curvature) {
  const direction = Math.sign(curvature);
  const angle = Math.min(5 * Math.PI / 6, length / (1.3 * size)) * Math.abs(curvature) / 100;
  if (!angle || length <= 0) return { height: 0, path: `M ${-length/2-size} 0 H ${length/2+size}` };
  const radius = length / angle;
  const sin = Math.sin(angle / 2);
  const cos = Math.cos(angle / 2);
  const x = radius * sin;
  const height = radius * (1 - cos);
  const y = direction * height / 2;
  const dx = size * cos;
  const dy = direction * size * sin;
  return {
    height,
    path: `M ${-x-dx} ${y+dy} L ${-x} ${y} A ${radius} ${radius} 0 0 ${direction > 0 ? 1 : 0} ${x} ${y} l ${dx} ${dy}`,
  };
}
