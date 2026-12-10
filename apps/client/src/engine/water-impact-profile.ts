export type WaterImpactMaterial = 'wood' | 'metal' | 'stone' | 'plastic';

// Visual presets only: strength is still supplied by the impact. Wet tint is
// a linear diffuse multiplier; a water film changes metal's highlight more
// than its body color, while porous wood stays darker for longer.
export const WATER_IMPACT_PROFILES = {
  wood: { force: .90, width: 1.17, lift: .84, wetTint: .54, wetRoughness: .43, wetSeconds: 7, color: 0xaf7a49, roughness: .85, metalness: .02 },
  metal: { force: 1.32, width: .84, lift: 1.26, wetTint: .92, wetRoughness: .17, wetSeconds: 3.8, color: 0x909ba8, roughness: .52, metalness: .66 },
  stone: { force: 1.18, width: 1.03, lift: 1.07, wetTint: .73, wetRoughness: .37, wetSeconds: 6, color: 0x827c6d, roughness: .94, metalness: 0 },
  plastic: { force: .73, width: 1.12, lift: .69, wetTint: .96, wetRoughness: .31, wetSeconds: 3, color: 0x4a97cb, roughness: .64, metalness: 0 },
} as const satisfies Record<WaterImpactMaterial, {
  force: number; width: number; lift: number; wetTint: number; wetRoughness: number;
  wetSeconds: number; color: number; roughness: number; metalness: number;
}>;

export function getWaterImpactMaterial(itemId: string): WaterImpactMaterial {
  switch (itemId) {
    case 'plastic': return 'plastic';
    case 'metal':
    case 'scrap_metal': return 'metal';
    case 'stone': return 'stone';
    default: return 'wood';
  }
}
