import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialPlayerSave, type CraftingRecipe } from '@drift/shared';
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
