import { FLOTSAM_VARIANTS, type FlotsamKind } from './flotsam.js';

export const FLOATING_SALVAGE = ['barrel', 'cargo-crate', 'leafy-trunk', 'long-crate', 'drift-sofa'] as const;
export type FloatingSalvageKind = typeof FLOATING_SALVAGE[number];
export type SalvageStack = { itemId: string; count: number; durability?: number };
export const BARREL_LOOK_COUNT = 5;

export function isFloatingSalvage(kind: FlotsamKind): kind is FloatingSalvageKind {
  return (FLOATING_SALVAGE as readonly FlotsamKind[]).includes(kind);
}

// Raft's documented barrel salvage distribution, rounded to hundredths of a percent.
// https://raft.fandom.com/wiki/Barrel
const BARREL_LOOT = [
  ['plank', 3773], ['plastic', 1415], ['palm_leaf', 1887], ['scrap', 943],
  ['rope', 708], ['stone', 614], ['raw_beet', 330], ['raw_potato', 330],
] as const;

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
  if (kind === 'leafy-trunk') return [
    { itemId: 'plank', count: 4 + random(3) }, { itemId: 'palm_leaf', count: 2 + random(2) },
  ];
  if (kind === 'drift-sofa') return [
    { itemId: 'cloth', count: 3 + random(3) }, { itemId: 'rope', count: 2 + random(2) }, { itemId: 'plank', count: 1 },
  ];
  const loot: SalvageStack[] = [];
  const add = (itemId: string, count = 1) => {
    const stack = loot.find(item => item.itemId === itemId);
    if (stack) stack.count += count;
    else loot.push({ itemId, count });
  };
  const rolls = kind === 'long-crate' ? 7 + random(3) : 4 + random(3);
  if (kind === 'cargo-crate') { add('plank', 2); add(random(2) ? 'raw_potato' : 'raw_beet'); }
  if (kind === 'long-crate') { add('plank', 3); add('scrap', 2); }
  for (let i = 0; i < rolls; i++) {
    let n = random(10_000);
    for (const [itemId, weight] of BARREL_LOOT) {
      n -= weight;
      if (n < 0) { add(itemId); break; }
    }
  }
  return loot;
}
