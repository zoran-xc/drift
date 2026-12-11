import {
  GAME_CONFIG, furniturePose, getAimedRaftBuildTarget, getConstructGridSize, getRecoverableRaftItem, getStationState, isStation, getRaftBuildPlan, getRaftBlockMaxHp, parseRaftConstructionKey, setRaftConstructionBlockSafely,
  type BlockData, type ConstructData, type InventorySlot, type RaftBuildKind, type RaftBuildTarget, type SalvageStack, type SurvivalAim, type Vec3,
} from '@drift/shared';
import { planPickupInventory } from './inventory-system.js';

const kinds: readonly RaftBuildKind[] = [
  'deck', 'deck_standard', 'repair', 'upgrade', 'place', 'construct', 'refit', 'reinforce', 'toggle', 'recover',
];

export function applyRaftBuild(
  raft: ConstructData, inventory: (InventorySlot | null)[], slot: number, player: Vec3 & Partial<SurvivalAim>, raw: unknown,
  occupants: readonly Vec3[] = [player],
): boolean {
  if (!raw || typeof raw !== 'object' || !Number.isInteger(slot) || slot < 0 || slot >= GAME_CONFIG.HOTBAR_SIZE) return false;
  const { kind, gx, gy, gz, rotation, pontoonTarget, blockId, key, mirrored, placement } = raw as Partial<RaftBuildTarget>;
  if (!kind || !kinds.includes(kind) || typeof gx !== 'number' || typeof gz !== 'number'
    || !Number.isSafeInteger(gx) || !Number.isSafeInteger(gz) || (gy !== undefined && !Number.isSafeInteger(gy))
    || (pontoonTarget !== undefined && (kind !== 'upgrade' || (pontoonTarget !== 0 && pontoonTarget !== 3)))
    || (blockId !== undefined && (typeof blockId !== 'string' || kind !== 'construct' && kind !== 'refit'))
    || (placement !== undefined && (kind !== 'place' || !furniturePose(placement)))
    || (mirrored !== undefined && typeof mirrored !== 'boolean')
    || (key !== undefined && (typeof key !== 'string' || key.length > 64))
    || (rotation !== 0 && rotation !== 1 && rotation !== 2 && rotation !== 3)) return false;
  if (key !== undefined) {
    const address = parseRaftConstructionKey(key);
    if (!address || (kind !== 'construct' && (address.gx !== gx || address.gz !== gz
      || (gy !== undefined && address.gy !== gy)))) return false;
  }
  if (kind === 'recover') {
    if (!key || typeof player.yaw !== 'number' || typeof player.pitch !== 'number') return false;
    const aimed = getAimedRaftBuildTarget(raft, { ...player, yaw: player.yaw, pitch: player.pitch }, 'recover');
    const block = raft.blocks[key];
    if (aimed?.key !== key || !block) return false;
    const itemId = getRecoverableRaftItem(key, block, getConstructGridSize(raft));
    if (!itemId) return false;
    const loot: SalvageStack[] = [{ itemId, count: 1 }];
    const food = isStation(block.typeId) ? getStationState(block).food : null;
    if (food) loot.push({ itemId: food, count: 1 });
    const next = planPickupInventory(inventory, loot);
    if (!next || !setRaftConstructionBlockSafely(raft, key, null)) return false;
    for (let i = 0; i < next.length; i++) inventory[i] = next[i] ?? null;
    return true;
  }
  const held = inventory[slot];
  if ((!held || held.count < 1) && kind !== 'toggle') return false;
  const plan = getRaftBuildPlan(raft, { kind, gx, gy, gz, rotation, pontoonTarget, blockId, key, mirrored, placement },
    player, held && held.count > 0 ? held.itemId : null, occupants);
  if (!plan || (key !== undefined && key !== plan.key)) return false;

  const source = kind === 'place' ? [slot] : Array.from(inventory.keys());
  const remaining = new Map<string, number>();
  for (const { item, count } of plan.costs) remaining.set(item, (remaining.get(item) ?? 0) + count);
  const debits: [index: number, count: number][] = [];
  for (const index of source) {
    const stack = inventory[index];
    if (!stack) continue;
    const needed = remaining.get(stack.itemId) ?? 0;
    const used = Math.min(needed, stack.count);
    if (used > 0) {
      debits.push([index, used]);
      remaining.set(stack.itemId, needed - used);
    }
  }
  if ([...remaining.values()].some(count => count > 0)) return false;

  const old = raft.blocks[plan.key];
  let next: BlockData;
  if (kind === 'construct' || kind === 'deck' || kind === 'deck_standard' || kind === 'place') {
    next = { typeId: plan.blockId, rotation: plan.rotation ?? rotation, hp: 100 };
    if (kind === 'place') next.meta = { deckMounted: true, ...(plan.placement && { placement: plan.placement }), ...(plan.mirrored && { mirrored:true }) };
    else if (plan.mirrored) next.meta = { mirrored: true };
    next.hp = getRaftBlockMaxHp(next);
  } else {
    if (!old) return false;
    next = { ...old };
    const maxHp = getRaftBlockMaxHp(old);
    if (kind === 'repair') {
      next.hp = old.typeId.startsWith('build_') ? Math.min(maxHp, old.hp + maxHp / 2) : maxHp;
    } else if (kind === 'upgrade') {
      if (pontoonTarget === 0) delete next.pontoons;
      else next.pontoons = 3;
    } else if (kind === 'toggle') {
      const meta = { ...old.meta };
      if (meta.open === true) delete meta.open;
      else meta.open = true;
      if (Object.keys(meta).length) next.meta = meta;
      else delete next.meta;
    } else {
      if (kind === 'refit') next.typeId = plan.blockId;
      else next.meta = { ...old.meta, reinforced: true };
      next.hp = old.hp / maxHp * getRaftBlockMaxHp(next);
    }
  }
  if (!setRaftConstructionBlockSafely(raft, plan.key, next)) return false;
  for (const [index, count] of debits) {
    const stack = inventory[index]!;
    inventory[index] = stack.count === count ? null : { ...stack, count: stack.count - count };
  }
  return true;
}
