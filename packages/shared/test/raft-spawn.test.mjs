import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialPlayerSave, createStarterShipConstruct, findClearRaftStand, getInitialRaftSpawnPoint,
  getShipFlagLocal, isPositionOverRaft, RAFT_DECK_TOP_Y,
} from '../dist/index.js';

test('new saves share the portrait position and additional players use a different board', () => {
  const raft = createStarterShipConstruct();
  const flag = getShipFlagLocal(raft);
  const preview = findClearRaftStand(raft);
  const first = createInitialPlayerSave('one', 'One');
  assert.deepEqual(first.position, preview);
  assert(Math.hypot(preview.x-flag.x, preview.z-flag.z) >= .85);
  const second = createInitialPlayerSave('two', 'Two', raft, [first.position]);
  assert.notDeepEqual(second.position, first.position);
  assert(isPositionOverRaft(raft, second.position.x, second.position.z, 0));
});

test('spawn transforms with the raft and avoids props, then enters adjacent water when no board is clear', () => {
  const raft = createStarterShipConstruct();
  raft.origin = { x: 4, y: 2, z: 9 };
  raft.yaw = Math.PI / 2;
  raft.blocks['1,1,1'] = { typeId:'crate', rotation: 0, hp:100, meta:{deckMounted:true} };
  const preview = findClearRaftStand(raft);
  assert.deepEqual(preview, { x: 0, y: RAFT_DECK_TOP_Y, z: 1 });
  const p = getInitialRaftSpawnPoint(raft);
  assert(Math.abs(p.x - 5) < 1e-6 && Math.abs(p.z - 9) < 1e-6);
  assert.equal(p.y, 2 + RAFT_DECK_TOP_Y);
  raft.blocks['1,1,0'] = raft.blocks['1,1,1'];
  raft.blocks['0,1,1'] = raft.blocks['1,1,1'];
  assert.equal(findClearRaftStand(raft), null);
  const safe = getInitialRaftSpawnPoint(raft);
  assert.equal(safe.y, 0);
  assert(!isPositionOverRaft(raft, safe.x, safe.z, 0));
});
