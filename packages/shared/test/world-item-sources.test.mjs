import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRAFTING_RECIPES, FLOTSAM_VARIANTS, createInitialPlayerSave, createInitialWorldSnapshot,
  isRaftFoundation, getPlaceableRaftBlock, getItemDef } from '../dist/index.js';

test('starter deck is scenery, with only material inventory and finished gameplay recipes', () => {
  const player = createInitialPlayerSave('test', 'Test');
  assert.deepEqual(player.inventory.filter(Boolean), [
    { itemId: 'plank', count: 8 }, { itemId: 'plastic', count: 8 }, { itemId: 'palm_leaf', count: 8 },
  ]);
  const world = createInitialWorldSnapshot({ name: 'Starter' });
  assert(Object.values(world.constructs[0].blocks).every(block => isRaftFoundation(block.typeId)));
  assert.deepEqual(new Set(Object.values(FLOTSAM_VARIANTS).map(variant => variant.itemId)), new Set(['plank', 'plastic', 'palm_leaf']));
  assert.deepEqual(new Set(CRAFTING_RECIPES.map(recipe => recipe.output.itemId)), new Set([
    'tool_hammer', 'deck_lantern_item', 'gear_sailor_hood', 'gear_deck_goggles',
  ]));
  assert(getItemDef('foundation_block'), 'legacy saves still load their old item');
  assert.equal(getPlaceableRaftBlock('foundation_block'), null, 'legacy item is not a second building path');
});
