import { solidWaterBody, type MaterialWaterBody } from '../registries/water-materials.js';

export interface FlotsamPosition {
  x: number;
  z: number;
}

const leafBody = (count: number): MaterialWaterBody => ({ material: 'wood', massKg: .14 * count, volumeM3: .0014 * count });

export const FLOTSAM_VARIANTS = {
  plank: { name: '漂流木板', itemId: 'plank', count: 1, radius: .53, waterBody: solidWaterBody('wood', .025) },
  'plank-pair': { name: '两块漂流木板', itemId: 'plank', count: 2, radius: .55, waterBody: solidWaterBody('wood', .05) },
  'plank-bundle': { name: '三块漂流木板', itemId: 'plank', count: 3, radius: .59, waterBody: solidWaterBody('wood', .075) },
  log: { name: '小原木', itemId: 'plank', count: 2, radius: .48, waterBody: solidWaterBody('wood', .065) },
  'heavy-log': { name: '大原木', itemId: 'plank', count: 4, radius: .62, waterBody: solidWaterBody('wood', .15) },
  leaf: { name: '植物纤维', itemId: 'palm_leaf', count: 1, radius: .44, waterBody: leafBody(1) },
  'leaf-pair': { name: '两份植物纤维', itemId: 'palm_leaf', count: 2, radius: .48, waterBody: leafBody(2) },
  'leaf-bundle': { name: '三份植物纤维', itemId: 'palm_leaf', count: 3, radius: .50, waterBody: leafBody(3) },
  'plastic-shard': { name: '蓝色塑料块', itemId: 'plastic', count: 1, radius: .17, waterBody: solidWaterBody('plastic', .003) },
  'plastic-bottle': { name: '塑料瓶', itemId: 'plastic', count: 1, radius: .34, waterBody: { material: 'plastic', massKg: .17, volumeM3: .0012 } },
  'plastic-jug': { name: '洗涤剂壶', itemId: 'plastic', count: 2, radius: .28, waterBody: { material: 'plastic', massKg: .37, volumeM3: .004 } },
  barrel: { name: '漂流木桶', itemId: 'plank', count: 1, radius: .46, waterBody: { material: 'wood', massKg: 95, volumeM3: .56 } },
  'cargo-crate': { name: '漂流木箱', itemId: 'plank', count: 1, radius: .70, waterBody: { material: 'wood', massKg: 130, volumeM3: .49 } },
  'long-crate': { name: '漂流长货箱', itemId: 'plank', count: 1, radius: 1.12, waterBody: { material: 'wood', massKg: 215, volumeM3: .96 } },
  'drift-sofa': { name: '漂流沙发', itemId: 'plank', count: 1, radius: .89, waterBody: { material: 'wood', massKg: 100, volumeM3: .35 } },
  'leafy-trunk': { name: '带叶浮木', itemId: 'plank', count: 1, radius: .83, waterBody: solidWaterBody('wood', .15) },
  'plastic-can': { name: '塑料罐', itemId: 'plastic', count: 2, radius: .13, waterBody: { material: 'plastic', massKg: .24, volumeM3: .002 } },
} as const satisfies Record<string, { name: string; itemId: string; count: number; radius: number; waterBody: MaterialWaterBody }>;

export type FlotsamKind = keyof typeof FLOTSAM_VARIANTS;
export const FLOTSAM_DRIFT_BOUND = 22;

export const FLOTSAM_SEEDS: readonly (FlotsamPosition & { kind: FlotsamKind; yaw: number })[] = [
  { x: -6.2, z: 3.4, kind: 'plank', yaw: 0.5 },
  { x: -9.8, z: -2.8, kind: 'plastic-jug', yaw: 1.1 },
  { x: -4.4, z: -6.2, kind: 'plank-pair', yaw: -0.7 },
  { x: 6.4, z: -7.5, kind: 'leaf', yaw: 0.25 },
  { x: -13.5, z: 6.8, kind: 'heavy-log', yaw: 0.8 },
  { x: 4.5, z: 8.6, kind: 'plastic-bottle', yaw: -1.2 },
  { x: 7.1, z: -1.0, kind: 'leaf', yaw: .31 },
  { x: 7.4, z: -.7, kind: 'leaf', yaw: -.38 },
  { x: -12.0, z: .5, kind: 'plank-bundle', yaw: 1.35 },
  { x: 8.0, z: -1.2, kind: 'leaf', yaw: 2.0 },
  { x: -10.9, z: 4.9, kind: 'log', yaw: -2.5 },
  { x: 9.3, z: -4.0, kind: 'plastic-shard', yaw: 1.65 },
  { x: 5.7, z: .7, kind: 'plastic-can', yaw: -.15 },
  { x: 4.8, z: -4.1, kind: 'leaf-bundle', yaw: .9 },
  { x: -12.7, z: -8.5, kind: 'plank', yaw: -1.95 },
  { x: 11.0, z: 5.0, kind: 'plastic-bottle', yaw: .20 },
];

export function isFlotsamKind(raw: unknown): raw is FlotsamKind {
  return typeof raw === 'string' && Object.hasOwn(FLOTSAM_VARIANTS, raw);
}

/** Deterministic by slot and generation, identical in every client and on the host. */
export function getFlotsamVisualIndex(index: number, generation = 0): number {
  return (index * 3 + generation) % 8;
}

export function getFlotsamPhysicalShape(kind: FlotsamKind, look: number): {
  radius: number; waterBody: MaterialWaterBody;
} {
  const { radius, waterBody } = FLOTSAM_VARIANTS[kind];
  const crushed = kind === 'plastic-bottle' && look % 8 >= 4;
  const fuelCan = kind === 'plastic-jug' && look % 3 === 2;
  if (!crushed && !fuelCan) return { radius, waterBody };
  return {
    radius: radius * (crushed ? .88 : 1.08),
    waterBody: {
      material: waterBody.material,
      massKg: waterBody.massKg * (crushed ? 1 : 1.28),
      volumeM3: waterBody.volumeM3 * (crushed ? .52 : 1.15),
    },
  };
}

export interface FlotsamBody extends FlotsamPosition {
  kind: FlotsamKind;
  active: boolean;
  generation: number;
  /** While rising, vertical center offset relative to the local simulated water surface. */
  surfaceOffset?: number;
  emerging?: boolean;
}

export function getFlotsamPickupId(index: number, generation: number): string {
  return `flotsam:${index}:${generation}`;
}

export interface SurfaceDriftVelocity {
  vx: number;
  vz: number;
}

export type FlotsamSaveData = FlotsamPosition & SurfaceDriftVelocity & Partial<FlotsamBody> & { respawnAt?: number; passingShipId?: string };

export const STARTER_FLOTSAM_PENDING = 'starterFlotsamPending';
