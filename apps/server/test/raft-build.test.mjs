import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialWorldSnapshot, getConstructGridSize, getRaftSpawnPoint, isPositionOverRaft, getAimedRaftBlock, getAimedRaftBuildTarget, getRaftBuildPlan, getRaftBlockGridOffsetY, migrateWorldSnapshot } from '@drift/shared';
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

const build = (kind,gx,gz,rotation=0,gy) => ({ kind,gx,gz,rotation,gy });
const stack = (itemId,count) => ({itemId,count});
const fresh = () => createInitialWorldSnapshot({ name:'fixture' });

test('only a held hammer builds a deck, atomically consuming four boards across stacks', () => {
  const ship = fresh().constructs[0];
  const player = getRaftSpawnPoint(ship);
  const bag = [stack('plank',3),stack('plank',5),stack('plastic',4),stack('tool_hammer',1),stack('foundation_block',2)];
  const target = build('deck',2,0,3);
  for (const slot of [0,2,4]) assert.equal(applyRaftBuild(ship,bag,slot,player,target),false);
  assert.equal(applyRaftBuild(ship,bag,3,player,build('deck',3,0)),false);
  assert.deepEqual(bag,[stack('plank',3),stack('plank',5),stack('plastic',4),stack('tool_hammer',1),stack('foundation_block',2)]);
  assert.equal(applyRaftBuild(ship,bag,3,player,target),true);
  assert.deepEqual(bag,[null,stack('plank',4),stack('plastic',4),stack('tool_hammer',1),stack('foundation_block',2)]);
  assert.deepEqual(ship.blocks['2,0,0'], {typeId:'foundation',rotation:3,hp:100});
});

test('repair spends one board only if damaged; double-pontoon upgrade preserves single-pontoon saves', () => {
  const save = fresh(), ship = save.constructs[0], player = getRaftSpawnPoint(ship);
  const tile = ship.blocks['0,0,0'];
  const bag = [stack('tool_hammer',1),stack('plank',2),stack('plastic',2)];
  assert.equal(applyRaftBuild(ship,bag,0,player,build('repair',0,0)),false);
  tile.hp = 65;
  assert.equal(applyRaftBuild(ship,bag,0,player,build('repair',0,0)),true);
  assert.equal(tile.hp,100);
  assert.equal(bag[1].count,1);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('upgrade',0,0)),false);
  assert.equal(bag[2].count,2);
  tile.pontoons = 2;
  assert.equal(applyRaftBuild(ship,bag,0,player,build('upgrade',0,0)),true);
  assert.equal(tile.pontoons,3);
  assert.equal(bag[2],null);
  assert.equal(migrateWorldSnapshot(JSON.parse(JSON.stringify(save))).constructs[0].blocks['0,0,0'].pontoons,3);
});

test('finished furniture consumes one held item, rests on a deck, and cannot overlap occupants', () => {
  const ship = fresh().constructs[0];
  const player = {x:1,y:.11,z:1};
  const bag = [stack('crate_block',2),stack('tool_hammer',1),stack('foundation_block',2),stack('plank',1)];
  for (const slot of [1,2,3]) assert.equal(applyRaftBuild(ship,bag,slot,player,build('place',0,0)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',2,0)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',1,1)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',0,0,1)),true);
  assert.deepEqual(bag[0],stack('crate_block',1));
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',0,0)),false);
  const crate = ship.blocks['0,1,0'];
  assert.deepEqual(crate,{typeId:'crate',rotation:1,hp:100,meta:{deckMounted:true}});
  assert.equal(getRaftBlockGridOffsetY(1,1,crate),0);
  assert.equal(getRaftBlockGridOffsetY(1,1,{...crate,meta:undefined}),1);
  const aim = getAimedRaftBlock(ship,{x:0,y:.11,z:0,yaw:0,pitch:-Math.PI/2});
  assert.equal(aim.gy,1);
  crate.hp = 90;
  assert.equal(applyRaftBuild(ship,bag,1,player,build('repair',0,0,0,aim.gy)),true);
  assert.equal(crate.hp,100);
});

test('invalid geometric aim still supplies a preview target', () => {
  const ship = fresh().constructs[0], player = {...getRaftSpawnPoint(ship),yaw:0,pitch:-Math.PI/2};
  const target = getAimedRaftBuildTarget(ship,player,'deck',2);
  assert.ok(target);
  assert.equal(target.rotation,2);
  assert.equal(getRaftBuildPlan(ship,target,player,'tool_hammer'),null);
});
