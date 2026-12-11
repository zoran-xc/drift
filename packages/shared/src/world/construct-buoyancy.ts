import { BLOCK_REGISTRY } from '../registries/blocks.js';
import type { ConstructData } from '../types/world.js';
import { pontoonMask } from './raft-building.js';
import { isRaftFoundation } from './raft-collision.js';

/** Tuning values, not real material specifications. */
export const RAFT_WEIGHT = {
  plankKg: 3, deckPlanks: 4, deckBuoyancyKg: 0,
  pontoonKg: 4, pontoonBuoyancyKg: 50, riderKg: 75,
} as const;
const DECK_BOTTOM = -.09;
export const PONTOON_CENTER_Y = -.29;
export const PONTOON_RADIUS = .205;
const SAFE_WATERLINE = .075;

export function getConstructBuoyancy(construct: ConstructData, riders = 0) {
  let massKg = Math.max(0, riders) * RAFT_WEIGHT.riderKg;
  let decks = 0, pontoons = 0;
  for (const [key, block] of Object.entries(construct.blocks)) {
    if (!block) continue;
    if (block.meta?.reinforced === true) massKg += 8;
    if (isRaftFoundation(block.typeId)) {
      massKg += BLOCK_REGISTRY[block.typeId]?.installedMassKg ?? RAFT_WEIGHT.plankKg * RAFT_WEIGHT.deckPlanks;
      if (construct.kind === 'ship' && Number(key.split(',')[1]) === 0) {
        decks += 1;
        const mask = pontoonMask(block);
        pontoons += (mask & 1) + ((mask >> 1) & 1);
      }
    } else massKg += BLOCK_REGISTRY[block.typeId]?.installedMassKg ?? 12;
  }
  massKg += pontoons * RAFT_WEIGHT.pontoonKg;
  const fraction = (v: number) => Math.min(1, Math.max(0, v));
  const at = (waterline: number) => {
    const t = fraction((waterline - PONTOON_CENTER_Y + PONTOON_RADIUS) / (2 * PONTOON_RADIUS));
    const round = t * t * (3 - 2 * t);
    return pontoons * RAFT_WEIGHT.pontoonBuoyancyKg * round;
  };
  // Preserve a walkable deck on overload. Actual waves remain a visual transform.
  let lo = pontoons ? PONTOON_CENTER_Y - PONTOON_RADIUS : DECK_BOTTOM;
  let hi = SAFE_WATERLINE;
  for (let i = 0; i < 18; i += 1) {
    const mid = (lo + hi) * .5;
    if (at(mid) < massKg) lo = mid;
    else hi = mid;
  }
  const waterline = (lo + hi) * .5;
  const supportKg = at(SAFE_WATERLINE);
  return { massKg, supportKg, reserveKg: supportKg - massKg,
    draftM: Math.max(0, waterline - (pontoons ? PONTOON_CENTER_Y - PONTOON_RADIUS : DECK_BOTTOM)), visualY: decks ? -waterline : 0 };
}
