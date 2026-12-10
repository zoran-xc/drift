import { solidWaterBody, type MaterialWaterBody } from '../registries/water-materials.js';

export interface FlotsamPosition {
  x: number;
  z: number;
}

const leafBody = (count: number): MaterialWaterBody => ({ material: 'wood', massKg: .14 * count, volumeM3: .0014 * count });

export const FLOTSAM_VARIANTS = {
  plank: { name: '漂流木板', itemId: 'plank', count: 1, radius: .39, waterBody: solidWaterBody('wood', .025) },
  'plank-pair': { name: '两块漂流木板', itemId: 'plank', count: 2, radius: .42, waterBody: solidWaterBody('wood', .05) },
  'plank-bundle': { name: '一捆漂流木板', itemId: 'plank', count: 3, radius: .47, waterBody: solidWaterBody('wood', .075) },
  log: { name: '小原木', itemId: 'plank', count: 2, radius: .48, waterBody: solidWaterBody('wood', .065) },
  'heavy-log': { name: '大原木', itemId: 'plank', count: 4, radius: .62, waterBody: solidWaterBody('wood', .15) },
  leaf: { name: '棕榈叶', itemId: 'palm_leaf', count: 1, radius: .23, waterBody: leafBody(1) },
  'leaf-pair': { name: '两片棕榈叶', itemId: 'palm_leaf', count: 2, radius: .27, waterBody: leafBody(2) },
  'leaf-bundle': { name: '一叠棕榈叶', itemId: 'palm_leaf', count: 3, radius: .30, waterBody: leafBody(3) },
  'plastic-shard': { name: '塑料碎片', itemId: 'plastic', count: 1, radius: .17, waterBody: solidWaterBody('plastic', .003) },
  'plastic-bottle': { name: '塑料瓶', itemId: 'plastic', count: 1, radius: .22, waterBody: { material: 'plastic', massKg: .17, volumeM3: .0012 } },
  'plastic-jug': { name: '洗涤剂壶', itemId: 'plastic', count: 2, radius: .28, waterBody: { material: 'plastic', massKg: .37, volumeM3: .004 } },
  'plastic-can': { name: '塑料罐', itemId: 'plastic', count: 2, radius: .22, waterBody: { material: 'plastic', massKg: .24, volumeM3: .002 } },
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

export interface FlotsamBody extends FlotsamPosition {
  kind: FlotsamKind;
  active: boolean;
  generation: number;
}

export function getFlotsamPickupId(index: number, generation: number): string {
  return `flotsam:${index}:${generation}`;
}

export interface SurfaceDriftVelocity {
  vx: number;
  vz: number;
}

export type FlotsamSaveData = FlotsamPosition & SurfaceDriftVelocity & Partial<FlotsamBody> & { respawnAt?: number };
