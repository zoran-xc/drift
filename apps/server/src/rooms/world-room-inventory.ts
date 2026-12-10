import { randomUUID } from 'node:crypto';
import type { Client } from '@colyseus/core';
import type { WorldSnapshot } from '@drift/shared';
import {
  addItemToInventory,
  computeWorldDropTransform,
  moveInventorySlot,
  parseDebugGiveItemPayload,
  parseInventoryDropPayload,
  parseInventoryMovePayload,
  parsePickupDropPayload,
  removeItemFromSlot,
} from '../systems/inventory-system.js';
import { WorldDropState, type WorldRoomState } from './world-state.js';

const MAX_WORLD_DROPS = 80;
const PICKUP_MAX_DISTANCE = 4.8;

export interface RoomInventoryContext {
  state: WorldRoomState;
  snapshot: WorldSnapshot;
  worldTimeMs: number;
  sendInventoryToClient: (client: Client, userId: string) => void;
  sendSystemMessageToClient: (client: Client, text: string) => void;
}

function evictOldestDropIfNeeded(state: WorldRoomState): void {
  while (state.drops.size >= MAX_WORLD_DROPS) {
    let oldestKey: string | null = null;
    let oldestCreatedAt = Infinity;
    state.drops.forEach((drop, key) => {
      if (drop.createdAt < oldestCreatedAt) {
        oldestCreatedAt = drop.createdAt;
        oldestKey = key;
      }
    });
    if (!oldestKey) {
      break;
    }
    state.drops.delete(oldestKey);
  }
}

export function processInventoryMove(
  ctx: RoomInventoryContext,
  client: Client,
  userId: string,
  raw: unknown,
): void {
  const playerSave = ctx.snapshot.players[userId];
  if (!playerSave) {
    return;
  }
  const payload = parseInventoryMovePayload(raw);
  if (!payload) {
    return;
  }
  const moved = moveInventorySlot(
    playerSave.inventory,
    payload.fromSlot,
    payload.toSlot,
    payload.splitHalf,
  );
  if (!moved) {
    return;
  }
  ctx.snapshot.updatedAt = Date.now();
  ctx.sendInventoryToClient(client, userId);
}

export function processInventoryDrop(
  ctx: RoomInventoryContext,
  client: Client,
  userId: string,
  raw: unknown,
): void {
  const playerState = ctx.state.players.get(userId);
  const playerSave = ctx.snapshot.players[userId];
  if (!playerState || !playerSave) {
    return;
  }
  const payload = parseInventoryDropPayload(raw);
  if (!payload) {
    return;
  }
  const removed = removeItemFromSlot(playerSave.inventory, payload.slot, payload.count);
  if (!removed) {
    return;
  }

  const pos = computeWorldDropTransform(
    ctx.snapshot.constructs[0],
    playerState.x,
    playerState.z,
    playerState.yaw,
  );

  evictOldestDropIfNeeded(ctx.state);

  const drop = new WorldDropState();
  drop.id = randomUUID();
  drop.itemId = removed.itemId;
  drop.count = removed.count;
  drop.x = pos.x;
  drop.y = pos.y;
  drop.z = pos.z;
  drop.onRaft = pos.onRaft;
  drop.createdAt = ctx.worldTimeMs;
  ctx.state.drops.set(drop.id, drop);

  ctx.snapshot.updatedAt = Date.now();
  ctx.sendInventoryToClient(client, userId);
}

export function processPickupDrop(
  ctx: RoomInventoryContext,
  client: Client,
  userId: string,
  raw: unknown,
): void {
  const playerState = ctx.state.players.get(userId);
  const playerSave = ctx.snapshot.players[userId];
  if (!playerState || !playerSave) {
    return;
  }
  const payload = parsePickupDropPayload(raw);
  if (!payload) {
    return;
  }
  const drop = ctx.state.drops.get(payload.dropId);
  if (!drop) {
    return;
  }

  const distance = Math.hypot(
    playerState.x - drop.x,
    playerState.y - drop.y,
    playerState.z - drop.z,
  );
  if (distance > PICKUP_MAX_DISTANCE) {
    return;
  }

  const { added, remaining } = addItemToInventory(
    playerSave.inventory,
    drop.itemId,
    drop.count,
  );

  if (added > 0) {
    if (remaining <= 0) {
      ctx.state.drops.delete(drop.id);
    } else {
      drop.count = remaining;
    }
    ctx.snapshot.updatedAt = Date.now();
    ctx.sendInventoryToClient(client, userId);
    return;
  }

  ctx.sendSystemMessageToClient(client, '背包已满，无法拾取');
}

export function processDebugGiveItem(
  ctx: RoomInventoryContext,
  client: Client,
  userId: string,
  raw: unknown,
): void {
  const playerSave = ctx.snapshot.players[userId];
  if (!playerSave) {
    return;
  }
  const payload = parseDebugGiveItemPayload(raw);
  if (!payload) {
    return;
  }

  const { added } = addItemToInventory(playerSave.inventory, payload.itemId, payload.count);
  if (added > 0) {
    ctx.snapshot.updatedAt = Date.now();
  }
  ctx.sendInventoryToClient(client, userId);
}
