import { MathUtils } from 'three';

export type SampleSurfaceHeight = (x: number, z: number) => number;

/** Damp motion without letting the waterline drift away from a floating body's draft. */
export function dampFloatingY(previous: number, target: number, slack: number, dt: number): number {
  return MathUtils.clamp(MathUtils.damp(previous, target, 16, dt), target - slack, target + slack);
}
