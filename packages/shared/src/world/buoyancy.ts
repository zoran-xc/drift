/** Shared meters, cubic meters, kilograms and seconds. No render-wave inputs. */
export const SEA_WATER_DENSITY_KG_M3 = 1025;

export interface WaterBodyMass {
  readonly massKg: number;
  readonly volumeM3: number;
}

export function getBodyDensity(body: WaterBodyMass): number {
  return body.massKg / Math.max(0.000001, body.volumeM3);
}

/** Displaced-water weight divided by the object's weight. */
export function getBuoyancyRatio(densityKgM3: number, submergedFraction: number): number {
  return SEA_WATER_DENSITY_KG_M3 * Math.min(1, Math.max(0, submergedFraction)) / Math.max(1, densityKgM3);
}

export function floatsInSeawater(body: WaterBodyMass): boolean {
  return getBodyDensity(body) <= SEA_WATER_DENSITY_KG_M3;
}

export function getFloatingCenterOffset(body: WaterBodyMass, halfHeight: number): number {
  const displaced = Math.min(1, getBodyDensity(body) / SEA_WATER_DENSITY_KG_M3);
  return halfHeight * (1 - 2 * displaced);
}

export const SINKING_BODY_DRAG = 2.4;

export function getSinkingTerminalSpeed(body: WaterBodyMass): number {
  return Math.min(4.8, Math.max(0.25, 2.1 * Math.sqrt(
    Math.max(0, getBodyDensity(body) / SEA_WATER_DENSITY_KG_M3 - 1),
  )));
}

/** Analytic damped descent: monotone from entry to the bottom, no surface anchor. */
export function getSinkingBodyY(body: WaterBodyMass, entryY: number, bottomY: number, elapsedSec: number,
  entrySpeed = 0): number {
  const t = Math.max(0, elapsedSec);
  const terminal = getSinkingTerminalSpeed(body);
  const initial = Math.min(8, Math.max(0, entrySpeed));
  const drag = SINKING_BODY_DRAG;
  const traveled = terminal * t + (initial - terminal) * (-Math.expm1(-drag * t)) / drag;
  return Math.max(Math.min(entryY, bottomY), entryY - traveled);
}
