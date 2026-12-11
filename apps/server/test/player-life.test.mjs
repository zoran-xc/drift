import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { APP_VERSION, ClientMessage, PROTOCOL_VERSION, ServerMessage, WORLD_ROOM_NAME,
  createInitialPlayerSave, createInitialWorldSnapshot, getShipFlagAnchor } from '@drift/shared';

const { Client } = createRequire(new URL('../../client/package.json', import.meta.url))('colyseus.js');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) {
  for (let n = 0; n < 150; n++) {
    const result = await fn();
    if (result) return result;
    await delay(20);
  }
  throw new Error('expected room state did not arrive');
}

test('authoritative real rooms: solo resurrection, multiplayer carry to deck, and stale/dead input blocked', { timeout: 16000 }, async t => {
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const secret = 'isolated-life-flow-regression-secret';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
  });
  t.after(() => server.kill());
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${port}/api/version`)).ok; } catch { return false; } });

  const devResponse = await fetch(`http://127.0.0.1:${port}/api/auth/local-dev`, { method: 'POST', headers: { origin: 'http://127.0.0.1:5173' } });
  assert.equal(devResponse.status, 200);
  const { token: localToken } = await devResponse.json();
  const connection = new Client(`ws://127.0.0.1:${port}`);
  const dev = 'drift-local-developer', friend = 'rescue-crewmate';
  const joinOptions = (id) => ({ token: id === dev ? localToken : jwt.sign({ userId: id, username: id }, secret, { audience: 'drift-email-account', expiresIn: '2m' }), protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION });
  const snapshot = createInitialWorldSnapshot({ name: 'Life cycle', worldSeed: 42 });
  const hostSave = createInitialPlayerSave(dev, 'Local dev');
  hostSave.position = { x: 1, y: .11, z: 1 };
  snapshot.players[dev] = hostSave;
  const partnerSave = createInitialPlayerSave(friend, 'Partner');
  partnerSave.position = { x: .5, y: .11, z: .5 };
  snapshot.players[friend] = partnerSave;
  const host = await connection.create(WORLD_ROOM_NAME, { ...joinOptions(dev), action: 'create', snapshot });
  t.after(() => { try { host.connection.close(); } catch {} });
  let motion, checkpoint;
  host.onMessage(ServerMessage.RAFT_MOTION, value => { motion = value; });
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, value => { checkpoint = value.snapshot; });
  const local = () => host.state.players?.get(dev);
  const action = (room, kind) => room.send(ClientMessage.PLAYER_LIFE, { kind });
  const roomCode = await until(() => host.state.roomCode && local() && host.state.roomCode);

  action(host, 'debug_zero_health');
  await until(() => local().life === 'dead' && local().hp === 0);
  host.send(ClientMessage.INVENTORY_DROP, { slot: 0, count: 1 });
  host.send(ClientMessage.PLAYER_MOVE, { x: 99, y: 1, z: 99, yaw: 0, pitch: 0, posture: 'stand', moving: true, sprinting: false, seq: 1 });
  await delay(110);
  assert.equal(host.state.drops.size, 0);
  assert.ok(local().x < 2 && local().z < 2);
  action(host, 'respawn');
  await until(() => local().life === 'alive' && local().lifeEpoch === 1);
  const flag = getShipFlagAnchor(snapshot.constructs[0]);
  assert.ok(Math.hypot(local().x - flag.x - (motion?.x ?? 0), local().z - flag.z - (motion?.z ?? 0)) < .16);
  assert.equal(local().hp, 100);
  const resurrectedX = local().x;
  host.send(ClientMessage.PLAYER_MOVE, { x: 99, y: 1, z: 99, yaw: 0, pitch: 0, posture: 'stand', moving: true, sprinting: false, seq: 2 });
  await delay(110);
  assert.ok(Math.abs(local().x - resurrectedX) < .18, 'old movement epoch must not rebase the respawn');
  assert.equal(checkpoint.players[dev].inventory[0].count, hostSave.inventory[0].count);

  const guest = await connection.joinById(host.roomId, { ...joinOptions(friend), action: 'join', roomCode });
  t.after(() => { try { guest.connection.close(); } catch {} });
  const partner = () => host.state.players?.get(friend);
  await until(() => partner()?.life === 'alive');
  action(guest, 'debug_zero_health');
  await delay(90);
  assert.equal(partner().hp, 100, 'normal account cannot use local dev-only simulation');
  action(host, 'debug_zero_health');
  await until(() => local().life === 'downed' && local().hp === 0);
  action(host, 'respawn');
  await delay(90);
  assert.equal(local().life, 'downed', 'downed players must wait for assistance while a living crewmate exists');
  action(guest, 'rescue');
  await until(() => local().carriedBy === friend);
  assert.ok(Math.abs(local().y - partner().y - .62) < .08);
  action(guest, 'rescue');
  await until(() => local().life === 'alive' && local().lifeEpoch === 2);
  assert.equal(local().carriedBy, '');
  assert.equal(local().hp, 100);
  assert.ok(Math.abs(local().x - partner().x) < .15);
});
