export type InventoryLocation = { slot: number };

export function inventoryLocationKey(location: InventoryLocation): string {
  return String(location.slot);
}

export function inventoryLocationAt(hit: Element | null): { location: InventoryLocation | null; safe: boolean } {
  const key = hit?.closest('[data-inv-location]')?.getAttribute('data-inv-location');
  const safe = Boolean(hit?.closest('[data-inventory-safe]'));
  if (key && /^\d+$/.test(key)) return { location: { slot: Number(key) }, safe };
  return { location: null, safe };
}
