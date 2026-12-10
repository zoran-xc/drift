import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ITEM_REGISTRY,
  createInitialPlayerSave,
  createInitialWorldSnapshot,
  migrateWorldSnapshot,
} from '@drift/shared';
import {
  moveInventoryEquipment,
  normalizeEquipment,
  parseInventoryEquipmentMovePayload,
} from '../dist/systems/inventory-equipment-system.js';
import { processInventoryEquipmentMove } from '../dist/rooms/world-room-inventory.js';

const HEAD = { ...ITEM_REGISTRY.debug_wand, id: 'test_cap', equipmentSlot: 'head' };
const HEAD_TWO = { ...HEAD, id: 'test_cap_two' };
const BACK = { ...HEAD, id: 'test_backpack', equipmentSlot: 'back' };
const item = (itemId, durability = 0.8) => ({ itemId, count: 1, durability });
const move = (direction, inventorySlot = 0, equipmentSlot = 'head') => ({
  direction, inventorySlot, equipmentSlot,
});

function withWearables(t) {
  for (const definition of [HEAD, HEAD_TWO, BACK]) ITEM_REGISTRY[definition.id] = definition;
  t.after(() => {
    for (const definition of [HEAD, HEAD_TWO, BACK]) delete ITEM_REGISTRY[definition.id];
  });
}

test('wears, swaps and removes whole items without changing durability', (t) => {
  withWearables(t);
  const cap1 = item(HEAD.id);
  const cap2 = item(HEAD_TWO.id, 0.4);
  const inventory = [cap1, cap2, null];
  const equipment = {};

  assert.equal(moveInventoryEquipment(inventory, equipment, move('equip')), true);
  assert.deepEqual(inventory, [null, cap2, null]);
  assert.deepEqual(equipment, { head: cap1 });
  assert.equal(moveInventoryEquipment(inventory, equipment, move('equip', 1)), true);
  assert.deepEqual(inventory, [null, cap1, null]);
  assert.deepEqual(equipment, { head: cap2 });
  assert.equal(moveInventoryEquipment(inventory, equipment, move('unequip', 2)), true);
  assert.deepEqual(inventory, [null, cap1, cap2]);
  assert.deepEqual(equipment, {});
});

test('rejects unknown slots, occupied incompatible destinations and malformed saved equipment', (t) => {
  withWearables(t);
  const cap = item(HEAD.id);
  const bag = item(BACK.id);
  const hammer = item('tool_hammer');
  const inventory = [bag, hammer, null];
  const equipment = { head: cap };

  assert.equal(parseInventoryEquipmentMovePayload(move('equip', -1)), null);
  assert.equal(parseInventoryEquipmentMovePayload(move('equip', 0, '__proto__')), null);
  assert.equal(parseInventoryEquipmentMovePayload(move('equipment', 0)), null);
  assert.equal(moveInventoryEquipment(inventory, equipment, move('equip', 0)), false);
  assert.equal(moveInventoryEquipment(inventory, equipment, move('unequip', 1)), false);
  assert.equal(moveInventoryEquipment(inventory, equipment, move('unequip', 8)), false);
  assert.equal(moveInventoryEquipment(inventory, equipment, move('unequip', -1)), false);
  assert.deepEqual(inventory, [bag, hammer, null]);
  assert.deepEqual(equipment, { head: cap });
  assert.deepEqual(normalizeEquipment(undefined), {});
  assert.deepEqual(normalizeEquipment({ head: cap, back: cap, body: { ...bag, count: 2 }, unrelated: bag }), { head: cap });
});

test('room mutation syncs the owning client and survives snapshot serialization', (t) => {
  withWearables(t);
  const snapshot = createInitialWorldSnapshot({ name: 'fixture' });
  const player = createInitialPlayerSave('player', 'player');
  const cap = item(HEAD.id);
  snapshot.players.player = player;
  player.inventory[3] = cap;
  const client = {};
  const sent = [];
  const ctx = { snapshot, sendInventoryToClient: (...args) => sent.push(args) };

  processInventoryEquipmentMove(ctx, client, 'player', move('equip', 3));
  assert.deepEqual(sent, [[client, 'player']]);
  assert.equal(player.inventory[3], null);
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(restored.players.player.equipment, { head: cap });
  assert.equal(restored.players.player.inventory[3], null);
});
