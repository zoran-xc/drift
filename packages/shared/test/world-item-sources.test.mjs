import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRAFTING_RECIPES, FLOTSAM_VARIANTS, createInitialPlayerSave, createInitialWorldSnapshot,
  floatsInSeawater, getItemWaterBody, isRaftFoundation, getPlaceableRaftBlock, getItemDef, ITEM_REGISTRY, migrateWorldSnapshot } from '../dist/index.js';

test('starter deck is scenery, with only material inventory and finished gameplay recipes', () => {
  const player = createInitialPlayerSave('test', 'Test');
  assert.deepEqual(player.inventory.filter(Boolean), [
    { itemId: 'plank', count: 8 }, { itemId: 'plastic', count: 8 }, { itemId: 'palm_leaf', count: 8 },
  ]);
  const world = createInitialWorldSnapshot({ name: 'Starter' });
  assert(Object.values(world.constructs[0].blocks).every(block => isRaftFoundation(block.typeId)));
  assert.deepEqual(new Set(Object.values(FLOTSAM_VARIANTS).map(variant => variant.itemId)), new Set(['plank', 'plastic', 'palm_leaf']));
  assert.deepEqual(CRAFTING_RECIPES.map(recipe => recipe.output.itemId), ['tool_hammer', 'rope', 'nail', 'tool_plastic_hook', 'plastic_cup', 'simple_purifier', 'simple_grill']);
  assert.deepEqual(Object.keys(ITEM_REGISTRY).sort(), ['cloth', 'cooked_beet', 'cooked_potato', 'nail', 'palm_leaf', 'plank', 'plastic', 'plastic_cup', 'plastic_cup_fresh', 'plastic_cup_salt', 'raw_beet', 'raw_potato', 'rope', 'scrap', 'simple_grill', 'simple_purifier', 'stone', 'tool_hammer', 'tool_plastic_hook']);
  assert.equal(getItemDef('foundation_block'), undefined);
  world.players.test = player;
  player.inventory.push({itemId:'gear_sailor_hood', count:1}, {itemId:'tool_hammer', count:1}, {itemId:'rope', count:2});
  player.equipment = {head:{itemId:'gear_deck_goggles',count:1}};
  world.constructs[0].blocks['1,1,0'] = {typeId:'deck_lantern',rotation:0,hp:40};
  const cleaned = migrateWorldSnapshot(world);
  assert.deepEqual(cleaned.players.test.inventory.filter(Boolean), [...createInitialPlayerSave('test','Test').inventory.filter(Boolean), {itemId:'tool_hammer', count:1}, {itemId:'rope', count:2}]);
  assert.deepEqual(cleaned.players.test.equipment, {});
  assert.equal(cleaned.constructs[0].blocks['1,1,0'], undefined);
  assert.equal(getPlaceableRaftBlock('foundation_block'), null, 'legacy item is not a second building path');
});


test('stone, scrap and nails are dense solids, and both raw crops restore ten hunger', () => {
  for (const id of ['stone', 'scrap', 'nail']) assert.equal(floatsInSeawater(getItemWaterBody(id)), false, id);
  for (const id of ['raw_potato', 'raw_beet']) assert.equal(getItemDef(id).hungerRestore, 10, id);
});
