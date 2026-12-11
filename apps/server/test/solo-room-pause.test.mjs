import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import {
  APP_VERSION, ClientMessage, PROTOCOL_VERSION, ServerMessage, WORLD_ROOM_NAME, WORLD_DROP_HALF_HEIGHT, FLOTSAM_SEEDS, FLOTSAM_SPAWN_CONFIG, getFlotsamSpawnZone, createInitialPlayerSave, STARTER_FLOTSAM_PENDING, getFlotsamPickupId, getShipFlagAnchor, sampleOceanCurrent, getRaftSpawnPoint, getInitialRaftSpawnPoint, createInitialWorldSnapshot, getOceanDay, getOceanTimeSec, getRoomTimeMs,
} from '@drift/shared';

const { Client } = createRequire(new URL('../../client/package.json', import.meta.url))('colyseus.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(read, label, rounds = 100) {
  for (let i = 0; i < rounds; i++) {
    const value = await read();
    if (value) return value;
    await sleep(30);
  }
  throw new Error(label);
}

test('the sole host freezes the server tick; a guest joins and resumes it for everyone', { timeout: 16000 }, async (t) => {
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  const secret = 'isolated-room-pause-test-secret';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => { server.kill(); });
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; }
  }, 'local socket server never started');

  const client = new Client(`ws://127.0.0.1:${port}`);
  const options = (userId) => ({
    token: jwt.sign({ userId, username: userId }, secret, { audience: 'drift-email-account', expiresIn: '2m' }),
    protocolVersion: PROTOCOL_VERSION,
    clientVersion: APP_VERSION,
  });
  const hostOptions = options('pause-test-host');
  const snapshot = createInitialWorldSnapshot({ name: 'Pause regression', worldSeed: 42 });
  const deckSpawn = getRaftSpawnPoint(snapshot.constructs[0]);
  const host = await client.create(WORLD_ROOM_NAME, {
    ...hostOptions,
    action: 'create',
    snapshot: {
      ...snapshot,
      flotsam: FLOTSAM_SEEDS.map(({ x, z }) => ({ x, z, vx: 0, vz: 0 })),
      drops: [{
        id: 'paused-hammer', itemId: 'tool_hammer', count: 1, x: -12, y: 7, z: -12,
        phase: 'air', vx: 0, vy: -1, vz: 0, createdAt: 0, waterImpactAt: 0, waterImpactSpeed: 0,
      }, {
        id: 'floating-plank', itemId: 'plank', count: 1, x: -2.5, y: 0, z: -0.5,
        phase: 'floating', vx: 0, vy: 0, vz: 0, createdAt: 0, waterImpactAt: 0, waterImpactSpeed: 0,
      }, {
        id: 'deck-plank', itemId: 'plank', count: 1, x: deckSpawn.x, y: deckSpawn.y + WORLD_DROP_HALF_HEIGHT, z: deckSpawn.z,
        phase: 'raft', vx: 0, vy: 0, vz: 0, createdAt: 0, waterImpactAt: 0, waterImpactSpeed: 0,
      }],
    },
  });
  t.after(() => { try { host.connection.close(); } catch {} });
  let latestClock;
  let lastMotion;
  host.onMessage(ServerMessage.RAFT_MOTION, (motion) => { lastMotion = motion; });
  let checkpoint;
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, (payload) => { if (payload.requestId === 'pause-drop') checkpoint = payload.snapshot; });
  host.onMessage(ServerMessage.ROOM_CLOCK, (clock) => { latestClock = clock; });
  const readX = () => host.state.flotsam?.[0]?.x;
  await waitFor(() => typeof readX() === 'number' && host.state.roomCode, 'host state did not sync');
  const initialX = readX();
  const plank = host.state.drops.get('floating-plank');
  const initialPlank = { x: plank.x, z: plank.z };
  const water = sampleOceanCurrent(42, initialPlank.x, initialPlank.z);
  await waitFor(() => readX() !== initialX, 'world was not running before pause');

  await waitFor(() => lastMotion && Math.hypot(lastMotion.x, lastMotion.z) > 0.001, 'unsailed raft never drifted');
  host.send(ClientMessage.SET_WORLD_PAUSED, true);
  await waitFor(() => latestClock?.pausedAtMs != null, 'host pause was not acknowledged');
  const startingHour = getOceanDay(getOceanTimeSec(getRoomTimeMs(latestClock, Date.now())),
    snapshot.worldSeed, latestClock.dayOffsetSec) * 24;
  assert.ok(startingHour >= 9 && startingHour < 9.1, `new room opened at ${startingHour}h`);
  await sleep(110);
  const frozenX = readX();
  const frozenRaft = lastMotion;
  const frozenPlank = { x: plank.x, z: plank.z };
  assert.ok((frozenPlank.x - initialPlank.x) * water.x + (frozenPlank.z - initialPlank.z) * water.z > 0);
  const onDeck = host.state.drops.get('deck-plank');
  assert.equal(onDeck.phase, 'raft');
  assert.ok(Math.abs(onDeck.x - frozenRaft.x - deckSpawn.x) < 0.001);
  assert.ok(Math.abs(onDeck.z - frozenRaft.z - deckSpawn.z) < 0.001);
  const rider = host.state.players.get('pause-test-host');
  const actualStart = getInitialRaftSpawnPoint(snapshot.constructs[0]);
  assert.ok(Math.abs(rider.x - frozenRaft.x - actualStart.x) < 0.001);
  assert.ok(Math.abs(rider.z - frozenRaft.z - actualStart.z) < 0.001);
  const dropY = () => host.state.drops.get('paused-hammer')?.y;
  const frozenDropY = dropY();
  assert.ok(frozenDropY < 7 && frozenDropY > 5);
  await sleep(230);
  assert.equal(readX(), frozenX, 'world advanced while paused');
  assert.deepEqual(lastMotion, frozenRaft);
  assert.deepEqual({ x: plank.x, z: plank.z }, frozenPlank);
  assert.equal(dropY(), frozenDropY, 'airborne drop advanced while paused');
  host.send(ClientMessage.REQUEST_SNAPSHOT, { requestId: 'pause-drop' });
  await waitFor(() => checkpoint?.drops?.[0]?.id === 'paused-hammer', 'paused drop missing from checkpoint');
  assert.equal(checkpoint.drops[0].phase, 'air');
  assert.ok(Math.abs(checkpoint.drops[0].y - frozenDropY) < 1e-6);
  assert.ok(checkpoint.drops[0].vy < -1);
  assert.ok(Math.abs(checkpoint.constructs[0].origin.x - frozenRaft.x) < 0.001);
  assert.ok(Math.abs(checkpoint.constructs[0].origin.z - frozenRaft.z) < 0.001);
  assert.ok(Math.hypot(checkpoint.constructs[0].driftVelocity.vx, checkpoint.constructs[0].driftVelocity.vz) > 0);
  assert.ok(Math.abs(checkpoint.flotsam[0].x - frozenX) < 1e-6);
  assert.equal(checkpoint.drops.find((drop) => drop.id === 'floating-plank').x, frozenPlank.x);

  const guest = await client.joinById(host.roomId, {
    ...options('pause-test-guest'),
    action: 'join',
    roomCode: host.state.roomCode,
  });
  t.after(() => { try { guest.connection.close(); } catch {} });
  await waitFor(() => latestClock?.pausedAtMs === null, 'joining did not release the pause');
  let guestMotion;
  guest.onMessage(ServerMessage.RAFT_MOTION, (motion) => { guestMotion = motion; });
  await waitFor(() => readX() !== frozenX, 'resumed world did not advance');
  await waitFor(() => guestMotion && (guestMotion.x !== frozenRaft.x || guestMotion.z !== frozenRaft.z),
    'guest did not receive drifting raft');
  host.send(ClientMessage.PICKUP_DROP, { dropId: 'floating-plank' });
  await waitFor(() => !host.state.drops.has('floating-plank'), 'moving floating drop could not be picked up');
  await waitFor(() => dropY() < frozenDropY, 'airborne drop did not resume');
  host.send(ClientMessage.INVENTORY_DROP, { slot: 0, count: 1 });
  const liveRelease = await waitFor(() => [...host.state.drops.values()].find((drop) =>
    drop.itemId === 'plank' && drop.phase === 'air'), 'inventory release did not spawn airborne');
  assert.ok(liveRelease.y > 0.8 && liveRelease.waterImpactAt === 0);
  await waitFor(() => liveRelease.phase !== 'air', 'released inventory item never contacted a surface');

  guest.send(ClientMessage.SET_WORLD_PAUSED, true);
  host.send(ClientMessage.SET_WORLD_PAUSED, true);
  await sleep(230);
  assert.equal(latestClock.pausedAtMs, null, 'a multiplayer room was paused');
});

test('two live clients receive gradual flotsam near both independent player anchors', { timeout: 16000 }, async t => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const secret = 'isolated-flotsam-regression-test-secret';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => server.kill());
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; }
  }, 'local game server never started');
  const client = new Client(`ws://127.0.0.1:${port}`);
  const options = (name) => ({
    token: jwt.sign({ userId: name, username: name }, secret, { audience: 'drift-email-account', expiresIn: '2m' }),
    protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION,
  });
  const snapshot = createInitialWorldSnapshot({ name: 'Distributed spawn integration', worldSeed: 42 });
  snapshot.worldFlags = {}; // Existing world: no starter injection, wait for normal unseen dwell.
  const guestSave = createInitialPlayerSave('remote', 'remote');
  guestSave.position = { x: 540, y: 5, z: 0 };
  snapshot.players.remote = guestSave;
  snapshot.drops = [{
    id: 'manual-far-plank', itemId: 'plank', count: 1, x: -500, y: 0, z: -500,
    phase: 'floating', vx: 0, vy: 0, vz: 0, createdAt: 0, waterImpactAt: 0, waterImpactSpeed: 0,
  }];
  const host = await client.create(WORLD_ROOM_NAME, { ...options('host'), action: 'create', snapshot });
  t.after(() => { try { host.connection.close(); } catch {} });
  await waitFor(() => host.state?.roomCode, 'host has no room code');
  const guest = await client.joinById(host.roomId, { ...options('remote'), action: 'join', roomCode: host.state.roomCode });
  t.after(() => { try { guest.connection.close(); } catch {} });
  await waitFor(() => guest.state?.players?.get('remote')?.x === 540, 'guest did not restore at a distinct anchor');
  const active = () => Array.from(guest.state.flotsam).filter(slot => slot.active);
  await waitFor(() => active().length > 0, 'first budgeted spawn did not arrive', 340);
  assert.equal(active().length, 1, 'initial room did not burst all lifetime slots at once');
  await waitFor(() => active().some(body => body.x < 225) && active().some(body => body.x > 315), 'distinct player anchors did not both generate', 200);
  const ctx = { ships: snapshot.constructs, observers: Array.from(guest.state.players.values()) };
  assert.ok(active().every(body => getFlotsamSpawnZone(body, ctx) === 'candidate'));
  assert.equal(guest.state.flotsam.length, FLOTSAM_SPAWN_CONFIG.roomCap);
  assert.ok(host.state.drops.has('manual-far-plank'), 'natural recycle must not affect manual drops');
  for (let i = 0; i < 2; i++) {
    assert.equal(guest.state.flotsam[i].generation, 1);
    await waitFor(() => host.state.flotsam[i]?.active, 'host did not get the synchronized natural body');
  }
});

test('new room synchronizes nearby starter debris once, and reopening a checkpoint does not restock it', { timeout: 11000 }, async t => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const secret = 'isolated-starter-flotsam-test-secret';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => server.kill());
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; }
  }, 'local game server never started');
  const connection = new Client(`ws://127.0.0.1:${port}`);
  const identity = 'starter-collector';
  const options = { token: jwt.sign({ userId: identity, username: identity }, secret, { audience: 'drift-email-account', expiresIn: '2m' }),
    protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION, action: 'create' };
  const snapshot = createInitialWorldSnapshot({ name: 'Initial flotsam', worldSeed: 42 });
  const player = createInitialPlayerSave(identity, identity);
  const flag = getShipFlagAnchor(snapshot.constructs[0]);
  player.position = flag;
  snapshot.players[identity] = player;
  const host = await connection.create(WORLD_ROOM_NAME, { ...options, snapshot });
  t.after(() => { try { host.connection.close(); } catch {} });
  const entries = await waitFor(() => host.state?.players?.has(identity) && host.state.flotsam?.length &&
    Array.from(host.state.flotsam).filter(body => body.active), 'starting state not replicated');
  assert.ok(entries.length > 0 && entries.length <= FLOTSAM_SPAWN_CONFIG.starterCount);
  assert.ok(entries.every(body => !body.emerging && Math.hypot(body.x - flag.x, body.z - flag.z) < 60));
  const slot = host.state.flotsam[0];
  assert.ok(Math.hypot(slot.x - flag.x, slot.z - flag.z) < 4.8);
  host.send(ClientMessage.PICKUP_DROP, { dropId: getFlotsamPickupId(0, slot.generation) });
  await waitFor(() => !slot.active, 'starter not picked up');
  let saved;
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, msg => { if (msg.requestId === 'starter-checkpoint') saved = msg.snapshot; });
  host.send(ClientMessage.REQUEST_SNAPSHOT, { requestId: 'starter-checkpoint' });
  await waitFor(() => saved?.flotsam?.length, 'starter checkpoint not captured');
  assert.equal(saved.worldFlags[STARTER_FLOTSAM_PENDING], false);
  assert.equal(saved.flotsam[0].active, false);
  assert.equal(saved.flotsam[0].passingShipId, undefined);
  assert.equal(saved.flotsam[1].passingShipId, snapshot.constructs[0].id);
  assert.ok(Number.isFinite(saved.seasonEpochSec));
  assert.ok(saved.nextFlotsamEmergenceAt > saved.worldTimeMs);
  await host.leave(true);
  const reopened = await connection.create(WORLD_ROOM_NAME, { ...options, snapshot: saved });
  t.after(() => { try { reopened.connection.close(); } catch {} });
  const restored = await waitFor(() => reopened.state?.players?.has(identity) && reopened.state.flotsam?.[0], 'reopened world not ready');
  assert.equal(restored.active, false);
  assert.equal(restored.generation, saved.flotsam[0].generation);
  assert.equal(Array.from(reopened.state.flotsam).filter(body => body.active).length, entries.length - 1);
});

test('authoritative survival replicates to a real client, pauses, then respawns on the raft', { timeout: 15000 }, async t => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const secret = 'isolated-room-survival-fixture';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => server.kill());
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; }
  }, 'test server never started');
  const id = 'survival-room-host';
  const snapshot = createInitialWorldSnapshot({ name: 'Survival room fixture', worldSeed: 42 });
  snapshot.players[id] = { ...createInitialPlayerSave(id, id), position: { x: 10, y: -6, z: 12 }, hp: 2,
    hunger: 0, thirst: 0, oxygen: 2 };
  const host = await new Client(`ws://127.0.0.1:${port}`).create(WORLD_ROOM_NAME, {
    token: jwt.sign({ userId: id, username: id }, secret, { audience: 'drift-email-account', expiresIn: '2m' }), action: 'create',
    protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION, snapshot,
  });
  t.after(() => { try { host.connection.close(); } catch {} });
  let clock, checkpoint;
  host.onMessage(ServerMessage.ROOM_CLOCK, msg => { clock = msg; });
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, msg => { if (msg.requestId === 'survival-restore') checkpoint = msg.snapshot; });
  host.onMessage(ServerMessage.RAFT_MOTION, () => {});
  const player = await waitFor(() => host.state.players?.get(id), 'missing player state');
  assert.equal(player.hunger, 0);
  assert.equal(player.thirst, 0);
  await waitFor(() => player.oxygen < 2, 'oxygen did not drain');
  host.send(ClientMessage.SET_WORLD_PAUSED, true);
  await waitFor(() => clock?.pausedAtMs != null, 'pause not acknowledged');
  const frozen = [player.hp, player.oxygen];
  await sleep(450);
  assert.deepEqual([player.hp, player.oxygen], frozen);
  host.send(ClientMessage.SET_WORLD_PAUSED, false);
  await waitFor(() => player.life === 'dead', 'survival damage did not cause death');
  host.send(ClientMessage.PLAYER_LIFE, { kind: 'respawn' });
  await waitFor(() => player.life === 'alive' && player.lifeEpoch === 1, 'respawn did not reset life');
  assert.ok(player.hp === 60 && player.hunger > 49 && player.thirst > 49 && player.oxygen === 100);
  host.send(ClientMessage.REQUEST_SNAPSHOT, { requestId: 'survival-restore' });
  await waitFor(() => checkpoint?.players[id], 'no survival checkpoint');
  assert.ok(checkpoint.players[id].hunger > 49 && checkpoint.players[id].thirst > 49);
  assert.equal(checkpoint.players[id].oxygen, 100);
});

test('eating the held potato or beet updates the real room and host save exactly once', { timeout: 12000 }, async t => {
  const listener = createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const secret = 'isolated-room-food-fixture';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => server.kill());
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; }
  }, 'test server never started');
  const id = 'food-room-host';
  const snapshot = createInitialWorldSnapshot({ name: '[TEST] Food handling', worldSeed: 42 });
  const save = createInitialPlayerSave(id, id, snapshot.constructs[0]);
  snapshot.players[id] = { ...save, mode: 'creative', hunger: 87, thirst: 64 };
  save.inventory[0] = { itemId: 'raw_potato', count: 1 };
  save.inventory[1] = { itemId: 'raw_beet', count: 2 };
  const host = await new Client(`ws://127.0.0.1:${port}`).create(WORLD_ROOM_NAME, {
    token: jwt.sign({ userId: id, username: id }, secret, { audience: 'drift-email-account', expiresIn: '2m' }), action: 'create',
    protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION, snapshot,
  });
  t.after(() => { try { host.connection.close(); } catch {} });
  let latestInventory, checkpoint;
  host.onMessage(ServerMessage.INVENTORY_SYNC, payload => { latestInventory = payload.slots; });
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, msg => { if (msg.requestId) checkpoint = msg; });
  host.onMessage(ServerMessage.RAFT_MOTION, () => {});
  const readSave = async requestId => {
    host.send(ClientMessage.REQUEST_SNAPSHOT, { requestId });
    return waitFor(() => checkpoint?.requestId === requestId && checkpoint.snapshot.players[id], `no checkpoint: ${requestId}`);
  };
  const player = await waitFor(() => host.state.players?.get(id), 'missing player state');
  host.send(ClientMessage.EAT_HELD_ITEM, 'raw_beet'); // Not selected.
  host.send(ClientMessage.SELECT_HOTBAR, { slot: 2 });
  host.send(ClientMessage.EAT_HELD_ITEM, 'palm_leaf'); // Selected, not food.
  assert.equal((await readSave('reject')).hunger, 87);
  host.send(ClientMessage.SELECT_HOTBAR, { slot: 0 });
  host.send(ClientMessage.EAT_HELD_ITEM, 'raw_potato');
  await waitFor(() => player.hunger === 97 && latestInventory?.[0] === null, 'potato did not consume');
  host.send(ClientMessage.SELECT_HOTBAR, { slot: 1 });
  await sleep(850); // Allow the previous bite's anti-double-click window to elapse.
  host.send(ClientMessage.EAT_HELD_ITEM, 'raw_beet');
  host.send(ClientMessage.EAT_HELD_ITEM, 'raw_beet'); // Same input burst must not eat the second beet.
  await waitFor(() => player.hunger === 100 && latestInventory?.[1]?.count === 1, 'beet did not consume');
  assert.equal(player.thirst, 66);
  const stored = await readSave('food-complete');
  assert.equal(stored.hunger, 100);
  assert.equal(stored.thirst, 66);
  assert.equal(stored.inventory[0], null);
  assert.deepEqual(stored.inventory[1], { itemId: 'raw_beet', count: 1 });
  assert.deepEqual(stored.inventory[2], { itemId: 'palm_leaf', count: 8 });
});
