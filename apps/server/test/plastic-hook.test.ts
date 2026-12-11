import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialPlayerSave, getFlotsamLoot, GAME_CONFIG, PLASTIC_HOOK_ID, WORLD_GRAVITY_MPS2, type PickedUpItem } from '@drift/shared';
import { FlotsamRoomState, PlayerRoomState, WorldDropState, WorldRoomState } from '../src/rooms/world-state.js';
import { PlasticHooks } from '../src/systems/plastic-hook-system.js';
import { applyValidatedMovement, getValidatedMovementVelocity } from '../src/systems/movement-system.js';
import { addItemToInventory } from '../src/systems/inventory-system.js';
import { tryCraftInventoryRecipe } from '../src/systems/crafting-system.js';

test("Drift's hook costs one plank, two plastic and one rope, and dropped hook wear survives inventory pickup", () => {
  const save = createInitialPlayerSave('id', 'Sailor');
  assert.equal(tryCraftInventoryRecipe(save.inventory, PLASTIC_HOOK_ID), 'materials');
  assert.equal(tryCraftInventoryRecipe(save.inventory, 'rope'), null);
  assert.equal(tryCraftInventoryRecipe(save.inventory, PLASTIC_HOOK_ID), null);
  assert.equal(save.inventory[0]?.count, 7);
  assert.equal(save.inventory[1]?.count, 6);
  assert.deepEqual(save.inventory[3], { itemId: PLASTIC_HOOK_ID, count: 1, durability: 40 });
  assert.equal(addItemToInventory(save.inventory, PLASTIC_HOOK_ID, 1, 11).remaining, 0);
  assert.equal(save.inventory[4]?.durability, 11);
});

function rig(remaining = 40) {
  const state = new WorldRoomState();
  const player = Object.assign(new PlayerRoomState(), { userId: 'a', x: 0, y: .11, z: 0, pitch: -.12 });
  state.players.set('a', player);
  const save = createInitialPlayerSave('a', 'Sailor');
  save.inventory[3] = { itemId: PLASTIC_HOOK_ID, count: 1, durability: remaining };
  save.selectedHotbar = 3;
  const hooks = new PlasticHooks();
  const pickups: { id: string; pickedUp: PickedUpItem[] }[] = [];
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) hooks.step(.05, { state, saves: { a: save }, now: 0,
      water: () => 0, available: () => true, changed: (id, pickedUp) => { pickups.push({ id, pickedUp }); } });
  };
  const cast = () => { hooks.input(player, save, { kind: 'cast', charge: .35 }); frames(16); };
  const reel = () => hooks.input(player, save, { kind: 'reel', active: true });
  return { state, player, save, hooks, frames, cast, reel, pickups, changes: () => pickups.length };
}

test('a level cast starts at 16 degrees and inherits accepted player movement at release', () => {
  const moving = rig();
  const before = { x: moving.player.x, y: moving.player.y, z: moving.player.z };
  const dt = .05;
  assert.ok(applyValidatedMovement(moving.player, {
    x: .1, y: before.y + .25, z: -.2, pitch: 0, yaw: 0,
    posture: 'jump', moving: true, sprinting: false, seq: 1,
  }, dt, undefined));
  const velocity = getValidatedMovementVelocity(before, moving.player, dt);
  assert.ok(Math.abs(velocity.y - 5) < 1e-6);
  assert.equal(velocity.x, 2);
  assert.equal(velocity.z, -4);

  const still = rig();
  Object.assign(still.player, { x: moving.player.x, y: moving.player.y, z: moving.player.z, pitch: 0, posture: 'jump' });
  const cast = { kind: 'cast', charge: .35 };
  assert.equal(still.hooks.input(still.player, still.save, cast), true);
  assert.equal(moving.hooks.input(moving.player, moving.save, cast, velocity), true);
  const { hookY, hookZ } = still.player;
  still.frames(1);
  moving.frames(1);
  const rise = still.player.hookY - hookY + WORLD_GRAVITY_MPS2 * dt * dt;
  const run = hookZ - still.player.hookZ;
  assert.ok(Math.abs(Math.atan2(rise, run) - .28) < 1e-6);
  assert.ok(Math.abs(moving.player.hookX - still.player.hookX - .1) < 1e-6);
  assert.ok(Math.abs(moving.player.hookY - still.player.hookY - .25) < 1e-6);
  assert.ok(Math.abs(moving.player.hookZ - still.player.hookZ + .2) < 1e-6);

  still.frames(40);
  moving.frames(40);
  assert.equal(still.player.hookPhase, 'water');
  assert.equal(moving.player.hookPhase, 'water');
  assert.ok(moving.player.hookZ < still.player.hookZ - 5);
});

test('a full jumping cast at the end of the line still lands when the player drifts away slightly', () => {
  const r = rig();
  Object.assign(r.player, { pitch: 0, posture: 'jump' });
  assert.equal(r.hooks.input(r.player, r.save, { kind: 'cast', charge: 1 }, {
    x: 0, y: GAME_CONFIG.JUMP_VELOCITY, z: 0,
  }), true);
  r.frames(45);
  assert.equal(r.player.hookPhase, 'air');
  assert.ok(Math.abs(r.player.hookZ + 34) < 1e-6);
  r.player.z += .04;
  r.frames(35);
  assert.equal(r.player.hookPhase, 'water');
  assert.ok(Math.abs(r.player.z - r.player.hookZ - 34) < 1e-6);
  r.player.z += 2;
  r.frames(1);
  assert.equal(r.player.hookPhase, '');
});

test('the base hook reels at 4.25 metres per second rather than 5', () => {
  const r = rig();
  r.cast();
  const z = r.player.hookZ;
  r.reel();
  r.frames(4);
  assert.ok(Math.abs(r.player.hookZ - z - .85) < 1e-6);
});

test('each launch charges once, even when empty; duplicate and invalid actions do not charge', () => {
  const r = rig();
  const input = (raw: unknown) => r.hooks.input(r.player, r.save, raw);
  assert.equal(input({ kind: 'cast', charge: NaN }), false);
  assert.equal(r.save.inventory[3]?.durability, 40);
  assert.equal(input({ kind: 'cast', charge: .35 }), true);
  assert.equal(r.save.inventory[3]?.durability, 39, 'charged before touching water');
  assert.equal(input({ kind: 'cast', charge: .35 }), false);
  assert.equal(input({ kind: 'cancel' }), true);
  assert.equal(input({ kind: 'cancel' }), false);
  assert.equal(r.save.inventory[3]?.durability, 39);
  r.cast();
  assert.equal(r.save.inventory[3]?.durability, 38);
  r.reel();
  r.frames(80);
  assert.equal(r.player.hookPhase, '');
  assert.equal(r.save.inventory[3]?.durability, 38);
});

test('right-click drops dragged debris and parcels at their current position without collecting them', () => {
  const r = rig();
  r.cast();
  assert.equal(r.player.hookHasCatch, false);
  const z = r.player.hookZ;
  const body = Object.assign(new FlotsamRoomState(), { kind: 'plank', x: -.2, z });
  const parcel = Object.assign(new WorldDropState(), { id: 'parcel', x: .2, z, itemId: 'plank', count: 2, phase: 'floating' });
  r.state.flotsam.push(body);
  r.state.drops.set(parcel.id, parcel);
  r.reel();
  r.frames(4);
  r.hooks.input(r.player, r.save, { kind: 'reel', active: false });
  const stopped = r.player.hookZ;
  r.frames(8);
  assert.equal(r.player.hookZ, stopped, 'releasing left mouse stops reeling');
  assert.ok(body.z > z && parcel.z > z);
  assert.equal(r.player.hookHasCatch, true);
  const at = [body.x, body.z, parcel.x, parcel.z];
  assert.equal(r.hooks.input(r.player, r.save, { kind: 'cancel' }), true);
  r.frames(20);
  assert.equal(r.player.hookPhase, '');
  assert.equal(r.player.hookHasCatch, false);
  assert.deepEqual([body.x, body.z, parcel.x, parcel.z], at);
  assert.equal(body.active, true);
  assert.equal(r.state.drops.has(parcel.id), true);
  assert.equal(r.save.inventory[0]?.count, 8);
  assert.equal(r.save.inventory[3]?.durability, 39);
  assert.equal(r.changes(), 0);
  r.cast();
  r.reel();
  r.frames(80);
  assert.equal(r.save.inventory[0]?.count, 11, 'the released cargo can be caught again');
  assert.equal(r.player.hookHasCatch, false);
  assert.deepEqual(r.pickups, [{ id: 'a', pickedUp: [{ itemId: 'plank', count: 3 }] }]);
  assert.equal(r.save.inventory[3]?.durability, 38);
});

test('the last cast can finish or cancel without bringing the spent hook back', () => {
  for (const cancel of [true, false]) {
    const r = rig(1);
    r.cast();
    assert.equal(r.save.inventory[3], null);
    assert.equal(r.player.hookPhase, 'water');
    const body = Object.assign(new FlotsamRoomState(), { kind: 'plank', x: 0, z: r.player.hookZ });
    r.state.flotsam.push(body);
    r.reel();
    r.frames(4);
    if (cancel) r.hooks.input(r.player, r.save, { kind: 'cancel' });
    r.frames(80);
    assert.equal(body.active, cancel);
    assert.equal(r.save.inventory[0]?.count, cancel ? 8 : 9);
    assert.equal(r.save.inventory[3], null);
    assert.equal(r.player.hookPhase, '');
  }
});

test('an accepted cast still wears the hook when the pack cannot hold the salvage', () => {
  const r = rig(2);
  for (let i = 0; i < r.save.inventory.length; i++) {
    if (i !== 3) r.save.inventory[i] = { itemId: 'plastic', count: 20 };
  }
  r.cast();
  const body = Object.assign(new FlotsamRoomState(), { kind: 'plank', x: 0, z: r.player.hookZ });
  r.state.flotsam.push(body);
  r.reel();
  r.frames(80);
  assert.equal(body.active, true);
  assert.equal(r.changes(), 0);
  assert.equal(r.save.inventory[3]?.durability, 1);
});

test('hook retrieves placed crate contents and wear, but cannot grab the sinking raw counterpart', () => {
  const r = rig();
  r.cast();
  const z = r.player.hookZ;
  for (const [id, x, boxed, phase, itemId, durability] of [
    ['crate', -.2, true, 'floating', PLASTIC_HOOK_ID, 11],
    ['raw', .2, false, 'sinking', 'stone', undefined],
  ] as const) {
    r.state.drops.set(id, Object.assign(new WorldDropState(), { id, x, z, boxed, phase, itemId, durability }));
  }
  r.reel();
  r.frames(80);
  assert.deepEqual([...r.state.drops.keys()], ['raw']);
  assert.deepEqual(r.save.inventory[4], { itemId: PLASTIC_HOOK_ID, count: 1, durability: 11 });
});

test('a single cast delivers every cargo stack and applies durability just once', () => {
  const r = rig();
  r.cast();
  const body = Object.assign(new FlotsamRoomState(), { kind: 'long-crate', x: 1.05, z: r.player.hookZ });
  r.state.flotsam.push(body);
  const count = (itemId: string) => r.save.inventory.reduce((sum, slot) => slot?.itemId === itemId ? sum + slot.count : sum, 0);
  const loot = getFlotsamLoot('long-crate', r.state.worldSeed, 'flotsam:0:' + body.generation);
  const expected = loot.map(item => ({ itemId: item.itemId, count: count(item.itemId) + item.count }));
  r.frames(1);
  r.reel();
  r.frames(80);
  assert.equal(body.active, false);
  assert.ok(expected.every(item => count(item.itemId) === item.count));
  assert.equal(r.save.inventory[3]?.durability, 39);
  assert.deepEqual(r.pickups, [{ id: 'a', pickedUp: loot }]);
});
