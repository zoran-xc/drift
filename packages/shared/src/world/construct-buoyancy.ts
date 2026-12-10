import { GAME_CONFIG } from '../config/game-config.js';
import { BLOCK_REGISTRY } from '../registries/blocks.js';
import { WATER_IMPACT_PROFILES } from '../registries/water-materials.js';
import type { ConstructData } from '../types/world.js';
import { SEA_WATER_DENSITY_KG_M3 } from './buoyancy.js';
import { getRaftBlockDimensions, isRaftFoundation } from './raft-collision.js';

/** A constructed ship displaces water as one body, not one floating tile at a time. */
export function getConstructBuoyancy(construct: ConstructData) {
  let massKg = 0;
  let hullMassKg = 0;
  let displacementM3 = 0;
  let waterplaneM2 = 0;
  const floating = construct.kind === 'ship';
  for (const [key, block] of Object.entries(construct.blocks)) {
    const dimensions = getRaftBlockDimensions(block.typeId);
    const volume = dimensions.width ** 2 * (dimensions.top - dimensions.bottom);
    if (isRaftFoundation(block.typeId)) {
      const foundationMass = volume * WATER_IMPACT_PROFILES.wood.densityKgM3 * 0.74;
      massKg += foundationMass;
      if (floating && Number(key.split(',')[1]) === 0) {
        hullMassKg += foundationMass;
        displacementM3 += volume;
        waterplaneM2 += GAME_CONFIG.BLOCK_SIZE ** 2;
      }
    } else {
      massKg += BLOCK_REGISTRY[block.typeId]?.installedMassKg ?? volume * 420;
    }
  }
  const supportKg = displacementM3 * SEA_WATER_DENSITY_KG_M3;
  const rawDraft = waterplaneM2 > 0 ? massKg / SEA_WATER_DENSITY_KG_M3 / waterplaneM2 : 0;
  const unloadedDraft = waterplaneM2 > 0 ? hullMassKg / SEA_WATER_DENSITY_KG_M3 / waterplaneM2 : 0;
  // V1 uses a visual draft cap; do not sink player-built platforms or change collision.
  const maxDraft = waterplaneM2 > 0 ? displacementM3 / waterplaneM2 * 0.90 : 0;
  const draftM = Math.min(rawDraft, maxDraft);
  return { massKg, displacementM3, waterplaneM2, supportKg, draftM, visualY: unloadedDraft - draftM };
}
