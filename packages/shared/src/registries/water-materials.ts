import type { WaterBodyMass } from '../world/buoyancy.js';

export type WaterImpactMaterial = 'wood' | 'metal' | 'stone' | 'plastic';

/** Density is for solid material; a particular object can define its own mass and outer volume. */
export const WATER_IMPACT_PROFILES = {
  wood: { densityKgM3: 590, force: .90, width: 1.17, lift: .84, wetTint: .54, wetRoughness: .43, wetSeconds: 7, color: 0xaf7a49, roughness: .85, metalness: .02 },
  metal: { densityKgM3: 7800, force: 1.32, width: .84, lift: 1.26, wetTint: .92, wetRoughness: .17, wetSeconds: 3.8, color: 0x909ba8, roughness: .52, metalness: .66 },
  stone: { densityKgM3: 2650, force: 1.18, width: 1.03, lift: 1.07, wetTint: .73, wetRoughness: .37, wetSeconds: 6, color: 0x827c6d, roughness: .94, metalness: 0 },
  plastic: { densityKgM3: 920, force: .73, width: 1.12, lift: .69, wetTint: .96, wetRoughness: .31, wetSeconds: 3, color: 0x4a97cb, roughness: .64, metalness: 0 },
} as const;

export interface MaterialWaterBody extends WaterBodyMass {
  readonly material: WaterImpactMaterial;
}

export function solidWaterBody(material: WaterImpactMaterial, volumeM3: number): MaterialWaterBody {
  return { material, volumeM3, massKg: WATER_IMPACT_PROFILES[material].densityKgM3 * volumeM3 };
}
