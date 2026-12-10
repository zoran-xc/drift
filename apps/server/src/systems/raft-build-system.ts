import { GAME_CONFIG, getRaftBuildPlan, getRaftBlockMaxHp, getBlockDef, type ConstructData, type InventorySlot,
  type RaftBuildTarget, type Vec3 } from '@drift/shared';

export function applyRaftBuild(
  raft: ConstructData, inventory: (InventorySlot | null)[], slot: number, player: Vec3, raw: unknown,
  occupants: readonly Vec3[] = [player],
): boolean {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(slot) || slot < 0 || slot >= GAME_CONFIG.HOTBAR_SIZE) return false;
  const input = raw as Partial<RaftBuildTarget>;
  const { kind, gx, gy, gz, rotation } = input;
  if ((kind !== 'deck' && kind !== 'repair' && kind !== 'upgrade' && kind !== 'place')
    || typeof gx !== 'number' || typeof gz !== 'number' || (gy !== undefined && !Number.isSafeInteger(gy))
    || (rotation !== 0 && rotation !== 1 && rotation !== 2 && rotation !== 3)) return false;
  const held = inventory[slot];
  if (!held || held.count < 1) return false;
  const plan = getRaftBuildPlan(raft, { kind, gx, gy, gz, rotation }, player, held.itemId, occupants);
  if (!plan) return false;
  const source = kind === 'place' ? [slot] : Array.from(inventory.keys());
  const available = source.reduce((sum, index) => {
    const stack = inventory[index];
    return sum + (stack?.itemId === plan.item ? stack.count : 0);
  }, 0);
  if (available < plan.cost) return false;

  let remaining = plan.cost;
  for (const index of source) {
    const stack = inventory[index];
    if (stack?.itemId !== plan.item) continue;
    const used = Math.min(remaining, stack.count);
    inventory[index] = stack.count === used ? null : { ...stack, count: stack.count - used };
    remaining -= used;
    if (remaining === 0) break;
  }
  const key = `${gx},${plan.gy},${gz}`;
  if (kind === 'repair') {
    const tile = raft.blocks[key]!;
    tile.hp = getRaftBlockMaxHp(tile);
  } else if (kind === 'upgrade') {
    raft.blocks[key]!.pontoons = 3;
  } else {
    raft.blocks[key] = {
      typeId: plan.blockId, rotation, hp: getBlockDef(plan.blockId)?.maxHp ?? 100,
      ...(kind === 'place' ? { meta: { deckMounted: true } } : {}),
    };
  }
  return true;
}
