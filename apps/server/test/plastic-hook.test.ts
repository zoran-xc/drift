import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialPlayerSave, getFlotsamLoot, PLASTIC_HOOK_ID } from '@drift/shared';
import { FlotsamRoomState, PlayerRoomState, WorldDropState, WorldRoomState } from '../src/rooms/world-state.js';
import { PlasticHooks } from '../src/systems/plastic-hook-system.js';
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
  let changes = 0;
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) hooks.step(.05, { state, saves: { a: save }, now: 0,
      water: () => 0, available: () => true, changed: () => { changes++; } });
  };
  const cast = () => { hooks.input(player, save, { kind: 'cast', charge: .35 }); frames(16); };
  const reel = () => hooks.input(player, save, { kind: 'reel', active: true });
  return { state, player, save, hooks, frames, cast, reel, changes: () => changes };
}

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
  const at = [body.x, body.z, parcel.x, parcel.z];
  assert.equal(r.hooks.input(r.player, r.save, { kind: 'cancel' }), true);
  r.frames(20);
  assert.equal(r.player.hookPhase, '');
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
  const expected = getFlotsamLoot('long-crate', r.state.worldSeed, 'flotsam:0:' + body.generation).map(item => ({
    itemId: item.itemId, count: count(item.itemId) + item.count,
  }));
  r.frames(1);
  r.reel();
  r.frames(80);
  assert.equal(body.active, false);
  assert.ok(expected.every(item => count(item.itemId) === item.count));
  assert.equal(r.save.inventory[3]?.durability, 39);
  assert.equal(r.changes(), 1);
});
