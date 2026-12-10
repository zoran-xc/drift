import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OLD_WOOD_DECK, createInitialWorldSnapshot, getConstructGridSize, getRaftSpawnPoint, isPositionOverRaft, getAimedRaftBlock, getAimedRaftBuildTarget, getRaftBuildPlan, getRaftBlockGridOffsetY, migrateWorldSnapshot, getShipCoreAddress, getShipFlagLocal, isShipFlagReservedCell, setRaftBlockSafely } from '@drift/shared';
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
  const target = build('deck_standard',2,0,3);
  for (const slot of [0,2,4]) assert.equal(applyRaftBuild(ship,bag,slot,player,target),false);
  assert.equal(applyRaftBuild(ship,bag,3,player,build('deck',3,0)),false);
  assert.deepEqual(bag,[stack('plank',3),stack('plank',5),stack('plastic',4),stack('tool_hammer',1),stack('foundation_block',2)]);
  assert.equal(applyRaftBuild(ship,bag,3,player,target),true);
  assert.deepEqual(bag,[null,stack('plank',4),stack('plastic',4),stack('tool_hammer',1),stack('foundation_block',2)]);
  assert.deepEqual(ship.blocks['2,0,0'], {typeId:'foundation',rotation:3,hp:100});
});

test('new ships and first hammer option use old wood; two boards do not buy the second deck', () => {
  const freshWorld = fresh();
  const ship = freshWorld.constructs[0];
  assert.deepEqual(Object.values(ship.blocks).map(block => block.typeId), Array(4).fill(OLD_WOOD_DECK));
  const bag = [stack('tool_hammer', 1), stack('plank', 2)];
  const player = getRaftSpawnPoint(ship);
  assert.equal(applyRaftBuild(ship, bag, 0, player, build('deck_standard', 2, 0)), false);
  assert.equal(bag[1].count, 2);
  assert.equal(applyRaftBuild(ship, bag, 0, player, build('deck', 2, 0)), true);
  assert.equal(bag[1], null);
  assert.deepEqual(ship.blocks['2,0,0'], { typeId: OLD_WOOD_DECK, rotation: 0, hp: 100 });
  ship.blocks['1,0,0'].typeId = 'wood_foundation';
  ship.blocks['1,0,1'].typeId = 'foundation';
  assert.deepEqual(migrateWorldSnapshot(freshWorld).constructs[0].blocks, ship.blocks);
});

test('repair spends one board only if damaged; double-pontoon upgrade preserves single-pontoon saves', () => {
  const save = fresh(), ship = save.constructs[0], player = getRaftSpawnPoint(ship);
  const tile = () => ship.blocks['1,0,0'];
  const bag = [stack('tool_hammer',1),stack('plank',2),stack('plastic',2)];
  assert.equal(applyRaftBuild(ship,bag,0,player,build('repair',1,0)),false);
  tile().hp = 65;
  assert.equal(applyRaftBuild(ship,bag,0,player,build('repair',1,0)),true);
  assert.equal(tile().hp,100);
  assert.equal(bag[1].count,1);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('upgrade',1,0)),false);
  assert.equal(bag[2].count,2);
  tile().pontoons = 2;
  assert.equal(applyRaftBuild(ship,bag,0,player,build('upgrade',1,0)),true);
  assert.equal(tile().pontoons,3);
  assert.equal(bag[2],null);
  assert.equal(migrateWorldSnapshot(JSON.parse(JSON.stringify(save))).constructs[0].blocks['1,0,0'].pontoons,3);
});

test('finished furniture consumes one held item, rests on a deck, and cannot overlap occupants', () => {
  const ship = fresh().constructs[0];
  const player = {x:1,y:.11,z:1};
  const bag = [stack('crate_block',2),stack('tool_hammer',1),stack('foundation_block',2),stack('plank',1)];
  for (const slot of [1,2,3]) assert.equal(applyRaftBuild(ship,bag,slot,player,build('place',0,0)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',2,0)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',1,1)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',1,0,1)),true);
  assert.deepEqual(bag[0],stack('crate_block',1));
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',0,0)),false);
  const crate = ship.blocks['1,1,0'];
  assert.deepEqual(crate,{typeId:'crate',rotation:1,hp:100,meta:{deckMounted:true}});
  assert.equal(getRaftBlockGridOffsetY(1,1,crate),0);
  assert.equal(getRaftBlockGridOffsetY(1,1,{...crate,meta:undefined}),1);
  const aim = getAimedRaftBlock(ship,{x:1,y:.11,z:0,yaw:0,pitch:-Math.PI/2});
  assert.equal(aim.gy,1);
  crate.hp = 90;
  assert.equal(applyRaftBuild(ship,bag,1,player,build('repair',1,0,0,aim.gy)),true);
  assert.equal(ship.blocks['1,1,0'].hp,100);
});

test('invalid geometric aim still supplies a preview target', () => {
  const ship = fresh().constructs[0], player = {...getRaftSpawnPoint(ship),yaw:0,pitch:-Math.PI/2};
  const target = getAimedRaftBuildTarget(ship,player,'deck',2);
  assert.ok(target);
  assert.equal(target.rotation,2);
  assert.equal(getRaftBuildPlan(ship,target,player,'tool_hammer'),null);
});

test('deck expansion snaps from the inside seam and keeps exact placement ahead of assistance', () => {
  const ship = fresh().constructs[0];
  ship.yaw = Math.PI / 2;
  ship.origin = { x: 1, y: .2, z: 1 };
  ship.blocks = { '0,0,0': { typeId: OLD_WOOD_DECK, rotation: 0, hp: 100 } };
  const verticallyAt = (localX, localZ) => ({
    x: ship.origin.x + localZ, z: ship.origin.z - localX,
    y: ship.origin.y + .12, pitch: -Math.PI / 2, yaw: 0, eyeHeight: .81,
  });
  for (const kind of ['deck','deck_standard']) {
    const interior = verticallyAt(.19,0);
    const picked = getAimedRaftBuildTarget(ship,interior,kind,3);
    assert.deepEqual(picked,{kind,gx:1,gz:0,rotation:3});
    assert.ok(getRaftBuildPlan(ship,picked,interior,'tool_hammer'));
    assert.deepEqual(getAimedRaftBuildTarget(ship,verticallyAt(0,0),kind),{kind,gx:0,gz:0,rotation:0});
    assert.deepEqual(getAimedRaftBuildTarget(ship,verticallyAt(0,1),kind),{kind,gx:0,gz:1,rotation:0});
    const distant = verticallyAt(0,2);
    assert.equal(getRaftBuildPlan(ship,getAimedRaftBuildTarget(ship,distant,kind),distant,'tool_hammer'),null);
    assert.equal(getAimedRaftBuildTarget(ship,interior,'repair').gx,0);
  }
});

test('flag-bearing core is permanently pinned, invulnerable, and reserves exactly two cells', () => {
  const world = fresh();
  const ship = world.constructs[0];
  const core = getShipCoreAddress(ship);
  assert.deepEqual(core, { gx: 0, gz: 0, flagType: 'pennant' });
  const current = ship.blocks['0,0,0'];
  const crate = { typeId: 'crate', rotation: 0, hp: 100 };
  assert.equal(setRaftBlockSafely(ship, 0, 0, 0, null), false, 'cannot dismantle');
  assert.equal(setRaftBlockSafely(ship, 0, 0, 0, { ...current, hp: 99 }), false, 'cannot damage, even nonlethally');
  assert.equal(setRaftBlockSafely(ship, 0, 0, 0, crate), false, 'cannot swap to something not a deck');
  assert.equal(setRaftBlockSafely(ship, 0, 1, 0, crate), false);
  assert.equal(setRaftBlockSafely(ship, 0, 2, 0, crate), false);
  assert.equal(isShipFlagReservedCell(ship, 0, 3, 0), false);
  assert.equal(isShipFlagReservedCell(ship, 1, 1, 0), false);
  assert.equal(setRaftBlockSafely(ship, 0, 0, 0, { ...current, typeId: 'foundation', rotation: 2 }), true);
  assert.deepEqual(getShipCoreAddress(ship), core);
  assert.deepEqual(getShipFlagLocal(ship), { x: .32, y: .11, z: .32 });
});

test('older saves retain their furniture and remember the migrated core; invalid explicit damage is healed', () => {
  const save = fresh();
  const old = save.constructs[0];
  delete old.shipCore;
  delete old.gridSize;
  old.origin = { x: 12, y: .25, z: -8 };
  old.blocks['0,1,0'] = { typeId: 'crate', rotation: 1, hp: 50, meta: { deckMounted:true } };
  const migrated = migrateWorldSnapshot(save).constructs[0];
  assert.deepEqual(migrated.origin, old.origin);
  assert.deepEqual(migrated.blocks['0,1,0'], old.blocks['0,1,0']);
  assert.deepEqual(migrated.shipCore, { gx: 0, gz: 1, flagType:'pennant' });
  delete migrated.blocks['0,1,0'];
  migrated.blocks['0,0,1'].hp = 3;
  const healed = migrateWorldSnapshot({ ...save, constructs: [migrated] }).constructs[0];
  assert.deepEqual(healed.shipCore, migrated.shipCore);
  assert.equal(healed.blocks['0,0,1'].hp, 100);
  delete healed.blocks['0,0,1'];
  const restored = migrateWorldSnapshot({ ...save, constructs: [healed] }).constructs[0];
  assert.deepEqual(restored.shipCore, healed.shipCore);
  assert.equal(restored.blocks['0,0,1'].typeId, 'foundation');
  assert.equal(restored.blocks['0,0,1'].hp, 100);
});

test('authoritative hammer upgrades and explicitly downgrades the core without changing its address or type', () => {
  const ship = fresh().constructs[0], player = getRaftSpawnPoint(ship);
  const inventory = [stack('tool_hammer',1), stack('plastic',4), stack('crate_block',1)];
  const core = getShipCoreAddress(ship), original = ship.blocks['0,0,0'];
  assert.equal(applyRaftBuild(ship, inventory, 2, player, build('place',0,0)), false);
  assert.equal(inventory[2].count, 1);
  assert.equal(applyRaftBuild(ship, inventory, 0, player, build('upgrade',0,0)), true);
  assert.equal(ship.blocks['0,0,0'].pontoons, 3);
  assert.equal(inventory[1], null);
  const downgrade = { ...build('upgrade',0,0), pontoonTarget: 0 };
  assert.equal(applyRaftBuild(ship, inventory, 2, player, downgrade), false);
  assert.equal(applyRaftBuild(ship, inventory, 0, player, { ...downgrade, gy: 2 }), false);
  assert.equal(applyRaftBuild(ship, inventory, 0, player, downgrade), true);
  assert.deepEqual(ship.blocks['0,0,0'], original);
  assert.deepEqual(getShipCoreAddress(ship), core);
  assert.equal(inventory[1], null, 'not a newly invented refund mechanic');
  assert.equal(applyRaftBuild(ship, inventory, 0, player, downgrade), false);
});
