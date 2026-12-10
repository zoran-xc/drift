import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import {
  APP_VERSION, ClientMessage, PROTOCOL_VERSION, ServerMessage, WORLD_ROOM_NAME, createInitialWorldSnapshot,
} from '@drift/shared';

const { Client } = createRequire(new URL('../../client/package.json', import.meta.url))('colyseus.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(read, label) {
  for (let i = 0; i < 100; i++) {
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
    token: jwt.sign({ userId, username: userId }, secret),
    protocolVersion: PROTOCOL_VERSION,
    clientVersion: APP_VERSION,
  });
  const hostOptions = options('pause-test-host');
  const host = await client.create(WORLD_ROOM_NAME, {
    ...hostOptions,
    action: 'create',
    snapshot: {
      ...createInitialWorldSnapshot({ name: 'Pause regression', worldSeed: 42 }),
      drops: [{
        id: 'paused-stone', itemId: 'stone', count: 1, x: -12, y: 7, z: -12,
        phase: 'air', vx: 0, vy: -1, vz: 0, createdAt: 0, waterImpactAt: 0, waterImpactSpeed: 0,
      }],
    },
  });
  t.after(() => { try { host.connection.close(); } catch {} });
  let latestClock;
  let checkpoint;
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, (payload) => { if (payload.requestId === 'pause-drop') checkpoint = payload.snapshot; });
  host.onMessage(ServerMessage.ROOM_CLOCK, (clock) => { latestClock = clock; });
  const readX = () => host.state.flotsam?.[0]?.x;
  await waitFor(() => typeof readX() === 'number' && host.state.roomCode, 'host state did not sync');
  const initialX = readX();
  await waitFor(() => readX() !== initialX, 'world was not running before pause');

  host.send(ClientMessage.SET_WORLD_PAUSED, true);
  await waitFor(() => latestClock?.pausedAtMs != null, 'host pause was not acknowledged');
  await sleep(110);
  const frozenX = readX();
  const dropY = () => host.state.drops.get('paused-stone')?.y;
  const frozenDropY = dropY();
  assert.ok(frozenDropY < 7 && frozenDropY > 5);
  await sleep(230);
  assert.equal(readX(), frozenX, 'world advanced while paused');
  assert.equal(dropY(), frozenDropY, 'airborne drop advanced while paused');
  host.send(ClientMessage.REQUEST_SNAPSHOT, { requestId: 'pause-drop' });
  await waitFor(() => checkpoint?.drops?.[0]?.id === 'paused-stone', 'paused drop missing from checkpoint');
  assert.equal(checkpoint.drops[0].phase, 'air');
  assert.ok(Math.abs(checkpoint.drops[0].y - frozenDropY) < 1e-6);
  assert.ok(checkpoint.drops[0].vy < -1);

  const guest = await client.joinById(host.roomId, {
    ...options('pause-test-guest'),
    action: 'join',
    roomCode: host.state.roomCode,
  });
  t.after(() => { try { guest.connection.close(); } catch {} });
  await waitFor(() => latestClock?.pausedAtMs === null, 'joining did not release the pause');
  await waitFor(() => readX() !== frozenX, 'resumed world did not advance');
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
