import {
  EQUIPMENT_SLOTS,
  GAME_CONFIG,
  type EquipmentSlot,
  type EquipmentSlots,
  type InventoryEquipmentMovePayload,
  type InventorySlot,
} from '@drift/shared';
import { getSafeItemDef } from './inventory-system.js';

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
      !isEquipmentSlot(equipmentSlot) || (direction !== 'equip' && direction !== 'unequip')) {
    return null;
  }
  return { inventorySlot, equipmentSlot, direction };
}

function fitsEquipmentSlot(item: InventorySlot, slot: EquipmentSlot): boolean {
  const definition = getSafeItemDef(item.itemId);
  return item.count === 1 && definition?.equipmentSlot === slot && definition.maxStack === 1;
}

export function normalizeEquipment(raw: unknown): EquipmentSlots {
  const equipment: EquipmentSlots = {};
  if (!raw || typeof raw !== 'object') return equipment;
  const record = raw as Record<string, unknown>;
  for (const slot of EQUIPMENT_SLOTS) {
    if (!Object.hasOwn(record, slot)) continue;
    const item = record[slot];
    if (!item || typeof item !== 'object') continue;
    const { itemId, count, durability } = item as Record<string, unknown>;
    if (typeof itemId !== 'string' || count !== 1 || !fitsEquipmentSlot({ itemId, count }, slot)) continue;
    equipment[slot] = {
      itemId,
      count,
      ...(typeof durability === 'number' && Number.isFinite(durability) ? { durability } : {}),
    };
  }
  return equipment;
}

/** Equipment moves are whole-item and must leave both destinations valid. */
export function moveInventoryEquipment(
  inventory: (InventorySlot | null)[],
  equipment: EquipmentSlots,
  move: InventoryEquipmentMovePayload,
): boolean {
  const { inventorySlot, equipmentSlot, direction } = move;
  if (!isInventorySlotIndex(inventorySlot, inventory.length)) return false;
  const bag = inventory[inventorySlot] ?? null;
  const worn = equipment[equipmentSlot];
  if (direction === 'equip' ? !bag : !worn) return false;
  if ((bag && !fitsEquipmentSlot(bag, equipmentSlot)) || (worn && !fitsEquipmentSlot(worn, equipmentSlot))) {
    return false;
  }
  inventory[inventorySlot] = worn ?? null;
  if (bag) equipment[equipmentSlot] = bag;
  else delete equipment[equipmentSlot];
  return true;
}
