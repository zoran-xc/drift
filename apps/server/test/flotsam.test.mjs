import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, FLOTSAM_SEEDS, FLOTSAM_VARIANTS, GAME_CONFIG, getFlotsamPickupId, getFlotsamLoot, migrateWorldSnapshot,
} from '@drift/shared';
import { processPickupDrop } from '../dist/rooms/world-room-inventory.js';
import { mergeTouchingLeaves } from '../dist/systems/flotsam-system.js';
import { FlotsamRoomState, WorldRoomState } from '../dist/rooms/world-state.js';

const makeBody = (kind, x = 0) => Object.assign(new FlotsamRoomState(), { kind, x });

test('old six-slot debris saves keep positions; new variants and respawn metadata round-trip', () => {
  const world = createInitialWorldSnapshot({ name: 'Flotsam checkpoint' });
  const legacy = FLOTSAM_SEEDS.slice(0, 6).map(({ x, z }) => ({ x, z, vx: 0.1, vz: -0.2 }));
  assert.deepEqual(migrateWorldSnapshot({ ...world, flotsam: legacy }).flotsam, legacy);
  const flotsam = FLOTSAM_SEEDS.map(({ x, z, kind }) => ({
    x, z, vx: 0, vz: 0, kind, active: false, generation: 7, respawnAt: 20000,
  }));
  assert.deepEqual(migrateWorldSnapshot({ ...world, flotsam }).flotsam, flotsam);
});

test('only touching free leaves layer, capped at three, with stale selection invalidated', () => {
  const a = makeBody('leaf');
  const b = makeBody('leaf', .1);
  const c = makeBody('leaf', .2);
  const d = makeBody('leaf', .3);
  const plank = makeBody('plank', .2);
  const far = makeBody('leaf', 2);
  mergeTouchingLeaves([a, b, c, d, plank, far], 1000);
  assert.equal(a.kind, 'leaf-bundle');
  assert.equal(a.generation, 2);
  assert.equal(b.active, false);
  assert.equal(c.active, false);
  assert.equal(b.respawnAt, 19000);
  assert.equal(d.kind, 'leaf');
  assert.equal(d.active, true);
  assert.equal(plank.active, true);
  assert.equal(far.active, true);
});

test('pickup checks distance and generation, grants variant yield once, and keeps a bundle intact without capacity', () => {
  const state = new WorldRoomState();
  const body = makeBody('plank-bundle');
  body.generation = 2;
  state.flotsam.push(body);
  const player = { x: 50, y: GAME_CONFIG.SEA_LEVEL, z: 0 };
  state.players.set('p', player);
  const playerSave = { inventory: [{ itemId: 'plank', count: 18 }] };
  let updates = 0;
  let messages = 0;
  const ctx = {
    state, snapshot: { players: { p: playerSave } }, worldTimeMs: 1000,
    sendInventoryToClient() { updates++; }, sendSystemMessageToClient() { messages++; },
  };
  const pickup = (generation) => processPickupDrop(ctx, {}, 'p', { dropId: getFlotsamPickupId(0, generation) });
  pickup(2);
  player.x = 0;
  pickup(1);
  assert.equal(body.active, true);
  assert.equal(updates, 0);
  pickup(2);
  assert.equal(body.active, true);
  assert.equal(playerSave.inventory[0].count, 18);
  assert.equal(messages, 1);
  playerSave.inventory.push(null);
  pickup(2);
  pickup(2);
  assert.equal(body.active, false);
  assert.equal(updates, 1);
  assert.equal(playerSave.inventory[0].count + playerSave.inventory[1].count, 18 + FLOTSAM_VARIANTS['plank-bundle'].count);
});

test('mixed cargo cannot partly empty, survives save/reopen, and awards deterministic loot once', () => {
  const state = new WorldRoomState();
  state.worldSeed = 42;
  const body = makeBody('cargo-crate');
  body.generation = 1;
  state.flotsam.push(body);
  state.players.set('p', { x: 0, y: GAME_CONFIG.SEA_LEVEL, z: 0 });
  const snapshot = createInitialWorldSnapshot({ name: 'Salvage checkpoint', worldSeed: state.worldSeed });
  snapshot.flotsam = FLOTSAM_SEEDS.map(() => ({ x: 0, z: 0, vx: 0, vz: 0, kind: body.kind, generation: 1, active: true }));
  const reopen = migrateWorldSnapshot(snapshot);
  assert.equal(reopen.flotsam[0].kind, body.kind);
  const pickupId = getFlotsamPickupId(0, body.generation);
  const expected = getFlotsamLoot(reopen.flotsam[0].kind, reopen.worldSeed, pickupId);
  const playerSave = { inventory: [null] };
  let messages = 0;
  const pickups = [];
  const ctx = { state, snapshot: { players: { p: playerSave } }, worldTimeMs: 1000,
    sendInventoryToClient(_client, userId, pickedUp) { pickups.push({ userId, pickedUp }); },
    sendSystemMessageToClient() { messages++; } };
  const pickup = () => processPickupDrop(ctx, {}, 'p', { dropId: pickupId });
  pickup();
  assert.deepEqual(playerSave.inventory, [null]);
  assert.equal(body.active, true);
  assert.equal(messages, 1);
  playerSave.inventory = Array(10).fill(null);
  pickup();
  pickup();
  assert.deepEqual(playerSave.inventory.filter(Boolean), expected);
  assert.equal(body.active, false);
  assert.deepEqual(pickups, [{ userId: 'p', pickedUp: expected }]);
});
