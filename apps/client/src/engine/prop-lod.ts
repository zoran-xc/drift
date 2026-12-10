export type PropLod = 'near' | 'mid' | 'far';

/** Projected diameter in CSS pixels, independent of render resolution and device density. */
export function projectedPixels(diameter: number, distance: number, verticalFov: number,
  viewportHeight: number): number {
  return diameter * viewportHeight / (2 * Math.max(.1, distance) * Math.tan(verticalFov * Math.PI / 360));
}

export function getPropLod(pixels: number, previous: PropLod): PropLod {
  if (pixels >= (previous === 'near' ? 26 : 32)) return 'near';
  if (pixels >= (previous === 'far' ? 12 : 9)) return 'mid';
  return 'far';
}
