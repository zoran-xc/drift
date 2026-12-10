import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, createInitialPlayerSave, migrateWorldSnapshot,
  RAFT_DECK_TOP_Y, RAFT_LANTERN_BLOCK, RAFT_LANTERN_ITEM,
} from '@drift/shared';
import { applyRaftBuild } from '../dist/systems/raft-build-system.js';
import { craftInventoryRecipe } from '../dist/systems/crafting-system.js';

test('starter materials can craft a lantern, then an empty deck tile accepts and persists it', () => {
  const snapshot = createInitialWorldSnapshot({ name: 'Lantern' });
  const raft = snapshot.constructs[0];
  const { inventory } = createInitialPlayerSave('lantern', 'lantern');
  const pose = { x: 1, y: RAFT_DECK_TOP_Y, z: 1 };
  assert.equal(craftInventoryRecipe(inventory, RAFT_LANTERN_ITEM), true);
  const craftedSlot = inventory.findIndex(i => i?.itemId === RAFT_LANTERN_ITEM);
  assert.ok(craftedSlot >= 0);
  const slot = 3;
  inventory[slot] = inventory[craftedSlot];
  if (slot !== craftedSlot) inventory[craftedSlot] = null;
  const requested = { kind: 'place', gx: 1, gz: 0, rotation: 2 };
  assert.equal(applyRaftBuild(raft, inventory, slot, pose, { ...requested, gx: 0 }), false, 'flag column is reserved');
  assert.equal(applyRaftBuild(raft, inventory, slot, pose, { ...requested, gx: -1 }), false, 'cannot place without deck');
  assert.equal(applyRaftBuild(raft, inventory, slot, pose, { ...requested, gx: 1, gz: 1 }), false, 'cannot place over a player');
  assert.equal(inventory[slot].count, 1);
  assert.equal(applyRaftBuild(raft, inventory, slot, pose, requested), true);
  assert.equal(inventory[slot], null);
  const installed = { typeId: RAFT_LANTERN_BLOCK, rotation: 2, hp: 40, meta: { deckMounted: true } };
  assert.deepEqual(raft.blocks['1,1,0'], installed);
  assert.deepEqual(migrateWorldSnapshot(JSON.parse(JSON.stringify(snapshot))).constructs[0].blocks['1,1,0'], installed);
  const legacy = createInitialWorldSnapshot({ name: 'Old save' });
  delete legacy.constructs[0].gridSize;
  assert.equal(Object.values(migrateWorldSnapshot(legacy).constructs[0].blocks).some(b => b.typeId === RAFT_LANTERN_BLOCK), false);
});
