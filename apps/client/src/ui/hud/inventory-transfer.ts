import { EQUIPMENT_SLOTS, type EquipmentSlot } from '@drift/shared';

export type InventoryLocation = { slot: number } | { gear: EquipmentSlot };

export function inventoryLocationKey(location: InventoryLocation): string {
  return 'slot' in location ? String(location.slot) : location.gear;
}

export function inventoryLocationAt(hit: Element | null): { location: InventoryLocation | null; safe: boolean } {
  const key = hit?.closest('[data-inv-location]')?.getAttribute('data-inv-location');
  const safe = Boolean(hit?.closest('[data-inventory-safe]'));
  const gear = EQUIPMENT_SLOTS.find(slot => slot === key);
  if (gear) return { location: { gear }, safe };
  if (key && /^\d+$/.test(key)) return { location: { slot: Number(key) }, safe };
  return { location: null, safe };
}
