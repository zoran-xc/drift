import type { EquipmentSlot } from '@drift/shared';

export type InventoryLocation = { slot: number } | { gear: EquipmentSlot };

export function inventoryLocationKey(location: InventoryLocation): string {
  return 'slot' in location ? String(location.slot) : location.gear;
}

export function inventoryLocationAt(hit: Element | null): { location: InventoryLocation | null; safe: boolean } {
  const key = hit?.closest('[data-inv-location]')?.getAttribute('data-inv-location');
  const safe = Boolean(hit?.closest('[data-inventory-safe]'));
  if (key === 'head' || key === 'body' || key === 'back') return { location: { gear: key }, safe };
  if (key && /^\d+$/.test(key)) return { location: { slot: Number(key) }, safe };
  return { location: null, safe };
}
