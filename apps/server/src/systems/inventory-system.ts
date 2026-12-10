import {
  GAME_CONFIG,
  ITEM_REGISTRY,
  RAFT_DECK_TOP_Y,
  getItemDef,
  isPositionOverRaft,
  type ConstructData,
  type DebugGiveItemPayload,
  type InventoryDropPayload,
  type InventoryMovePayload,
  type InventorySlot,
  type ItemDef,
  type PickupDropPayload,
} from '@drift/shared';

const MAX_DEBUG_GIVE_COUNT = 64;
const DROP_FORWARD_DISTANCE = 1.3;
const DROP_RAFT_CHECK_RADIUS = 0.25;
const DROP_RAFT_HEIGHT_OFFSET = 0.14;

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
 * 规范化玩家背包为固定长度数组，剔除无效物品与非法数量。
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

  for (let i = 0; i < GAME_CONFIG.INVENTORY_SIZE; i++) {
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
    if (typeof entry.durability === 'number' && Number.isFinite(entry.durability)) {
      slot.durability = entry.durability;
    }
    result[i] = slot;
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

  for (let i = 0; i < slots.length && remaining > 0; i++) {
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

  for (let i = 0; i < slots.length && remaining > 0; i++) {
    if (slots[i] !== null && slots[i] !== undefined) {
      continue;
    }
    const transfer = Math.min(def.maxStack, remaining);
    slots[i] = { itemId: def.id, count: transfer };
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
    fromSlot >= GAME_CONFIG.INVENTORY_SIZE ||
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
    const moveCount = Math.floor(source.count / 2);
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
    slots[toSlot] = source;
    slots[fromSlot] = null;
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
): { itemId: string; count: number } | null {
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= GAME_CONFIG.INVENTORY_SIZE ||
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
  const removed = { itemId: entry.itemId, count: removeCount };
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
  const { slot, count } = raw;
  if (typeof slot !== 'number' || !Number.isInteger(slot)) {
    return null;
  }
  if (count !== undefined && (typeof count !== 'number' || !Number.isInteger(count) || count <= 0)) {
    return null;
  }
  return count === undefined ? { slot } : { slot, count };
}

export function parsePickupDropPayload(raw: unknown): PickupDropPayload | null {
  if (!isRecord(raw) || typeof raw.dropId !== 'string' || raw.dropId.length === 0) {
    return null;
  }
  return { dropId: raw.dropId };
}

export function parseDebugGiveItemPayload(raw: unknown): DebugGiveItemPayload | null {
  if (!isRecord(raw) || typeof raw.itemId !== 'string') {
    return null;
  }
  const def = getSafeItemDef(raw.itemId);
  if (!def || typeof raw.count !== 'number' || !Number.isFinite(raw.count)) {
    return null;
  }
  const count = Math.max(1, Math.min(MAX_DEBUG_GIVE_COUNT, Math.floor(raw.count)));
  return { itemId: def.id, count };
}

/**
 * 计算玩家朝向前方 1.3m 的世界掉落落点及是否在木筏上。
 */
export function computeWorldDropTransform(
  construct: ConstructData | null | undefined,
  playerX: number,
  playerZ: number,
  playerYaw: number,
): { x: number; y: number; z: number; onRaft: boolean } {
  const x = playerX - Math.sin(playerYaw) * DROP_FORWARD_DISTANCE;
  const z = playerZ - Math.cos(playerYaw) * DROP_FORWARD_DISTANCE;
  const onRaft = isPositionOverRaft(construct, x, z, DROP_RAFT_CHECK_RADIUS);
  const y = onRaft ? RAFT_DECK_TOP_Y + DROP_RAFT_HEIGHT_OFFSET : GAME_CONFIG.SEA_LEVEL;
  return { x, y, z, onRaft };
}
