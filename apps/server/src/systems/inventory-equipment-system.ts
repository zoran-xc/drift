import {
  EQUIPMENT_SLOTS,
  GAME_CONFIG,
  getEquipmentClaims,
  isWearableItem,
  type EquipmentSlot,
  type EquipmentSlots,
  type InventoryEquipmentMovePayload,
  type InventorySlot,
} from '@drift/shared';

const LEGACY = { head: 'slot1', body: 'slot2', back: 'slot3' } as const;

function isEquipmentSlot(value: unknown): value is EquipmentSlot {
  return EQUIPMENT_SLOTS.some((slot) => slot === value);
}

function isInventorySlotIndex(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;
}

export function parseInventoryEquipmentMovePayload(raw: unknown): InventoryEquipmentMovePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const { inventorySlot, equipmentSlot, direction } = raw as Record<string, unknown>;
  if (!isInventorySlotIndex(inventorySlot, GAME_CONFIG.INVENTORY_SIZE) ||
      !isEquipmentSlot(equipmentSlot) || (direction !== 'equip' && direction !== 'unequip')) return null;
  return { inventorySlot, equipmentSlot, direction };
}

function normalizedWearable(raw: unknown): InventorySlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const { itemId, count, durability } = raw as Record<string, unknown>;
  if (typeof itemId !== 'string' || count !== 1 || !isWearableItem(itemId)) return null;
  return { itemId, count, ...(typeof durability === 'number' && Number.isFinite(durability) ? { durability } : {}) };
}

export function normalizeEquipment(raw: unknown): EquipmentSlots {
  const equipment: EquipmentSlots = {};
  if (!raw || typeof raw !== 'object') return equipment;
  const record = raw as Record<string, unknown>;
  for (const slot of EQUIPMENT_SLOTS) {
    const item = Object.hasOwn(record, slot) ? normalizedWearable(record[slot]) : null;
    if (item) equipment[slot] = item;
  }
  for (const [legacy, preferred] of Object.entries(LEGACY)) {
    const item = Object.hasOwn(record, legacy) ? normalizedWearable(record[legacy]) : null;
    const slot = !equipment[preferred] ? preferred : EQUIPMENT_SLOTS.find(slot => !equipment[slot]);
    if (item && slot) equipment[slot] = item;
  }
  return equipment;
}

export interface EquipmentMovePlan {
  inventory: (InventorySlot | null)[];
  equipment: EquipmentSlots;
  overflow: InventorySlot[];
}

/** Build the complete swap first, so a room may reject an overflow without dropping items. */
export function planInventoryEquipmentMove(
  inventory: (InventorySlot | null)[], equipment: EquipmentSlots, move: InventoryEquipmentMovePayload,
): EquipmentMovePlan | null {
  const { inventorySlot, equipmentSlot, direction } = move;
  if (!isEquipmentSlot(equipmentSlot) || !isInventorySlotIndex(inventorySlot, Math.min(inventory.length, GAME_CONFIG.INVENTORY_SIZE))
      || (direction !== 'equip' && direction !== 'unequip')) return null;
  const incoming = inventory[inventorySlot] ?? null;
  const worn = equipment[equipmentSlot];
  if ((direction === 'unequip' && !worn) || (direction === 'equip' && !incoming)) return null;

  const plan: EquipmentMovePlan = { inventory: [...inventory], equipment: { ...equipment }, overflow: [] };
  if (!incoming) {
    plan.inventory[inventorySlot] = worn ?? null;
    delete plan.equipment[equipmentSlot];
    return plan;
  }
  const claims = getEquipmentClaims(incoming.itemId);
  if (incoming.count !== 1 || claims === null) return null;
  plan.inventory[inventorySlot] = null;
  const displaced = worn ? [worn] : [];
  for (const slot of EQUIPMENT_SLOTS) {
    if (slot === equipmentSlot) continue;
    const incumbent = equipment[slot];
    if (!incumbent || !getEquipmentClaims(incumbent.itemId)?.some(claim => claims.includes(claim))) continue;
    displaced.push(incumbent);
    delete plan.equipment[slot];
  }
  plan.equipment[equipmentSlot] = incoming;
  for (const [index, item] of displaced.entries()) {
    const destination = index === 0 ? inventorySlot : plan.inventory.findIndex((slot, index) => index < GAME_CONFIG.INVENTORY_SIZE && !slot);
    if (destination < 0) plan.overflow.push(item);
    else plan.inventory[destination] = item;
  }
  return plan;
}
