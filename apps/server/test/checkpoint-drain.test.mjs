import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import jwt from 'jsonwebtoken';
import {
  APP_VERSION, ClientMessage, PROTOCOL_VERSION, ServerMessage, WORLD_ROOM_NAME, createInitialWorldSnapshot,
} from '@drift/shared';

const { Client } = createRequire(new URL('../../client/package.json', import.meta.url))('colyseus.js');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read) {
  for (let i = 0; i < 100; i++) {
    const value = read();
    if (value) return value;
    await delay(15);
  }
  assert.fail('expected room event was not received');
}

test('room drain accepts only a matching host ACK; an offline/unresponsive host is reported unconfirmed', { timeout: 10000 }, async (t) => {
  const secret = 'isolated-checkpoint-integration-test';
  process.env.JWT_SECRET = secret;
  const { WorldRoom } = await import('../dist/rooms/world-room.js');
  const { drainRoomCheckpoints, isRoomDrainActive } = await import('../dist/rooms/checkpoint-drain.js');
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  const server = new Server({ gracefullyShutdown: false, transport: new WebSocketTransport() });
  server.define(WORLD_ROOM_NAME, WorldRoom);
  await server.listen(port, '127.0.0.1');
  t.after(async () => { await server.gracefullyShutdown(false); });

  const client = new Client(`ws://127.0.0.1:${port}`);
  const options = (userId) => ({
    token: jwt.sign({ userId, username: userId }, secret, { audience: 'drift-email-account', expiresIn: '2m' }),
    protocolVersion: PROTOCOL_VERSION,
    clientVersion: APP_VERSION,
  });
  const make = (id) => client.create(WORLD_ROOM_NAME, {
    ...options(id), action: 'create', snapshot: createInitialWorldSnapshot({ name: id }),
  });
  const host = await make('host');
  const silentHost = await make('silent-host');
  const snapshots = [];
  let updated;
  let silentUpdated;
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, payload => snapshots.push(payload));
  host.onMessage(ServerMessage.SERVER_UPDATING, payload => { updated = payload; });
  silentHost.onMessage(ServerMessage.SNAPSHOT_SYNC, () => {});
  silentHost.onMessage(ServerMessage.SERVER_UPDATING, payload => { silentUpdated = payload; });
  await until(() => host.state.roomCode);
  const guest = await client.joinById(host.roomId, {
    ...options('guest'), action: 'join', roomCode: host.state.roomCode,
  });
  guest.onMessage(ServerMessage.SERVER_UPDATING, () => {});

  guest.send(ClientMessage.REQUEST_SNAPSHOT, { requestId: 'not-host' });
  host.send(ClientMessage.REQUEST_SNAPSHOT, { requestId: 'manual-123' });
  const manual = await until(() => snapshots.find(p => p.requestId === 'manual-123'));
  assert.equal(manual.roomGeneration, host.roomId);
  assert.equal(manual.reason, 'manual');
  assert.equal(snapshots.some(p => p.requestId === 'not-host'), false);

  const drain = drainRoomCheckpoints(500);
  assert.equal(isRoomDrainActive(), true);
  assert.equal(drainRoomCheckpoints(), drain);
  const checkpoint = await until(() => snapshots.find(p => p.reason === 'shutdown'));
  const key = { requestId: checkpoint.requestId, roomGeneration: checkpoint.roomGeneration, revision: checkpoint.revision };
  assert.ok(checkpoint.revision > manual.revision);
  guest.send(ClientMessage.ACK_SNAPSHOT, key);
  host.send(ClientMessage.ACK_SNAPSHOT, { ...key, revision: key.revision - 1 });
  await delay(60);
  assert.equal(updated, undefined);
  host.send(ClientMessage.ACK_SNAPSHOT, key);

  assert.deepEqual(await until(() => updated), { reason: 'restart', hostCheckpoint: 'saved' });
  assert.deepEqual(await drain, { saved: 1, unconfirmed: 1 });
  assert.deepEqual(await until(() => silentUpdated), { reason: 'restart', hostCheckpoint: 'unconfirmed' });
});
