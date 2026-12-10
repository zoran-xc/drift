import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EQUIPMENT_SLOTS, GAME_CONFIG, ITEM_REGISTRY, MAX_WORLD_DROPS, createInitialPlayerSave, createInitialWorldSnapshot,
  getEquipmentClaims, isWearableItem, migrateWorldSnapshot,
} from '@drift/shared';
import {
  normalizeEquipment, parseInventoryEquipmentMovePayload, planInventoryEquipmentMove,
} from '../dist/systems/inventory-equipment-system.js';
import { processInventoryEquipmentMove, processPickupDrop } from '../dist/rooms/world-room-inventory.js';
import { WorldDropState, WorldRoomState } from '../dist/rooms/world-state.js';
import { craftInventoryRecipe } from '../dist/systems/crafting-system.js';
import { saveWorldDrop } from '../dist/systems/world-drop-system.js';

const HOOD = 'gear_sailor_hood';
const GOGGLES = 'gear_deck_goggles';
const item = (itemId, durability = 0.8) => ({ itemId, count: 1, durability });
const move = (direction, inventorySlot = 0, equipmentSlot = 'slot1') => ({ direction, inventorySlot, equipmentSlot });

function withExtraGear(t) {
  const defs = [
    { ...ITEM_REGISTRY[HOOD], id: 'test_cap', equipmentClaims: undefined, equipmentSlot: 'head' },
    { ...ITEM_REGISTRY[HOOD], id: 'test_pack', equipmentClaims: ['back'] },
    { ...ITEM_REGISTRY[HOOD], id: 'test_charm', equipmentClaims: [] },
  ];
  for (const def of defs) ITEM_REGISTRY[def.id] = def;
  t.after(() => { for (const def of defs) delete ITEM_REGISTRY[def.id]; });
}

test('both craftable wearables can occupy any of six generic slots; tools do not become wearable', () => {
  assert.equal(EQUIPMENT_SLOTS.length, 6);
  assert.equal(isWearableItem(HOOD), true);
  assert.equal(isWearableItem('tool_hammer'), false);
  assert.deepEqual(getEquipmentClaims(HOOD), ['head', 'eyes']);
  assert.deepEqual(getEquipmentClaims(GOGGLES), ['eyes']);
  const bag = [{ itemId: 'palm_leaf', count: 4 }, { itemId: 'plastic', count: 2 }, null, null];
  assert.equal(craftInventoryRecipe(bag, HOOD), true);
  assert.equal(craftInventoryRecipe(bag, GOGGLES), true);
  const index = bag.findIndex(slot => slot?.itemId === HOOD);
  for (const slot of EQUIPMENT_SLOTS) {
    const planned = planInventoryEquipmentMove(bag, {}, move('equip', index, slot));
    assert.equal(planned.equipment[slot].itemId, HOOD);
    assert.equal(planned.inventory[index], null);
  }
});

test('overlapping head/eyes move back to bag in order; occupied wearable target swaps in reverse', (t) => {
  withExtraGear(t);
  const hood = item(HOOD), eyes = item(GOGGLES, .6), cap = item('test_cap', .3), pack = item('test_pack');
  const inventory = [{ itemId: 'plank', count: 3 }, hood, null, null];
  const equipment = { slot1: cap, slot5: eyes, slot6: pack };
  const plan = planInventoryEquipmentMove(inventory, equipment, move('equip', 1, 'slot4'));
  assert.deepEqual(plan.inventory, [inventory[0], cap, eyes, null]);
  assert.deepEqual(plan.equipment, { slot4: hood, slot6: pack });
  assert.deepEqual(plan.overflow, []);
  assert.deepEqual(inventory, [inventory[0], hood, null, null]);
  assert.deepEqual(equipment, { slot1: cap, slot5: eyes, slot6: pack });

  const reversed = planInventoryEquipmentMove(plan.inventory, plan.equipment, move('unequip', 2, 'slot4'));
  assert.equal(reversed.equipment.slot4, eyes);
  assert.equal(reversed.inventory[2], hood);
  const removed = planInventoryEquipmentMove(reversed.inventory, reversed.equipment, move('unequip', 3, 'slot4'));
  assert.equal(removed.inventory[3], eyes);
  assert.deepEqual(removed.equipment, { slot6: pack });
});

test('rejects malformed wire/slots, occupied nonwearable swap, and migrates old worn items without changing them', (t) => {
  withExtraGear(t);
  const cap = item('test_cap'), pack = item('test_pack'), hammer = item('tool_hammer');
  assert.equal(parseInventoryEquipmentMovePayload(move('equip', -1)), null);
  assert.equal(parseInventoryEquipmentMovePayload(move('equip', 0, '__proto__')), null);
  assert.equal(parseInventoryEquipmentMovePayload(move('equip', 0, 'head')), null);
  assert.equal(parseInventoryEquipmentMovePayload(move('bad', 0)), null);
  assert.equal(planInventoryEquipmentMove([hammer], { slot1: cap }, move('unequip')), null);
  assert.equal(planInventoryEquipmentMove([{ ...cap, count: 2 }], {}, move('equip')), null);
  assert.deepEqual(normalizeEquipment(undefined), {});
  assert.deepEqual(normalizeEquipment({ head: cap, back: pack, body: { ...pack, count: 2 }, unrelated: pack }),
    { slot1: cap, slot3: pack });
  assert.deepEqual(normalizeEquipment({ slot1: item(GOGGLES), head: cap }),
    { slot1: item(GOGGLES), slot2: cap });
});

test('full bag safely drops only overflow, retaining durability through room checkpoint and pickup', (t) => {
  withExtraGear(t);
  const snapshot = createInitialWorldSnapshot({ name: 'Equipment fallback' });
  const player = createInitialPlayerSave('player', 'player');
  const hood = item(HOOD), eyes = item(GOGGLES, .6), cap = item('test_cap', .3), charm = item('test_charm', .7);
  player.inventory = Array.from({ length: GAME_CONFIG.INVENTORY_SIZE }, () => ({ itemId: 'stone', count: 1 }));
  player.inventory[8] = hood;
  player.equipment = { slot1: cap, slot4: charm, slot5: eyes };
  snapshot.players.player = player;
  const state = new WorldRoomState();
  state.players.set('player', { x: .5, y: .11, z: .5, posture: 'stand', yaw: 0, pitch: 0 });
  const client = {};
  const sent = [], messages = [];
  const ctx = { snapshot, state, worldTimeMs: 900, sendInventoryToClient: (...args) => sent.push(args),
    sendSystemMessageToClient: (...args) => messages.push(args) };
  const fill = (count) => {
    state.drops.clear();
    for (let i = 0; i < count; i++) state.drops.set(String(i), new WorldDropState());
  };
  fill(MAX_WORLD_DROPS - 1);
  processInventoryEquipmentMove(ctx, client, 'player', move('equip', 8, 'slot4'));
  assert.equal(player.inventory[8], hood);
  assert.deepEqual(player.equipment, { slot1: cap, slot4: charm, slot5: eyes });
  assert.equal(state.drops.size, MAX_WORLD_DROPS - 1);
  assert.equal(messages.length, 1);
  assert.equal(sent.length, 0);

  fill(0);
  processInventoryEquipmentMove(ctx, client, 'player', move('equip', 8, 'slot4'));
  assert.equal(player.inventory[8], charm);
  assert.deepEqual(player.equipment, { slot4: hood });
  assert.equal(state.drops.size, 2);
  assert.deepEqual(sent, [[client, 'player']]);
  snapshot.drops = Array.from(state.drops.values(), saveWorldDrop);
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(restored.players.player.equipment, { slot4: hood });
  assert.deepEqual(restored.drops.map(d => [d.itemId, d.durability]), [[cap.itemId, .3], [eyes.itemId, .6]]);

  const recovered = restored.drops.find(d => d.itemId === eyes.itemId);
  state.drops.set(recovered.id, Object.assign(new WorldDropState(), recovered, { phase: 'raft' }));
  player.inventory[12] = null;
  ctx.worldTimeMs = 3000;
  processPickupDrop(ctx, client, 'player', { dropId: recovered.id });
  assert.deepEqual(player.inventory[12], eyes);
  assert.equal(state.drops.has(recovered.id), false);
});
