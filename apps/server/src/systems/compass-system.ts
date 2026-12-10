import { findAimedShipFlag, readCompassTarget, SHIP_COMPASS_ITEM,
  type CompassObserver, type ConstructData, type InventorySlot } from '@drift/shared';

export function bindEquippedCompass(
  inventory: (InventorySlot | null)[], hotbarSlot: number, rafts: readonly ConstructData[],
  observer: CompassObserver, requested: unknown,
): boolean {
  const item = inventory[hotbarSlot];
  if (item?.itemId !== SHIP_COMPASS_ITEM || item.count !== 1 || typeof requested !== 'string') return false;
  if (!readCompassTarget(item.itemId, requested) || item.compassTarget === requested) return false;
  const raft = findAimedShipFlag(rafts, observer);
  if (raft?.id !== requested) return false;
  inventory[hotbarSlot] = { ...item, compassTarget: requested };
  return true;
}
