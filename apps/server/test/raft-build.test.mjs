import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorldSnapshot, getConstructGridSize, getRaftSpawnPoint, isPositionOverRaft, migrateWorldSnapshot } from '@drift/shared';
import { applyRaftBuild } from '../dist/systems/raft-build-system.js';

test('new and legacy worlds have distinct grid sizes without moving legacy state', () => {
  const world = createInitialWorldSnapshot({ name: 'fixture' });
  const ship = world.constructs[0];
  assert.equal(getConstructGridSize(ship), 1);
  assert.equal(getRaftSpawnPoint(ship).x, .5);
  assert.equal(isPositionOverRaft(ship, 2, 0, 0), false);
  delete ship.gridSize;
  const legacy = migrateWorldSnapshot(JSON.parse(JSON.stringify(world))).constructs[0];
  assert.equal(getConstructGridSize(legacy), 1.5);
  assert.equal(getRaftSpawnPoint(legacy).x, .75);
  assert.equal(isPositionOverRaft(legacy, 2, 0, 0), true);
});

test('deck needs four boards, pontoon needs two plastic, no charging rejected cells', () => {
  const world = createInitialWorldSnapshot({ name: 'fixture' });
  const ship = world.constructs[0];
  const player = getRaftSpawnPoint(ship);
  const build = (kind,gx,gz,side=0) => ({ kind,gx,gz,side });
  const bag = [{ itemId:'plank', count:3 }, { itemId:'plank', count:5 }, { itemId:'plastic', count:4 }];
  assert.equal(applyRaftBuild(ship, bag, 0, player, build('deck', 3, 0)), false);
  assert.equal(bag[0].count,3);
  assert.equal(applyRaftBuild(ship, bag, 0, player, build('deck', 2, 0)), true);
  assert.equal(bag[0],null);
  assert.equal(bag[1].count,4);
  assert.equal(applyRaftBuild(ship, bag, 2, player, build('pontoon', 3, 0)), false);
  assert.equal(applyRaftBuild(ship, bag, 2, player, build('pontoon', 2, 0)), true);
  assert.equal(applyRaftBuild(ship, bag, 2, player, build('pontoon', 2, 0)), false);
  assert.equal(bag[2].count,2);
  assert.equal(applyRaftBuild(ship, bag, 2, player, build('pontoon', 2, 0, 1)), true);
  assert.equal(bag[2],null);
  const saved=migrateWorldSnapshot(JSON.parse(JSON.stringify(world)));
  assert.equal(saved.constructs[0].blocks['2,0,0'].pontoons,3);
});
