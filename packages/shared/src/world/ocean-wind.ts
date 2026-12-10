export interface OceanWindVector {
  /** Horizontal velocity in metres per second, pointing downwind. */
  x: number;
  z: number;
  speed: number;
  /** Radians from +X toward +Z. */
  heading: number;
}

export interface OceanWindField {
  surface: OceanWindVector;
  aloft: OceanWindVector;
}

const TAU = 2 * Math.PI;
const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));

function seedPhase(seed: number): number {
  let h = (seed | 0) ^ 0x4b1d152d;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) * (TAU / 0x100000000);
}

function windVector(angle: number, speed: number): OceanWindVector {
  const heading = Math.atan2(Math.sin(angle), Math.cos(angle));
  return { x: Math.cos(heading) * speed, z: Math.sin(heading) * speed, speed, heading };
}

const UPPER_FRONT_SEC = 168;
const UPPER_CROSS_SEC = 194;

function upperPhases(seed: number, x: number, z: number, timeSec: number) {
  return {
    front: x / 1490 - z / 1210 + timeSec / UPPER_FRONT_SEC + seed * .71,
    cross: x / 690 + z / 920 - timeSec / UPPER_CROSS_SEC - seed,
    axis: seed + .32,
  };
}

function rotateWind(parallel: number, lateral: number, axis: number): { x: number; z: number } {
  const cos = Math.cos(axis), sin = Math.sin(axis);
  return { x: parallel * cos - lateral * sin, z: parallel * sin + lateral * cos };
}

/** Analytic upper-wind integral at a fixed regional sample point; no epoch times moving velocity. */
export function getOceanCloudTravel(worldSeed: number, x: number, z: number, timeSec: number): { x: number; z: number } {
  const { front, cross, axis } = upperPhases(seedPhase(worldSeed), x, z, timeSec);
  const initialFront = front - timeSec / UPPER_FRONT_SEC;
  const initialCross = cross + timeSec / UPPER_CROSS_SEC;
  return rotateWind(
    4.25 * timeSec + 1.75 * UPPER_FRONT_SEC * (Math.sin(front) - Math.sin(initialFront))
      + .70 * UPPER_CROSS_SEC * (Math.cos(cross) - Math.cos(initialCross)),
    -6.7 * UPPER_FRONT_SEC * (Math.cos(front) - Math.cos(initialFront))
      - 2.4 * UPPER_CROSS_SEC * (Math.sin(cross) - Math.sin(initialCross)), axis);
}

/** Two continuous, independently advecting wind fields; no room RNG or per-frame random gusts. */
export function sampleOceanWind(worldSeed: number, x: number, z: number, timeSec: number, storm = 0): OceanWindField {
  const p = seedPhase(worldSeed);
  const s = clamp(storm, 0, 1);
  // Broad regional systems turn across hundreds of metres and several minutes.
  // Two oblique scales avoid abrupt cell boundaries and repeating compass quadrants.
  const front = x / 830 + z / 1150 - timeSec / 94 + p;
  const cross = x / 420 - z / 590 + timeSec / 137 - p * .63;
  const gust = Math.sin(x / 175 + z / 250 - timeSec / 10.7 + p * 1.4);
  const surfaceHeading = p + .82 * Math.sin(front) + .44 * Math.sin(cross) + .052 * gust;
  const surfaceSpeed = clamp(2.6 + 1.22 * Math.sin(front * .61 + 1.1)
    + .67 * Math.cos(cross - .8) + 8.1 * s + (.27 + .63 * s) * gust, .9, 14);

  // Winds above the water do not inherit the surface direction or its short gusts.
  // Their independent oscillations sometimes align and sometimes cross one another.
  const { front: upperFront, cross: upperCross, axis } = upperPhases(p, x, z, timeSec);
  const upper = rotateWind(4.25 + 1.75 * Math.cos(upperFront) + .70 * Math.sin(upperCross),
    6.7 * Math.sin(upperFront) + 2.4 * Math.cos(upperCross), axis);
  const speed = Math.hypot(upper.x, upper.z);
  return {
    surface: windVector(surfaceHeading, surfaceSpeed),
    aloft: { ...upper, speed, heading: Math.atan2(upper.z, upper.x) },
  };
}

/** Nudge the wind-wave band without turning the existing long swell or authoritative water surface. */
export function getWindWaveHeading(swellHeading: number, surfaceHeading: number, windSpeed: number): number {
  const delta = surfaceHeading - swellHeading;
  // Blend direction vectors, rather than an angle branch around the opposite heading.
  // The dominant swell vector prevents cancellation; maximum turn is .42 radians.
  const weight = Math.sin(.42) * clamp(windSpeed / 12, 0, 1);
  return swellHeading + Math.atan2(weight * Math.sin(delta), 1 + weight * Math.cos(delta));
}
