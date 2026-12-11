import {
  GAME_CONFIG,
  ITEM_REGISTRY,
  getItemDef,
  isParcelResource,
  isWearableItem,
  LEGACY_RESOURCE_STACK_LIMIT,
  type InventoryDropPayload,
  type InventoryMovePayload,
  type InventorySlot,
  type SalvageStack,
  type ItemDef,
  type PickupDropPayload,
} from '@drift/shared';

const LEGACY_SLOT_COUNT = 36;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function getSafeItemDef(itemId: string): ItemDef | undefined {
  if (!Object.hasOwn(ITEM_REGISTRY, itemId)) {
    return undefined;
  }
  return getItemDef(itemId);
}

/**
 * 规范化背包；旧版多出来的已占用格保留为只出不进。
 */
export function normalizeInventory(
  raw: (InventorySlot | null)[] | undefined,
): (InventorySlot | null)[] {
  const result: (InventorySlot | null)[] = new Array<InventorySlot | null>(
    GAME_CONFIG.INVENTORY_SIZE,
  ).fill(null);

  if (!Array.isArray(raw)) {
    return result;
  }

  const legacyExcess: { index: number; count: number }[] = [];
  for (let i = 0; i < Math.min(raw.length, LEGACY_SLOT_COUNT); i++) {
    const entry = raw[i];
    if (!isRecord(entry) || typeof entry.itemId !== 'string') {
      continue;
    }
    if (typeof entry.count !== 'number' || !Number.isFinite(entry.count)) {
      continue;
    }
    const def = getSafeItemDef(entry.itemId);
    const floored = Math.floor(entry.count);
    if (!def || floored <= 0) {
      continue;
    }

    const slot: InventorySlot = {
      itemId: def.id,
      count: Math.min(floored, def.maxStack),
    };
    if (isParcelResource(def.id) && floored > def.maxStack) {
      legacyExcess.push({ index: i < GAME_CONFIG.INVENTORY_SIZE ? i : result.length, count: Math.min(floored, LEGACY_RESOURCE_STACK_LIMIT) - def.maxStack });
    }
    if (def.maxDurability !== undefined) {
      slot.durability = typeof entry.durability === 'number' && Number.isFinite(entry.durability)
        ? Math.max(1, Math.min(def.maxDurability, Math.floor(entry.durability))) : def.maxDurability;
    } else if (typeof entry.durability === 'number' && Number.isFinite(entry.durability)) {
      slot.durability = entry.durability;
    }
    if (i < GAME_CONFIG.INVENTORY_SIZE) result[i] = slot;
    else result.push(slot);
  }

  for (const { index, count } of legacyExcess) {
    const original = result[index]!;
    // Retain any units that physically cannot fit, without raising capacity for later additions.
    original.count += addItemToInventory(result, original.itemId, count).remaining;
  }
  return result;
}

/**
 * 向背包添加指定数量物品：先合并已有未满同类格，再填充空格。
 */
export function addItemToInventory(
  slots: (InventorySlot | null)[],
  itemId: string,
  count: number,
  durability?: number,
): { added: number; remaining: number } {
  if (!Number.isInteger(count) || count <= 0) {
    return { added: 0, remaining: 0 };
  }

  const def = getSafeItemDef(itemId);
  if (!def) {
    return { added: 0, remaining: count };
  }

  let remaining = count;
  let added = 0;

  for (let i = 0; i < Math.min(slots.length, GAME_CONFIG.INVENTORY_SIZE) && remaining > 0; i++) {
    const slot = slots[i];
    if (!slot || slot.itemId !== def.id || slot.count >= def.maxStack) {
      continue;
    }
    const space = def.maxStack - slot.count;
    const transfer = Math.min(space, remaining);
    slot.count += transfer;
    remaining -= transfer;
    added += transfer;
  }

  for (let i = 0; i < Math.min(slots.length, GAME_CONFIG.INVENTORY_SIZE) && remaining > 0; i++) {
    if (slots[i] !== null && slots[i] !== undefined) {
      continue;
    }
    const transfer = Math.min(def.maxStack, remaining);
    const charge = def.maxDurability === undefined ? durability
      : typeof durability === 'number' && Number.isFinite(durability)
        ? Math.max(1, Math.min(def.maxDurability, Math.floor(durability))) : def.maxDurability;
    slots[i] = { itemId: def.id, count: transfer,
      ...(typeof charge === 'number' && Number.isFinite(charge) && (def.maxDurability !== undefined || isWearableItem(def.id)) ? { durability: charge } : {}) };

    remaining -= transfer;
    added += transfer;
  }

  return { added, remaining };
}

/**
 * 在背包内执行移动、对半拆分、堆叠合并或交换。
 */
export function moveInventorySlot(
  slots: (InventorySlot | null)[],
  fromSlot: number,
  toSlot: number,
  splitHalf?: boolean,
): boolean {
  if (
    !Number.isInteger(fromSlot) ||
    !Number.isInteger(toSlot) ||
    fromSlot < 0 ||
    toSlot < 0 ||
    toSlot >= GAME_CONFIG.INVENTORY_SIZE ||
    fromSlot >= slots.length ||
    toSlot >= slots.length ||
    fromSlot === toSlot
  ) {
    return false;
  }

  const source = slots[fromSlot];
  if (!source || source.count <= 0) {
    return false;
  }

  const def = getSafeItemDef(source.itemId);
  if (!def) {
    return false;
  }

  const target = slots[toSlot] ?? null;

  if (splitHalf === true && source.count >= 2 && target === null) {
    const moveCount = Math.min(def.maxStack, Math.floor(source.count / 2));
    const nextSlot: InventorySlot = {
      itemId: source.itemId,
      count: moveCount,
    };
    if (source.durability !== undefined) {
      nextSlot.durability = source.durability;
    }
    slots[toSlot] = nextSlot;
    source.count -= moveCount;
    return true;
  }

  if (target === null) {
    if (source.count > def.maxStack) {
      slots[toSlot] = { ...source, count: def.maxStack };
      source.count -= def.maxStack;
    } else {
      slots[toSlot] = source;
      slots[fromSlot] = null;
    }
    return true;
  }

  if (target.itemId === source.itemId) {
    const space = def.maxStack - target.count;
    if (space <= 0) {
      return false;
    }
    const transfer = Math.min(space, source.count);
    target.count += transfer;
    source.count -= transfer;
    if (source.count <= 0) {
      slots[fromSlot] = null;
    }
    return true;
  }

  slots[toSlot] = source;
  slots[fromSlot] = target;
  return true;
}

/**
 * 从指定背包格移除一定数量的物品，归零时置空。
 */
export function removeItemFromSlot(
  slots: (InventorySlot | null)[],
  slot: number,
  requestedCount?: number,
): InventorySlot | null {
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= slots.length
  ) {
    return null;
  }

  const entry = slots[slot];
  if (!entry || entry.count <= 0) {
    return null;
  }

  const targetCount = requestedCount === undefined ? 1 : requestedCount;
  if (typeof targetCount !== 'number' || !Number.isInteger(targetCount) || targetCount <= 0) {
    return null;
  }

  const removeCount = Math.min(entry.count, targetCount);
  const removed = { ...entry, count: removeCount };
  entry.count -= removeCount;
  if (entry.count <= 0) {
    slots[slot] = null;
  }
  return removed;
}

export function parseInventoryMovePayload(raw: unknown): InventoryMovePayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  const { fromSlot, toSlot, splitHalf } = raw;
  if (
    typeof fromSlot !== 'number' ||
    typeof toSlot !== 'number' ||
    !Number.isInteger(fromSlot) ||
    !Number.isInteger(toSlot) ||
    (splitHalf !== undefined && typeof splitHalf !== 'boolean')
  ) {
    return null;
  }
  return splitHalf === undefined ? { fromSlot, toSlot } : { fromSlot, toSlot, splitHalf };
}

export function parseInventoryDropPayload(raw: unknown): InventoryDropPayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  const { slot, count, chargeLevel, raw: rawThrow } = raw;
  if (typeof slot !== 'number' || !Number.isInteger(slot)) {
    return null;
  }
  if (count !== undefined && (typeof count !== 'number' || !Number.isInteger(count) || count <= 0)) {
    return null;
  }
  if (rawThrow !== undefined && typeof rawThrow !== 'boolean') return null;
  if (chargeLevel !== undefined && (typeof chargeLevel !== 'number' || !Number.isInteger(chargeLevel))) return null;
  const level = chargeLevel === undefined ? undefined
    : Math.max(1, Math.min(4, chargeLevel)) as NonNullable<InventoryDropPayload['chargeLevel']>;
  return { slot, ...(count === undefined ? {} : { count }), ...(level === undefined ? {} : { chargeLevel: level }), ...(rawThrow === undefined ? {} : { raw: rawThrow }) };
}

export function parsePickupDropPayload(raw: unknown): PickupDropPayload | null {
  if (!isRecord(raw) || typeof raw.dropId !== 'string' || raw.dropId.length === 0) {
    return null;
  }
  return { dropId: raw.dropId };
}

/** A pickup must fit entirely, including all contents of natural salvage. */
export function planPickupInventory(slots: readonly (InventorySlot | null)[], loot: readonly SalvageStack[]) {
  const next = slots.map(slot => slot && { ...slot });
  return loot.every(({ itemId, count, durability }) => !addItemToInventory(next, itemId, count, durability).remaining)
    ? next : null;
}
