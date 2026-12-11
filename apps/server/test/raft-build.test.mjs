import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import jwt from 'jsonwebtoken';
import { APP_VERSION, ClientMessage, PROTOCOL_VERSION, ServerMessage, WORLD_ROOM_NAME, createInitialPlayerSave } from '@drift/shared';
import { OLD_WOOD_DECK, createInitialWorldSnapshot, getConstructGridSize, getRaftSpawnPoint, isPositionOverRaft, getAimedRaftBlock, getAimedRaftBuildTarget, getRaftBuildPlan, getRaftBlockMaxHp, getRaftBlockGridOffsetY, migrateWorldSnapshot, getShipCoreAddress, getShipFlagLocal, isShipFlagReservedCell, setRaftBlockSafely, resolveRaftMovement } from '@drift/shared';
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

test('obsolete furniture can still be aimed at and repaired but is no longer placeable', () => {
  const ship = fresh().constructs[0];
  const player = {x:1,y:.11,z:1};
  const bag = [stack('crate_block',2),stack('tool_hammer',1),stack('foundation_block',2),stack('plank',1)];
  for (const slot of [0,1,2,3]) assert.equal(applyRaftBuild(ship,bag,slot,player,build('place',1,0,1)),false);
  const crate = {typeId:'crate',rotation:1,hp:90,meta:{deckMounted:true}};
  ship.blocks['1,1,0'] = crate;
  assert.equal(getRaftBlockGridOffsetY(1,1,crate),0);
  assert.equal(getRaftBlockGridOffsetY(1,1,{...crate,meta:undefined}),1);
  const aim = getAimedRaftBlock(ship,{x:1,y:.11,z:0,yaw:0,pitch:-Math.PI/2});
  assert.equal(aim.gy,1);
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

const door = { ...build('construct', 1, 0, 0, 0), blockId: 'build_door_wood', mirrored: true };
const doorKey = '1,0,0,edge-x';
const onDoor = kind => ({ ...build(kind, 1, 0, 0, 0), key: doorKey });

test('construct uses authoritative recipe, rejects malformed and obstructed targets, and debits only on success', () => {
  const ship = fresh().constructs[0], player = getRaftSpawnPoint(ship);
  const bag = [stack('tool_hammer', 1), stack('plank', 2), stack('plank', 3), stack('nail', 2)];
  const before = structuredClone({ ship, bag });
  for (const invalid of [
    { ...door, gx: '1' }, { ...door, rotation: 4 }, { ...door, gy: 0.5 },
    { ...door, mirrored: 'true' }, { ...door, gx: 10_000 }, { ...door, key: '__proto__' },
    { ...door, key: '1,0,0,wrong-slot' }, { ...door, blockId: 'constructor' },
  ]) assert.equal(applyRaftBuild(ship, bag, 0, player, invalid), false);
  assert.equal(applyRaftBuild(ship, bag, 0, player, door), false, 'fails when only the second cost is missing');
  assert.deepEqual({ ship, bag }, before);
  bag.push(stack('nail', 2));
  assert.equal(applyRaftBuild(ship, bag, 1, player, door), false, 'no hammer');
  assert.equal(applyRaftBuild(ship, bag, 0, player, door, [{ x: 1, y: .12, z: -.5 }]), false, 'another player in the wall');
  assert.equal(applyRaftBuild(ship, bag, 0, player, door), true);
  assert.deepEqual(bag, [stack('tool_hammer', 1), null, stack('plank', 1), null, stack('nail', 1)]);
  const built = ship.blocks[doorKey];
  assert.deepEqual(built, { typeId: door.blockId, rotation: 0, hp: getRaftBlockMaxHp(built), meta: { mirrored: true } });
  assert.equal(applyRaftBuild(ship, bag, 0, player, door), false, 'cannot overwrite');
});

test('toggle ignores the held item, refit preserves saved door state, and patch restores half maximum durability', () => {
  const save = fresh(), ship = save.constructs[0], player = getRaftSpawnPoint(ship);
  const bag = [stack('tool_hammer', 1), stack('plank', 32), stack('nail', 32), stack('palm_leaf', 32), null];
  assert.equal(applyRaftBuild(ship, bag, 0, player, door), true);
  const block = () => ship.blocks[doorKey];
  assert.equal(applyRaftBuild(ship, bag, 4, player, onDoor('toggle')), true, 'works barehanded');
  assert.equal(block().meta.open, true);
  block().meta.note = 'fixture';
  assert.equal(applyRaftBuild(ship, bag, 4, player, onDoor('toggle'), [{ x: 1, y: .12, z: -.5 }]), false,
    'cannot close on a player in the opening');
  assert.equal(block().meta.open, true);
  assert.equal(applyRaftBuild(ship, bag, 1, player, onDoor('toggle')), true, 'works holding a non-tool');
  assert.equal(block().meta.open, undefined);
  assert.equal(applyRaftBuild(ship, bag, 4, player, onDoor('toggle')), true);
  block().hp = getRaftBlockMaxHp(block()) * .25;
  const before = structuredClone({ ship, bag });
  assert.equal(applyRaftBuild(ship, bag, 0, player, { ...onDoor('refit'), blockId: 'build_wall_wood' }), false, 'refit cannot change shape');
  assert.deepEqual({ ship, bag }, before);
  const thatchDoor = 'build_door_thatch';
  const refit = { ...onDoor('refit'), blockId: 'thatch' };
  bag[2] = stack('nail', 2);
  const insufficient = structuredClone({ ship, bag });
  assert.equal(applyRaftBuild(ship, bag, 0, player, refit), false, 'fails atomically when only the third resource is missing');
  assert.deepEqual({ ship, bag }, insufficient);
  bag[2] = stack('nail', 5);
  assert.equal(applyRaftBuild(ship, bag, 0, player, refit), true);
  assert.deepEqual(bag.slice(1, 4), [stack('plank', 26), stack('nail', 2), stack('palm_leaf', 29)]);
  assert.deepEqual(block(), {
    typeId: thatchDoor, rotation: 0, hp: getRaftBlockMaxHp(block()) * .25,
    meta: { mirrored: true, open: true, note: 'fixture' },
  });
  assert.equal(applyRaftBuild(ship, bag, 0, player, onDoor('repair')), true);
  assert.equal(block().hp, getRaftBlockMaxHp(block()) * .75);
  assert.deepEqual(migrateWorldSnapshot(JSON.parse(JSON.stringify(save))).constructs[0].blocks[doorKey], block());
});

test('reinforcement and pontoons are independent; failed reinforcement is atomic and duplicate is free', () => {
  const save = fresh(), ship = save.constructs[0], player = getRaftSpawnPoint(ship);
  const bag = [stack('tool_hammer', 1), stack('scrap', 3), stack('nail', 1)];
  const getTile = () => ship.blocks['1,0,0'];
  getTile().pontoons = 2;
  getTile().hp = 45;
  const target = build('reinforce', 1, 0);
  const before = structuredClone({ ship, bag });
  assert.equal(applyRaftBuild(ship, bag, 0, player, target), false);
  assert.deepEqual({ ship, bag }, before);
  bag.push(stack('nail', 1));
  const baseMaxHp = getRaftBlockMaxHp(getTile());
  assert.equal(applyRaftBuild(ship, bag, 0, player, target), true);
  assert.equal(getTile().pontoons, 2);
  assert.equal(getTile().meta.reinforced, true);
  assert.equal(getRaftBlockMaxHp(getTile()), baseMaxHp * 1.3);
  assert.ok(Math.abs(getTile().hp / getRaftBlockMaxHp(getTile()) - .45) < 1e-9);
  assert.deepEqual(bag, [stack('tool_hammer', 1), null, null, null]);
  bag[1] = stack('scrap', 3);
  bag[2] = stack('nail', 2);
  const reinforced = structuredClone({ ship, bag });
  assert.equal(applyRaftBuild(ship, bag, 0, player, target), false);
  assert.deepEqual({ ship, bag }, reinforced);
  bag[3] = stack('plank', 12);
  assert.equal(applyRaftBuild(ship, bag, 0, player, { ...build('refit', 1, 0), blockId: 'strong' }), true);
  assert.equal(getTile().typeId, 'build_deck_strong');
  assert.equal(getTile().pontoons, 2, 'refit preserves independently installed pontoons');
  assert.equal(getTile().meta.reinforced, true, 'refit preserves reinforcement');
  assert.ok(Math.abs(getTile().hp / getRaftBlockMaxHp(getTile()) - .45) < 1e-9);
  assert.equal(applyRaftBuild(ship, bag, 0, player, build('repair', 1, 0)), true);
  assert.ok(Math.abs(getTile().hp / getRaftBlockMaxHp(getTile()) - .95) < 1e-9,
    'new decks patch by half even at a legacy three-part address');
  assert.deepEqual(migrateWorldSnapshot(JSON.parse(JSON.stringify(save))).constructs[0].blocks['1,0,0'], getTile());
});

test('an actual room broadcasts builds and empty-hand toggles and checkpoints the extended structure', { timeout: 12_000 }, async t => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const secret = 'isolated-construction-test-secret';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => server.kill());
  const waitFor = async (read, message) => {
    for (let i = 0; i < 120; i++) {
      const value = await read();
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail(message);
  };
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; }
  }, 'room server did not start');
  const { Client } = createRequire(new URL('../../client/package.json', import.meta.url))('colyseus.js');
  const client = new Client(`ws://127.0.0.1:${port}`);
  const options = userId => ({
    token: jwt.sign({ userId, username: userId }, secret, { audience: 'drift-email-account', expiresIn: '2m' }),
    protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION,
  });
  const world = fresh(), ship = world.constructs[0];
  const builder = createInitialPlayerSave('builder', 'builder', ship);
  builder.inventory = [stack('tool_hammer', 1), null, stack('plank', 4), stack('nail', 3)];
  world.players.builder = builder;
  const host = await client.create(WORLD_ROOM_NAME, { ...options('builder'), action: 'create', snapshot: world });
  t.after(() => { try { host.connection.close(); } catch {} });
  host.onMessage('*', () => {});
  const roomCode = await waitFor(() => host.state?.roomCode, 'host state did not sync');
  const guest = await client.joinById(host.roomId, { ...options('observer'), action: 'join', roomCode });
  t.after(() => { try { guest.connection.close(); } catch {} });
  guest.onMessage('*', () => {});
  let guestShip, checkpoint, bag;
  guest.onMessage(ServerMessage.RAFT_CONSTRUCT, raft => { guestShip = raft; });
  host.onMessage(ServerMessage.RAFT_CONSTRUCT, () => {});
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, result => { checkpoint = result.snapshot; });
  host.onMessage(ServerMessage.INVENTORY_SYNC, inventory => { bag = inventory.slots; });
  host.send(ClientMessage.BUILD_RAFT_PART, door);
  await waitFor(() => guestShip?.blocks[doorKey]?.typeId === door.blockId
    && checkpoint?.constructs[0].blocks[doorKey]?.meta?.mirrored === true
    && bag?.[2] === null && bag[3] === null, 'door build, inventory, or checkpoint never reached clients');
  host.send(ClientMessage.SELECT_HOTBAR, { slot: 1 });
  await waitFor(() => guest.state.players?.get('builder')?.selectedHotbar === 1, 'hotbar did not switch');
  assert.equal(bag[1], null);
  host.send(ClientMessage.BUILD_RAFT_PART, onDoor('toggle'));
  await waitFor(() => guestShip?.blocks[doorKey]?.meta?.open === true
    && checkpoint?.constructs[0].blocks[doorKey]?.meta?.open === true, 'empty-hand toggle was not broadcast and saved');
  assert.deepEqual(migrateWorldSnapshot(JSON.parse(JSON.stringify(checkpoint))).constructs[0].blocks[doorKey],
    guestShip.blocks[doorKey]);
});

test('furniture freely shares a cell, saves angle/mirror and rejects overlap and unsupported edges', () => {
  const world=fresh(), ship=world.constructs[0];
  for (let x=0;x<4;x++) for (let z=0;z<3;z++) ship.blocks[`${x},0,${z}`]={typeId:OLD_WOOD_DECK,hp:100,rotation:0};
  const player={x:1,y:.11,z:2};
  const bag=[stack('simple_grill',4)];
  const target=(x,z,angle=0)=>({kind:'place',gx:Math.floor(x+.5),gy:1,gz:Math.floor(z+.5),rotation:0,
    placement:{ x,y:.11,z,angle },mirrored:true});
  assert(applyRaftBuild(ship,bag,0,player,target(.66,1)));
  assert.equal(applyRaftBuild(ship,bag,0,player,target(.88,1)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,build('place',1,1)),false);
  assert(applyRaftBuild(ship,bag,0,player,target(1.35,1,.16)));
  assert.equal(applyRaftBuild(ship,bag,0,player,target(1,2.38,.7)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,target(1,1,Infinity)),false);
  assert.equal(applyRaftBuild(ship,bag,0,player,target(1,1,-.3),[{...player,z:1}]),false);
  assert.equal(bag[0].count,2);
  const restored=migrateWorldSnapshot(JSON.parse(JSON.stringify(world))).constructs[0];
  assert.equal(restored.blocks['1,1,1,object-0'].meta.placement.x,.66);
  assert.equal(restored.blocks['1,1,1,object-1'].meta.placement.angle,.16);
  assert.equal(restored.blocks['1,1,1,object-1'].meta.mirrored,true);
  const hit=getAimedRaftBlock(restored, {x:1.42,y:.11,z:2,yaw:0,pitch:-1});
  assert.equal(hit?.key,'1,1,1,object-1');
  const obstructed = resolveRaftMovement(restored, {x:1.35,y:.11,z:1.85}, {x:1.35,y:.11,z:.8},.12);
  assert(obstructed.z > 1.25);
  const beside = resolveRaftMovement(restored, {x:1.95,y:.11,z:1.85}, {x:1.95,y:.11,z:.8},.12);
  assert(Math.abs(beside.z-.8) < 1e-6);
});

test('recover returns a placed facility and its food atomically, without dismantling the raft', () => {
  const ship = fresh().constructs[0];
  const key = '1,1,1,object-0';
  ship.blocks[key] = { typeId: 'simple_grill', rotation: 0, hp: 80,
    meta: { deckMounted: true, placement: { x: 1.3, y: .11, z: 1, angle: .45 }, food: 'raw_beet' } };
  const player = { x: 1.3, y: .11, z: 2, yaw: 0, pitch: -1 };
  const target = getAimedRaftBuildTarget(ship, player, 'recover');
  assert.equal(target?.key, key);
  const full = [null, ...Array.from({ length: 26 }, () => stack('plank', 20))];
  const original = structuredClone({ ship, full });
  assert.equal(applyRaftBuild(ship, full, 0, player, target), false, 'room for the grill but not the food');
  assert.deepEqual({ ship, full }, original);
  const bag = [null, null];
  assert.equal(applyRaftBuild(ship, bag, 0, { ...player, yaw: Math.PI }, target), false);
  assert.equal(applyRaftBuild(ship, bag, 0, { ...player, z: 7 }, target), false);
  assert.equal(applyRaftBuild(ship, bag, 0, player, { ...build('recover', 1, 0), key: '1,0,0' }), false);
  assert.equal(applyRaftBuild(ship, bag, 0, player, target), true);
  assert.deepEqual(bag, [stack('simple_grill', 1), stack('raw_beet', 1)]);
  assert.equal(ship.blocks[key], undefined);
  assert(ship.blocks['1,0,0']);
  assert.equal(applyRaftBuild(ship, bag, 0, player, target), false, 'duplicate does not grant another item');
});
