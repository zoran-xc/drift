import { randomUUID } from 'node:crypto';
import type { Client } from '@colyseus/core';
import { getFlotsamLoot, MAX_WORLD_DROPS, splitWorldDropCount, type PickedUpItem, type WorldSnapshot } from '@drift/shared';
import {
  addItemToInventory,
  planPickupInventory,
  moveInventorySlot,
  parseInventoryDropPayload,
  parseInventoryMovePayload,
  parsePickupDropPayload,
  removeItemFromSlot,
} from '../systems/inventory-system.js';
import { planInventoryEquipmentMove, parseInventoryEquipmentMovePayload } from '../systems/inventory-equipment-system.js';
import { findFlotsamForPickup, retireFlotsam } from '../systems/flotsam-system.js';
import { DROP_INTERACTION_GRACE_MS, releaseWorldDrop, setWorldDropCount } from '../systems/world-drop-system.js';
import { WorldDropState, type WorldRoomState } from './world-state.js';


const PICKUP_MAX_DISTANCE = 4.8;

export interface RoomInventoryContext {
  state: WorldRoomState;
  snapshot: WorldSnapshot;
  worldTimeMs: number;
  sendInventoryToClient: (client: Client, userId: string, pickedUp?: PickedUpItem[]) => void;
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
  const plan = planInventoryEquipmentMove(playerSave.inventory, playerSave.equipment ?? {}, payload);
  if (!plan) return;
  const drops: WorldDropState[] = [];
  if (plan.overflow.length > 0) {
    const actor = ctx.state.players.get(userId);
    if (!actor || ctx.state.drops.size + plan.overflow.length > MAX_WORLD_DROPS) {
      ctx.sendSystemMessageToClient(client, '背包和附近掉落物已满，无法替换装备');
      return;
    }
    for (const [index, item] of plan.overflow.entries()) {
      const aim = {
        x: actor.x, y: actor.y, z: actor.z, posture: actor.posture, pitch: actor.pitch,
        yaw: actor.yaw + (index - (plan.overflow.length - 1) / 2) * .3,
      };
      drops.push(Object.assign(
        new WorldDropState(), releaseWorldDrop(item.itemId, aim, ctx.snapshot.constructs[0], 1, 1, true),
        { id: randomUUID(), count: 1, createdAt: ctx.worldTimeMs, throwerId: userId, durability: item.durability },
      ));
    }
  }
  playerSave.inventory = plan.inventory;
  playerSave.equipment = plan.equipment;
  for (const drop of drops) ctx.state.drops.set(drop.id, drop);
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
      releaseWorldDrop(removed.itemId, aim, ctx.snapshot.constructs[0], count, payload.chargeLevel, !payload.raw),
      { id: randomUUID(), count, createdAt: ctx.worldTimeMs, throwerId: userId, durability: removed.durability },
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
    const pickedUp = getFlotsamLoot(body.kind, ctx.state.worldSeed, payload.dropId);
    const nextInventory = planPickupInventory(playerSave.inventory, pickedUp);
    if (!nextInventory) {
      ctx.sendSystemMessageToClient(client, '背包空间不足，无法拾取');
      return;
    }
    playerSave.inventory = nextInventory;
    retireFlotsam(body, ctx.worldTimeMs);
    ctx.snapshot.updatedAt = Date.now();
    ctx.sendInventoryToClient(client, userId, pickedUp);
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
    drop.durability,
  );

  if (added > 0) {
    if (remaining <= 0) {
      ctx.state.drops.delete(drop.id);
    } else {
      setWorldDropCount(drop, remaining);
    }
    ctx.snapshot.updatedAt = Date.now();
    ctx.sendInventoryToClient(client, userId, [{ itemId: drop.itemId, count: added }]);
    return;
  }

  ctx.sendSystemMessageToClient(client, '背包已满，无法拾取');
}
