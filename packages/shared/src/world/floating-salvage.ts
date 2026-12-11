import { FLOTSAM_VARIANTS, type FlotsamKind } from './flotsam.js';

export const FLOATING_SALVAGE = ['barrel', 'cargo-crate', 'leafy-trunk', 'long-crate', 'drift-sofa'] as const;
export type FloatingSalvageKind = typeof FLOATING_SALVAGE[number];
export type SalvageStack = { itemId: string; count: number; durability?: number };
export const BARREL_LOOK_COUNT = 5;

export function isFloatingSalvage(kind: FlotsamKind): kind is FloatingSalvageKind {
  return (FLOATING_SALVAGE as readonly FlotsamKind[]).includes(kind);
}

// Phase 1: food rolls are independent of the container's bonus materials.
const BARREL_LOOT = [
  ['plank', 3300], ['plastic', 2000], ['palm_leaf', 1800],
  ['rope', 500], ['raw_beet', 1200], ['raw_potato', 1200],
] as const;
const METAL_CHANCE = { barrel: 30, 'cargo-crate': 40, 'long-crate': 100, 'drift-sofa': 35, 'leafy-trunk': 15 } as const;

export function getFlotsamLoot(kind: FlotsamKind, worldSeed: number, pickupId: string): SalvageStack[] {
  if (!isFloatingSalvage(kind)) {
    const { itemId, count } = FLOTSAM_VARIANTS[kind];
    return [{ itemId, count }];
  }
  let state = worldSeed >>> 0;
  for (const char of pickupId) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const random = (limit: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 0x100000000) * limit);
  };
  const loot: SalvageStack[] = [];
  const add = (itemId: string, count = 1) => {
    const stack = loot.find(item => item.itemId === itemId);
    if (stack) stack.count += count;
    else loot.push({ itemId, count });
  };
  if (kind === 'leafy-trunk') {
    add('plank', 4 + random(3)); add('palm_leaf', 2 + random(2));
  } else if (kind === 'drift-sofa') {
    add('cloth', 3 + random(3)); add('rope', 2 + random(2));
    add('plank', 1 + random(2)); add('plastic', 1 + random(2));
  } else {
    if (kind === 'cargo-crate') { add('plank', 2); add('plastic'); add(random(2) ? 'raw_potato' : 'raw_beet'); }
    if (kind === 'long-crate') add('plank', 3);
    const rolls = kind === 'barrel' ? 4 : kind === 'long-crate' ? 6 : 4;
    for (let i = 0; i < rolls; i++) {
      let n = random(10_000);
      for (const [itemId, weight] of BARREL_LOOT) {
        n -= weight;
        if (n < 0) { add(itemId); break; }
      }
    }
  }
  if (random(100) < METAL_CHANCE[kind]) add('scrap', kind === 'long-crate' ? 2 : 1);
  if ((kind === 'barrel' || kind === 'cargo-crate' || kind === 'long-crate') && random(100) < 15) add('stone');
  return loot;
}
