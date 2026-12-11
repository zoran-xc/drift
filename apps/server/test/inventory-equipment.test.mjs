import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CRAFTING_RECIPES, createInitialPlayerSave, createInitialWorldSnapshot, EQUIPMENT_SLOTS,
  GAME_CONFIG, ITEM_REGISTRY, migrateWorldSnapshot, solidWaterBody,
} from '@drift/shared';
import { planInventoryEquipmentMove } from '../dist/systems/inventory-equipment-system.js';

test('six empty equipment slots reserve the existing mechanic without granting test items', () => {
  const save = createInitialPlayerSave('p', 'Player');
  assert.equal(EQUIPMENT_SLOTS.length, 6);
  assert.equal(save.equipment, undefined);
  assert.deepEqual(Object.keys(ITEM_REGISTRY).sort(), ['cloth', 'cooked_beet', 'cooked_potato', 'nail', 'palm_leaf', 'plank', 'plastic', 'plastic_cup', 'plastic_cup_fresh', 'plastic_cup_salt', 'raw_beet', 'raw_potato', 'rope', 'scrap', 'simple_grill', 'simple_purifier', 'stone', 'tool_hammer', 'tool_plastic_hook']);
  assert.deepEqual(CRAFTING_RECIPES.map(r => r.output.itemId), ['tool_hammer', 'rope', 'nail', 'tool_plastic_hook', 'plastic_cup', 'simple_purifier', 'simple_grill']);
  assert.equal(planInventoryEquipmentMove(save.inventory, {}, {
    direction: 'equip', inventorySlot: 0, equipmentSlot: 'slot1',
  }), null, 'ordinary materials cannot be equipped');
});

test('registered future wearables can equip, survive a save, resolve conflicts and be removed', t => {
  // [TEST] These entries exist only in this test process and never ship in the registry.
  const ids = ['test-wearable-one', 'test-wearable-two'];
  for (const id of ids) {
    ITEM_REGISTRY[id] = { id, name: id, category: 'debug', maxStack: 1, equipmentClaims: ['head'],
      colorHex: 0, description: '[TEST] equipment mechanics', waterBody: solidWaterBody('wood', .01) };
  }
  t.after(() => { for (const id of ids) delete ITEM_REGISTRY[id]; });
  const save = createInitialPlayerSave('p', 'Player');
  const first = { itemId: ids[0], count: 1, durability: 73 };
  const second = { itemId: ids[1], count: 1 };
  save.inventory[10] = first;
  save.inventory[11] = second;
  const plan = planInventoryEquipmentMove(save.inventory, {}, {
    direction: 'equip', inventorySlot: 10, equipmentSlot: 'slot6',
  });
  assert.deepEqual(plan.equipment, { slot6: first });
  save.inventory = plan.inventory;
  save.equipment = plan.equipment;
  const world = createInitialWorldSnapshot({ name: '[TEST] equipment' });
  world.players.p = save;
  assert.deepEqual(migrateWorldSnapshot(world).players.p.equipment, { slot6: first });
  const override = planInventoryEquipmentMove(save.inventory, save.equipment, {
    direction: 'equip', inventorySlot: 11, equipmentSlot: 'slot1',
  });
  assert.deepEqual(override.equipment, { slot1: second });
  assert.deepEqual(override.inventory[11], first);
  const removed = planInventoryEquipmentMove(override.inventory, override.equipment, {
    direction: 'unequip', inventorySlot: 10, equipmentSlot: 'slot1',
  });
  assert.deepEqual(removed.equipment, {});
  assert.deepEqual(removed.inventory[10], second);
  assert.equal(planInventoryEquipmentMove([...save.inventory, first], save.equipment, {
    direction: 'equip', inventorySlot: GAME_CONFIG.INVENTORY_SIZE, equipmentSlot: 'slot5',
  }), null);
});
