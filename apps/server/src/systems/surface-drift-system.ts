import type { OceanCurrent, SurfaceDriftVelocity } from '@drift/shared';

/** Approach the speed of surrounding water; heavier loads respond more slowly. */
export function followCurrent(
  body: SurfaceDriftVelocity, current: OceanCurrent, response: number, dt: number, coupling = 1,
): void {
  const drag = -Math.expm1(-response * dt);
  body.vx += (current.x * coupling - body.vx) * drag;
  body.vz += (current.z * coupling - body.vz) * drag;
}

/** Drag scales with exposed area, and inertia with mass. */
export function floatingResponse(volumeM3: number, massKg: number): number {
  return Math.max(0.24, Math.min(5, 540 * volumeM3 ** (2 / 3) / massKg));
}

/** More water contact increases drag, but with less-than-linear area as hull size grows. */
export function hullResponse(massKg: number, supportKg: number): number {
  return Math.max(0.08, Math.min(0.85, 23 * Math.sqrt(supportKg / 42) / massKg));
}
