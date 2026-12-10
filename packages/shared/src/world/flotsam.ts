import { solidWaterBody, type MaterialWaterBody } from '../registries/water-materials.js';

export interface FlotsamPosition {
  x: number;
  z: number;
}

export const FLOTSAM_SEEDS = [
  { x: -6.2, z: 3.4, kind: 'plank', yaw: 0.5 },
  { x: -9.8, z: -2.8, kind: 'barrel', yaw: 1.1 },
  { x: -4.4, z: -6.2, kind: 'plank', yaw: -0.7 },
  { x: 6.4, z: -7.5, kind: 'plank', yaw: 0.25 },
  { x: -13.5, z: 6.8, kind: 'barrel', yaw: 0.8 },
  { x: 4.5, z: 8.6, kind: 'plank', yaw: -1.2 },
] as const;

export type FlotsamKind = (typeof FLOTSAM_SEEDS)[number]['kind'];
export const FLOTSAM_DRIFT_BOUND = 22;

// A partly empty barrel displaces its outer volume, not just the wood in its shell.
export const FLOTSAM_WATER_BODIES = {
  plank: solidWaterBody('wood', .025),
  barrel: { material: 'wood', massKg: 52, volumeM3: .115 },
} as const satisfies Record<FlotsamKind, MaterialWaterBody>;

export interface SurfaceDriftVelocity {
  vx: number;
  vz: number;
}

export type FlotsamSaveData = FlotsamPosition & SurfaceDriftVelocity;
