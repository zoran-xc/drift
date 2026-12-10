import { canBuildRaftPart, pontoonMask, RAFT_BUILD_RECIPES, type ConstructData, type InventorySlot,
  type RaftBuildTarget, type Vec3 } from '@drift/shared';

export function applyRaftBuild(
  raft: ConstructData, inventory: (InventorySlot | null)[], slot: number, player: Vec3, raw: unknown,
): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const input = raw as Partial<RaftBuildTarget>;
  if ((input.kind !== 'deck' && input.kind !== 'pontoon') || (input.side !== 0 && input.side !== 1)
    || typeof input.gx !== 'number' || typeof input.gz !== 'number') return false;
  const target: RaftBuildTarget = { kind: input.kind, gx: input.gx, gz: input.gz, side: input.side };
  if (!canBuildRaftPart(raft, target, player)) return false;
  const recipe = RAFT_BUILD_RECIPES[target.kind];
  if (inventory[slot]?.itemId !== recipe.item) return false;
  const available = inventory.reduce((sum, item) => sum + (item?.itemId === recipe.item ? item.count : 0), 0);
  if (available < recipe.cost) return false;
  let remaining: number = recipe.cost;
  for (const index of [slot, ...inventory.keys()].filter((value, i) => i === 0 || value !== slot)) {
    const item = inventory[index];
    if (item?.itemId !== recipe.item) continue;
    const used = Math.min(remaining, item.count);
    inventory[index] = item.count === used ? null : { ...item, count: item.count - used };
    remaining -= used;
    if (!remaining) break;
  }
  const key = `${target.gx},0,${target.gz}`;
  if (target.kind === 'deck') raft.blocks[key] = { typeId: 'foundation', rotation: 0, hp: 100 };
  else {
    const tile = raft.blocks[key]!;
    tile.pontoons = (pontoonMask(tile) | (1 << target.side)) as 1 | 2 | 3;
  }
  return true;
}
