import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialPlayerSave, GAME_CONFIG, type CraftingRecipe } from '@drift/shared';
import { craftInventoryRecipe, tryCraftInventoryRecipe } from '../src/systems/crafting-system.js';

const fixture: readonly CraftingRecipe[] = [{
  id: '[TEST] stack recipe', category: 'tool',
  output: { itemId: 'tool_hammer', count: 1 },
  ingredients: [{ itemId: 'plank', count: 2 }, { itemId: 'plank', count: 1 }],
}];

test('crafts into a slot just freed by consuming materials across stacks', () => {
  const slots = [{ itemId: 'plank', count: 1 }, { itemId: 'plank', count: 2 }];
  assert.equal(craftInventoryRecipe(slots, '[TEST] stack recipe', fixture), true);
  assert.deepEqual(slots, [{ itemId: 'tool_hammer', count: 1 }, null]);
});

test('failure is atomic and unknown recipes are rejected', () => {
  const slots = [{ itemId: 'plank', count: 4 }];
  const before = structuredClone(slots);
  assert.equal(craftInventoryRecipe(slots, '[TEST] stack recipe', fixture), false);
  assert.equal(craftInventoryRecipe(slots, '[TEST] stack recipe'), false);
  assert.equal(craftInventoryRecipe(slots, { id: '[TEST] stack recipe' }, fixture), false);
  assert.deepEqual(slots, before);
  slots[0]!.count = 2;
  assert.equal(craftInventoryRecipe(slots, '[TEST] stack recipe', fixture), false);
  assert.equal(slots[0]!.count, 2);
});


test('the production hammer uses four planks and adds one hammer', () => {
  const slots = [{ itemId: 'plank', count: 4 }, null];
  assert.equal(craftInventoryRecipe(slots, 'tool_hammer'), true);
  assert.deepEqual(slots, [{ itemId: 'tool_hammer', count: 1 }, null]);
});

test('no output space or insufficient planks do not consume planks', () => {
  const full = [{ itemId: 'plank', count: 5 }, { itemId: 'plastic', count: 64 }];
  const before = structuredClone(full);
  assert.equal(craftInventoryRecipe(full, 'tool_hammer'), false);
  assert.deepEqual(full, before);
  const short = [{ itemId: 'plank', count: 3 }, null];
  assert.equal(craftInventoryRecipe(short, 'tool_hammer'), false);
  assert.deepEqual(short, [{ itemId: 'plank', count: 3 }, null]);
});

test('fresh player starts with eight of each resource and no free tool', () => {
  const { inventory } = createInitialPlayerSave('fresh', 'fresh');
  assert.deepEqual(inventory.filter(Boolean), [
    { itemId: 'plank', count: 8 }, { itemId: 'plastic', count: 8 }, { itemId: 'palm_leaf', count: 8 },
  ]);
});

test('rejections distinguish stale stock, a full bag and an unavailable recipe', () => {
  const full = [{ itemId: 'plank', count: 5 }, { itemId: 'plastic', count: 20 }];
  const short = [{ itemId: 'plank', count: 3 }, null];
  assert.equal(tryCraftInventoryRecipe(short, 'unknown'), 'recipe');
  assert.equal(tryCraftInventoryRecipe(short, 'tool_hammer'), 'materials');
  assert.equal(tryCraftInventoryRecipe(full, 'tool_hammer'), 'space');
  assert.equal(full[0]!.count, 5);
  assert.equal(short[0]!.count, 3);
});

test('crafting never puts new output into a retired legacy cell', () => {
  const active = Array.from({ length: 27 }, () => ({ itemId: 'plank', count: 20 }));
  const legacy = [...active, null, { itemId: 'plastic', count: 3 }];
  const before = structuredClone(legacy);
  assert.equal(tryCraftInventoryRecipe(legacy, 'tool_hammer'), 'space');
  assert.deepEqual(legacy, before);
  legacy[10] = null;
  assert.equal(tryCraftInventoryRecipe(legacy, 'tool_hammer'), null);
  assert.deepEqual(legacy[10], { itemId: 'tool_hammer', count: 1 });
  assert.deepEqual(legacy.slice(27), before.slice(27));
});

test('crafted output fills the first open hotbar slot, then the backpack', () => {
  const { inventory } = createInitialPlayerSave('fresh', 'fresh');
  assert.equal(tryCraftInventoryRecipe(inventory, 'tool_hammer'), null);
  assert.equal(inventory[3]?.itemId, 'tool_hammer');
  assert.equal(inventory[GAME_CONFIG.HOTBAR_SIZE], null);
  for (let i = 0; i < GAME_CONFIG.HOTBAR_SIZE; i++) inventory[i] ??= { itemId: 'plastic', count: 1 };
  inventory[0] = { itemId: 'plank', count: 5 };
  assert.equal(tryCraftInventoryRecipe(inventory, 'tool_hammer'), null);
  assert.equal(inventory[GAME_CONFIG.HOTBAR_SIZE]?.itemId, 'tool_hammer');
});

test('a new hotbar stack takes priority over merging with a stack in the backpack', () => {
  const { inventory } = createInitialPlayerSave('fresh', 'fresh');
  const recipe: readonly CraftingRecipe[] = [{ id: '[TEST] yield', category: 'tool',
    ingredients: [{ itemId: 'plank', count: 1 }], output: { itemId: 'plastic', count: 3 } }];
  inventory[1] = { itemId: 'plastic', count: 19 };
  inventory[GAME_CONFIG.HOTBAR_SIZE] = { itemId: 'plastic', count: 10 };
  assert.equal(tryCraftInventoryRecipe(inventory, '[TEST] yield', recipe), null);
  assert.equal(inventory[1]?.count, 20);
  assert.deepEqual(inventory[3], { itemId: 'plastic', count: 2 });
  assert.equal(inventory[GAME_CONFIG.HOTBAR_SIZE]?.count, 10);
});

test('one coil consumes three plant fibers across stacks; insufficient material leaves inventory alone', () => {
  const slots = [{ itemId: 'palm_leaf', count: 2 }, { itemId: 'palm_leaf', count: 3 }, null];
  assert.equal(tryCraftInventoryRecipe(slots, 'rope'), null);
  assert.deepEqual(slots, [{ itemId: 'rope', count: 1 }, { itemId: 'palm_leaf', count: 2 }, null]);
  const before = structuredClone(slots);
  assert.equal(tryCraftInventoryRecipe(slots, 'rope'), 'materials');
  assert.deepEqual(slots, before);
});

test('the production nail recipe consumes two scrap for three nails, or changes nothing', () => {
  const slots = [{ itemId: 'scrap', count: 5 }, null];
  assert.equal(tryCraftInventoryRecipe(slots, 'nail'), null);
  assert.equal(tryCraftInventoryRecipe(slots, 'nail'), null);
  assert.deepEqual(slots, [{ itemId: 'scrap', count: 1 }, { itemId: 'nail', count: 6 }]);
  assert.equal(tryCraftInventoryRecipe(slots, 'nail'), 'materials');
  assert.deepEqual(slots, [{ itemId: 'scrap', count: 1 }, { itemId: 'nail', count: 6 }]);

  const full = [{ itemId: 'scrap', count: 3 }, { itemId: 'nail', count: 18 }];
  const before = structuredClone(full);
  assert.equal(tryCraftInventoryRecipe(full, 'nail'), 'space');
  assert.deepEqual(full, before);
});
