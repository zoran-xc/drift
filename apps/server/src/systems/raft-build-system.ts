import { GAME_CONFIG, getRaftBuildPlan, getRaftBlockMaxHp, getBlockDef, setRaftBlockSafely, type ConstructData, type InventorySlot,
  type RaftBuildTarget, type Vec3 } from '@drift/shared';

export function applyRaftBuild(
  raft: ConstructData, inventory: (InventorySlot | null)[], slot: number, player: Vec3, raw: unknown,
  occupants: readonly Vec3[] = [player],
): boolean {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(slot) || slot < 0 || slot >= GAME_CONFIG.HOTBAR_SIZE) return false;
  const input = raw as Partial<RaftBuildTarget>;
  const { kind, gx, gy, gz, rotation, pontoonTarget } = input;
  if ((kind !== 'deck' && kind !== 'deck_standard' && kind !== 'repair' && kind !== 'upgrade' && kind !== 'place')
    || typeof gx !== 'number' || typeof gz !== 'number' || (gy !== undefined && !Number.isSafeInteger(gy))
    || (pontoonTarget !== undefined && (kind !== 'upgrade' || (pontoonTarget !== 0 && pontoonTarget !== 3)))
    || (rotation !== 0 && rotation !== 1 && rotation !== 2 && rotation !== 3)) return false;
  const held = inventory[slot];
  if (!held || held.count < 1) return false;
  const plan = getRaftBuildPlan(raft, { kind, gx, gy, gz, rotation, pontoonTarget }, player, held.itemId, occupants);
  if (!plan) return false;
  const source = kind === 'place' ? [slot] : Array.from(inventory.keys());
  const available = source.reduce((sum, index) => {
    const stack = inventory[index];
    return sum + (stack?.itemId === plan.item ? stack.count : 0);
  }, 0);
  if (available < plan.cost) return false;

  const key = `${gx},${plan.gy},${gz}`;
  const old = raft.blocks[key];
  let next;
  if (kind === 'repair') {
    if (!old) return false;
    next = { ...old, hp: getRaftBlockMaxHp(old) };
  } else if (kind === 'upgrade') {
    if (!old) return false;
    next = { ...old };
    if (pontoonTarget === 0) delete next.pontoons;
    else next.pontoons = 3;
  } else {
    next = {
      typeId: plan.blockId, rotation, hp: getBlockDef(plan.blockId)?.maxHp ?? 100,
      ...(kind === 'place' ? { meta: { deckMounted: true } } : {}),
    };
  }
  if (!setRaftBlockSafely(raft, gx, plan.gy, gz, next)) return false;

  let remaining = plan.cost;
  for (const index of source) {
    if (remaining === 0) break;
    const stack = inventory[index];
    if (stack?.itemId !== plan.item) continue;
    const used = Math.min(remaining, stack.count);
    inventory[index] = stack.count === used ? null : { ...stack, count: stack.count - used };
    remaining -= used;
  }
  return true;
}
