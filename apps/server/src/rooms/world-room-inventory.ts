import { randomUUID } from 'node:crypto';
import type { Client } from '@colyseus/core';
import { FLOTSAM_VARIANTS, MAX_WORLD_DROPS, splitWorldDropCount, type WorldSnapshot } from '@drift/shared';
import {
  addItemToInventory,
  moveInventorySlot,
  parseDebugGiveItemPayload,
  parseInventoryDropPayload,
  parseInventoryMovePayload,
  parsePickupDropPayload,
  removeItemFromSlot,
} from '../systems/inventory-system.js';
import { moveInventoryEquipment, parseInventoryEquipmentMovePayload } from '../systems/inventory-equipment-system.js';
import { findFlotsamForPickup, retireFlotsam } from '../systems/flotsam-system.js';
import { DROP_INTERACTION_GRACE_MS, releaseWorldDrop, setWorldDropCount } from '../systems/world-drop-system.js';
import { WorldDropState, type WorldRoomState } from './world-state.js';


const PICKUP_MAX_DISTANCE = 4.8;

export interface RoomInventoryContext {
  state: WorldRoomState;
  snapshot: WorldSnapshot;
  worldTimeMs: number;
  sendInventoryToClient: (client: Client, userId: string) => void;
  sendSystemMessageToClient: (client: Client, text: string) => void;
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

export function processInventoryEquipmentMove(
  ctx: RoomInventoryContext,
  client: Client,
  userId: string,
  raw: unknown,
): void {
  const playerSave = ctx.snapshot.players[userId];
  const payload = parseInventoryEquipmentMovePayload(raw);
  if (!playerSave || !payload) return;
  const equipment = playerSave.equipment ?? {};
  if (!moveInventoryEquipment(playerSave.inventory, equipment, payload)) return;
  playerSave.equipment = equipment;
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
  const item = playerSave.inventory[payload.slot];
  if (!item) return;
  const quantities = splitWorldDropCount(item.itemId, Math.min(item.count, payload.count ?? 1));
  if (ctx.state.drops.size + quantities.length > MAX_WORLD_DROPS) {
    ctx.sendSystemMessageToClient(client, '掉落物太多，无法继续丢弃');
    return;
  }

  const removed = removeItemFromSlot(playerSave.inventory, payload.slot, payload.count);
  if (!removed) return;

  for (const [index, count] of quantities.entries()) {
    const aim = quantities.length > 1
      ? { x: playerState.x, y: playerState.y, z: playerState.z, posture: playerState.posture, pitch: playerState.pitch,
        yaw: playerState.yaw + (index - (quantities.length - 1) / 2) * .36 }
      : playerState;
    const drop = Object.assign(
      new WorldDropState(),
      releaseWorldDrop(removed.itemId, aim, ctx.snapshot.constructs[0], count, payload.chargeLevel),
      { id: randomUUID(), count, createdAt: ctx.worldTimeMs, throwerId: userId, compassTarget: removed.compassTarget },
    );
    ctx.state.drops.set(drop.id, drop);
  }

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
  if (payload.dropId.startsWith('flotsam:')) {
    const body = findFlotsamForPickup(ctx.state.flotsam, payload.dropId, playerState, PICKUP_MAX_DISTANCE);
    if (!body) return;
    const { itemId, count } = FLOTSAM_VARIANTS[body.kind];
    // Keep a collectable bundle intact if the backpack cannot hold its full yield.
    const nextInventory = playerSave.inventory.map((slot) => slot && { ...slot });
    if (addItemToInventory(nextInventory, itemId, count).remaining > 0) {
      ctx.sendSystemMessageToClient(client, '背包空间不足，无法拾取');
      return;
    }
    playerSave.inventory = nextInventory;
    retireFlotsam(body, ctx.worldTimeMs);
    ctx.snapshot.updatedAt = Date.now();
    ctx.sendInventoryToClient(client, userId);
    return;
  }

  const drop = ctx.state.drops.get(payload.dropId);
  if (!drop || drop.phase === 'air'
      || (drop.throwerId === userId && ctx.worldTimeMs - drop.createdAt < DROP_INTERACTION_GRACE_MS)) {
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
    drop.compassTarget,
  );

  if (added > 0) {
    if (remaining <= 0) {
      ctx.state.drops.delete(drop.id);
    } else {
      setWorldDropCount(drop, remaining);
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
