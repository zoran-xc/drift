import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, GAME_CONFIG, getWorldDropBody, isResourceParcel, migrateWorldSnapshot, MAX_WORLD_DROPS, RESOURCE_STACK_LIMIT,
} from '@drift/shared';
import { addItemToInventory, moveInventorySlot, normalizeInventory } from '../dist/systems/inventory-system.js';
import { mergeTouchingParcels, releaseWorldDrop } from '../dist/systems/world-drop-system.js';
import { processInventoryDrop, processPickupDrop } from '../dist/rooms/world-room-inventory.js';
import { WorldRoomState } from '../dist/rooms/world-state.js';

const drop = (id, itemId, count, x = 0, phase = 'floating') => ({
  id, itemId, count, x, y: GAME_CONFIG.SEA_LEVEL, z: 0, vx: 0, vy: 0, vz: 0,
  phase, onRaft: phase === 'raft', createdAt: 10, waterImpactAt: 0, waterImpactSpeed: 0,
});

test('normalizes old stacks without losing quantities even when no free slot remains', () => {
  const legacy = { itemId: 'plank', count: 64 };
  const plankCounts = (slots) => slots.filter(x => x?.itemId === 'plank').map(x => x.count);
  const bag = normalizeInventory([legacy, { itemId: 'plank', count: 19 }]);
  assert.deepEqual(plankCounts(bag), [20, 20, 20, 20, 3]);
  assert.deepEqual(addItemToInventory(bag, 'palm_leaf', 23), { added: 23, remaining: 0 });
  assert.deepEqual(bag.filter(x => x?.itemId === 'palm_leaf').map(x => x.count), [20, 3]);
  const full = normalizeInventory([legacy, ...new Array(GAME_CONFIG.INVENTORY_SIZE - 1).fill({ itemId: 'plastic', count: 20 })]);
  assert.deepEqual(plankCounts(full), [64]);
  assert.equal(addItemToInventory(full, 'plank', 1).remaining, 1);
  full[1] = null;
  assert.equal(moveInventorySlot(full, 0, 1), true);
  assert.deepEqual(plankCounts(full), [44, 20]);
});

test('upper limit, same surface and physical contact gate carton merging', () => {
  const receiver = drop('a', 'plastic', 15);
  const mixed = drop('a2', 'plank', 5, .11);
  const far = drop('b', 'plastic', 5, 3);
  const otherSurface = drop('c', 'plastic', 9, .1, 'raft');
  const airborne = drop('d', 'plastic', 9, .1, 'air');
  const source = drop('e', 'plastic', 8, .5);
  const removed = [];
  mergeTouchingParcels([receiver, mixed, far, otherSurface, airborne, source], id => removed.push(id), 1000);
  assert.equal(receiver.count, RESOURCE_STACK_LIMIT);
  assert.equal(source.count, 3);
  assert.equal(isResourceParcel('plastic', source.count), false);
  assert.deepEqual(removed, []);
  assert.deepEqual([mixed.count, far.count, otherSurface.count, airborne.count], [5, 5, 9, 9]);
  const another = drop('f', 'plastic', 5, .55);
  mergeTouchingParcels([receiver, source, another], id => removed.push(id), 1000);
  assert.equal(another.count, 5);
  const touch = drop('g', 'plastic', 7, .6);
  mergeTouchingParcels([another, touch], id => removed.push(id), 1000);
  assert.equal(another.count, 12);
  assert.deepEqual(removed, ['g']);
});

test('drop and reclaim legacy inventory as capped parcels, without losing the loose remainder', () => {
  const state = new WorldRoomState();
  state.players.set('p', { x: 0, y: .3, z: 0, yaw: 0, posture: 'stand' });
  const player = { inventory: [{ itemId: 'plank', count: 44 }, null, null] };
  const context = {
    state, snapshot: { players: { p: player }, constructs: [] }, worldTimeMs: 10,
    sendInventoryToClient() {}, sendSystemMessageToClient() {},
  };
  processInventoryDrop(context, {}, 'p', { slot: 0, count: 44 });
  assert.deepEqual(player.inventory, [null, null, null]);
  const parcels = [...state.drops.values()];
  assert.deepEqual(parcels.map(x => x.count), [20, 20, 4]);
  assert.ok(Math.abs(parcels[0].x - parcels[2].x) > .1);
  context.worldTimeMs += 500;
  for (const parcel of parcels) {
    parcel.phase = 'floating';
    processPickupDrop(context, {}, 'p', { dropId: parcel.id });
  }
  assert.deepEqual(player.inventory.map(x => x.count), [20, 20, 4]);
  assert.equal(state.drops.size, 0);
});

test('a full drop list preserves both existing parcels and the attempted inventory drop', () => {
  const state = new WorldRoomState();
  state.players.set('p', { x: 0, y: .3, z: 0, yaw: 0, posture: 'stand' });
  const player = { inventory: [{ itemId: 'plastic', count: 5 }] };
  for (let i = 0; i < MAX_WORLD_DROPS; i++) {
    state.drops.set(String(i), drop(String(i), 'plank', 20));
  }
  let messages = 0;
  const context = {
    state, snapshot: { players: { p: player }, constructs: [] }, worldTimeMs: 10,
    sendInventoryToClient() {}, sendSystemMessageToClient() { messages++; },
  };
  processInventoryDrop(context, {}, 'p', { slot: 0, count: 5 });
  assert.equal(state.drops.size, MAX_WORLD_DROPS);
  assert.equal(state.drops.has('0'), true);
  assert.equal(player.inventory[0].count, 5);
  assert.equal(messages, 1);
});

test('parcel physics use cargo mass and a larger body; legacy saved drops migrate idempotently', () => {
  const small = getWorldDropBody('plank', 4);
  const carton = getWorldDropBody('plank', 5);
  assert.ok(carton.radius > small.radius);
  assert.ok(carton.halfHeight > small.halfHeight);
  assert.ok(carton.waterBody.massKg > small.waterBody.massKg);
  assert.equal(getWorldDropBody('tool_hammer', 5).radius, getWorldDropBody('tool_hammer', 1).radius);
  const legacy = {
    ...createInitialWorldSnapshot({ name: 'Legacy parcel' }),
    drops: [drop('crate', 'plank', 64), drop('crate-parcel-1', 'plastic', 2)],
  };
  const migrated = migrateWorldSnapshot(legacy);
  assert.deepEqual(migrated.drops.map(x => x.count), [20, 20, 20, 4, 2]);
  assert.equal(new Set(migrated.drops.map(x => x.id)).size, 5);
  assert.deepEqual(migrateWorldSnapshot(migrated).drops, migrated.drops);
});

test('first half-second keeps touching thrown cartons separate and blocks only the thrower reclaiming it', () => {
  const a = drop('a', 'plank', 5);
  const b = { ...drop('b', 'plank', 6, .1), createdAt: 500 };
  const gone = [];
  mergeTouchingParcels([a, b], id => gone.push(id), 999);
  assert.deepEqual([a.count, b.count, gone.length], [5, 6, 0]);
  mergeTouchingParcels([a, b], id => gone.push(id), 1000);
  assert.deepEqual([a.count, b.count, ...gone], [11, 0, 'b']);

  const state = new WorldRoomState();
  const playerPos = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, posture: 'stand' };
  state.players.set('owner', playerPos);
  state.players.set('guest', playerPos);
  const owner = { inventory: [{ itemId: 'plank', count: 8 }] }, guest = { inventory: [null] };
  const ctx = { state, snapshot: { players: { owner, guest }, constructs: [] }, worldTimeMs: 10,
    sendInventoryToClient() {}, sendSystemMessageToClient() {} };
  for (const expected of ['owner', 'guest']) {
    processInventoryDrop(ctx, {}, 'owner', { slot: 0, count: 3, chargeLevel: 1 });
    const item = [...state.drops.values()][0];
    item.phase = 'floating';
    ctx.worldTimeMs += 499;
    processPickupDrop(ctx, {}, 'owner', { dropId: item.id });
    assert.equal(state.drops.has(item.id), true);
    if (expected === 'owner') ctx.worldTimeMs++;
    processPickupDrop(ctx, {}, expected, { dropId: item.id });
    assert.equal(state.drops.has(item.id), false);
  }
  assert.equal(owner.inventory[0].count, 5);
  assert.equal(guest.inventory[0].count, 3);
});

test('three-row inventory retains occupied legacy cells as take-only', () => {
  assert.equal(GAME_CONFIG.INVENTORY_SIZE, 27);
  const full = Array.from({ length: 27 }, () => ({ itemId: 'plank', count: 20 }));
  const legacy = normalizeInventory([...full, null, { itemId: 'plastic', count: 12 }, { itemId: 'tool_hammer', count: 1 }]);
  assert.equal(legacy.length, 29);
  assert.deepEqual(legacy.slice(27), [{ itemId: 'plastic', count: 12 }, { itemId: 'tool_hammer', count: 1 }]);
  assert.deepEqual(addItemToInventory(legacy, 'plastic', 5), { added: 0, remaining: 5 });
  legacy[11] = null;
  assert.equal(moveInventorySlot(legacy, 27, 11), true);
  assert.deepEqual(legacy[11], { itemId: 'plastic', count: 12 });
  assert.equal(moveInventorySlot(legacy, 11, 27), false);
  assert.deepEqual(normalizeInventory(legacy).slice(27), [{ itemId: 'tool_hammer', count: 1 }]);
});
