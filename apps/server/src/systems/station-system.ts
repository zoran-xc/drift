import { COOKED_FOOD, CUP, FUEL_SECONDS, GRILL_SECONDS, PURIFIER, PURIFY_SECONDS, getStationState, getSurvivalTarget,
  isRawFood, isStation, type BlockData, type ConstructData, type PlayerSaveData, type SurvivalAim } from '@drift/shared';
import { planPickupInventory, removeItemFromSlot } from './inventory-system.js';

// Progress is checkpointed as remaining fuel and elapsed game time, never wall-clock timers.
export function advanceStations(raft: ConstructData, seconds: number): boolean {
  let finished = false;
  for (const block of Object.values(raft.blocks)) {
    if (!isStation(block.typeId)) continue;
    const s = getStationState(block);
    if (!s.burning || seconds <= 0) continue;
    const purifier = block.typeId === PURIFIER;
    const duration = purifier ? PURIFY_SECONDS : GRILL_SECONDS;
    const used = Math.min(seconds, s.fuel, duration - s.progress);
    const ready = s.progress + used >= duration - 1e-7;
    const meta = block.meta ??= {};
    meta.progress = ready ? 0 : s.progress + used;
    meta.fuel = ready && purifier ? 0 : Math.max(0, s.fuel - used);
    if (ready && purifier) meta.water = 'fresh';
    else if (ready && isRawFood(s.food)) meta.food = COOKED_FOOD[s.food];
    finished ||= ready || used >= s.fuel - 1e-7;
  }
  return finished;
}

export function interactSurvival(raft: ConstructData, save: PlayerSaveData, player: SurvivalAim, raw: unknown): boolean {
  const slot = save.selectedHotbar;
  const held = save.inventory[slot]?.itemId;
  const fuelSlot = save.inventory.findIndex(stack => stack?.itemId === 'plank' && stack.count > 0);
  const target = getSurvivalTarget(raft, player, held, fuelSlot >= 0);
  if (!target || !raw || typeof raw !== 'object' ||
    !('action' in raw) || raw.action !== target.action || ('key' in raw ? raw.key ?? undefined : undefined) !== target.key) return false;
  const cup = (itemId: string) => { save.inventory[slot] = { itemId, count: 1 }; };
  if (target.action === 'scoop') { cup(CUP.salt); return true; }
  const block = target.key ? raft.blocks[target.key] : undefined;
  if (!block || !isStation(block.typeId)) return false;
  const s = getStationState(block);
  let patch: BlockData['meta'];
  switch (target.action) {
    case 'pour': cup(CUP.empty); patch = { water: 'salt', progress: 0 }; break;
    case 'fill': cup(CUP.fresh); patch = { water: 'empty', progress: 0 }; break;
    case 'fuel':
      if (!removeItemFromSlot(save.inventory, fuelSlot, 1)) return false;
      patch = { fuel: block.typeId === PURIFIER ? FUEL_SECONDS : s.fuel + FUEL_SECONDS }; break;
    case 'load':
      if (!isRawFood(held) || !removeItemFromSlot(save.inventory, slot, 1)) return false;
      patch = { food: held, progress: 0 }; break;
    case 'take': {
      if (!s.food) return false;
      const next = planPickupInventory(save.inventory, [{ itemId: s.food, count: 1 }]);
      if (!next) return false;
      save.inventory = next;
      patch = { food: null, progress: 0 };
      break;
    }
  }
  block.meta = { ...block.meta, ...patch };
  return true;
}
