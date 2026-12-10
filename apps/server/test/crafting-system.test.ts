import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CraftingRecipe } from '@drift/shared';
import { craftInventoryRecipe } from '../src/systems/crafting-system.js';

const fixture: readonly CraftingRecipe[] = [{
  id: 'test-only', category: 'block',
  output: { itemId: 'crate_block', count: 1 },
  ingredients: [{ itemId: 'plank', count: 2 }, { itemId: 'plank', count: 1 }],
}];

test('crafts into a slot just freed by consuming materials across stacks', () => {
  const slots = [{ itemId: 'plank', count: 1 }, { itemId: 'plank', count: 2 }];
  assert.equal(craftInventoryRecipe(slots, 'test-only', fixture), true);
  assert.deepEqual(slots, [{ itemId: 'crate_block', count: 1 }, null]);
});

test('failure is atomic and unknown recipes are rejected', () => {
  const slots = [{ itemId: 'plank', count: 4 }];
  const before = structuredClone(slots);
  assert.equal(craftInventoryRecipe(slots, 'test-only', fixture), false);
  assert.equal(craftInventoryRecipe(slots, 'test-only'), false);
  assert.equal(craftInventoryRecipe(slots, { id: 'test-only' }, fixture), false);
  assert.deepEqual(slots, before);
  slots[0]!.count = 2;
  assert.equal(craftInventoryRecipe(slots, 'test-only', fixture), false);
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
