import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import {
  APP_VERSION, ClientMessage, PROTOCOL_VERSION, ROOM_HOST_RECONNECTING, ROOM_RESUME_TICKET, ServerMessage,
  WORLD_ROOM_NAME, createInitialWorldSnapshot,
} from '@drift/shared';
import { WorldRoom } from '../dist/rooms/world-room.js';

const { Client } = createRequire(new URL('../../client/package.json', import.meta.url))('colyseus.js');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(read, label) {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await delay(30);
  }
  throw new Error(label);
}

test('same-room host/guest recovery requires the same account, preserves state, and rejects intentional departures', { timeout: 20_000 }, async (t) => {
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  const secret = 'isolated-recovery-test-secret';
  const server = spawn(process.execPath, ['dist/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'development', DRIFT_LOCAL_DEV_LOGIN: '1', JWT_SECRET: secret, DATABASE_URL: '' },
    stdio: 'ignore',
  });
  t.after(() => { server.kill(); });
  const url = `http://127.0.0.1:${port}`;
  const ws = `ws://127.0.0.1:${port}`;
  await waitFor(async () => {
    try { return (await fetch(url + '/api/version')).ok; } catch { return false; }
  }, 'local recovery socket server did not start');

  const hostId = 'recovery-host';
  const guestId = 'recovery-guest';
  const jwtFor = (userId) => jwt.sign({ userId, username: userId }, secret, { audience: 'drift-email-account', expiresIn: '2m' });
  const version = { protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION };
  const options = (userId) => ({ ...version, token: jwtFor(userId) });
  const client = new Client(ws);
  const snapshot = createInitialWorldSnapshot({ name: 'Reconnect regression', worldSeed: 42 });
  const host = await client.create(WORLD_ROOM_NAME, { ...options(hostId), action: 'create', snapshot });
  t.after(() => { try { host.connection.close(); } catch {} });
  let hostTicket;
  host.onMessage(ROOM_RESUME_TICKET, (ticket) => { hostTicket = ticket; });
  const roomCode = await waitFor(() => host.state?.roomCode, 'host state did not sync');
  const roomId = host.roomId;
  await assert.rejects(client.create(WORLD_ROOM_NAME, { ...options(hostId), action: 'create', snapshot }),
    (error) => error.code === 409);
  const join = (userId) => client.joinById(roomId, { ...options(userId), action: 'join', roomCode });
  const guest = await join(guestId);
  t.after(() => { try { guest.connection.close(); } catch {} });
  let guestTicket;
  guest.onMessage(ROOM_RESUME_TICKET, (ticket) => { guestTicket = ticket; });
  let hostStatus;
  let clock;
  guest.onMessage(ROOM_HOST_RECONNECTING, ({ until }) => { hostStatus = until; });
  guest.onMessage(ServerMessage.ROOM_CLOCK, (state) => { clock = state; });

  await waitFor(() => hostTicket, 'host did not receive an app resume ticket');
  assert.match(hostTicket, /^[A-Za-z0-9_-]{32}$/);
  let sharedRaft, savedRaft, bag, dip, surfaceMotion;
  guest.onMessage(ServerMessage.RAFT_CONSTRUCT, raft => { sharedRaft = raft; });
  guest.onMessage(ServerMessage.RAFT_MOTION, motion => {
    if (motion.heave < 0 && !dip) dip = motion;
    surfaceMotion = motion;
  });
  host.onMessage(ServerMessage.RAFT_MOTION, () => {});
  host.onMessage(ServerMessage.RAFT_CONSTRUCT, () => {});
  host.onMessage(ServerMessage.INVENTORY_SYNC, inventory => { bag = inventory.slots; });
  host.onMessage(ServerMessage.SNAPSHOT_SYNC, current => { savedRaft = current.snapshot.constructs[0]; });
  host.send(ClientMessage.CRAFT_RECIPE, { recipeId: 'tool_hammer' });
  const hammerSlot = await waitFor(() => {
    const index = bag?.findIndex(item => item?.itemId === 'tool_hammer');
    return index !== undefined && index >= 0 ? {index} : null;
  }, 'crafted hammer did not reach the host');
  host.send(ClientMessage.INVENTORY_MOVE, { fromSlot: hammerSlot.index, toSlot: 3 });
  host.send(ClientMessage.SELECT_HOTBAR, { slot: 3 });
  host.send(ClientMessage.BUILD_RAFT_PART, { kind:'upgrade',gx:0,gz:0,rotation:0 });
  await waitFor(() => sharedRaft?.blocks['0,0,0'].pontoons === 3 &&
    savedRaft?.blocks['0,0,0'].pontoons === 3 && bag?.[1]?.count === 4, 'pontoon state did not reach guest and host snapshot');
  const beforeDip = await waitFor(() => surfaceMotion, 'raft motion did not reach the guest');
  host.send(ClientMessage.PLAYER_MOVE, { x:.5,y:.32,z:.5,yaw:0,pitch:0,posture:'jump',moving:false,sprinting:false,seq:1 });
  await waitFor(() => dip, 'jump reaction did not reach guest');
  assert.ok(Math.hypot(dip.x - beforeDip.x, dip.z - beforeDip.z) < .15,
    "jump reaction must not displace the raft beyond ordinary drift");
  host.send(ClientMessage.PLAYER_MOVE, { x:.5,y:.11,z:.5,yaw:0,pitch:0,posture:'stand',moving:false,sprinting:false,seq:2 });

  const reserve = (id, token, versionOverride = version) => fetch(`${url}/api/rooms/${roomId}/resume`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(id ? { Authorization: 'Bearer ' + jwtFor(id) } : {}) },
    body: JSON.stringify({ ...versionOverride, token }),
  });
  assert.equal((await reserve(hostId, hostTicket)).status, 409);
  host.send(ClientMessage.SELECT_HOTBAR, { slot: 3 });
  await waitFor(() => guest.state.players?.get(hostId)?.selectedHotbar === 3, 'authoritative host hotbar was not updated');
  host.connection.close();
  await waitFor(() => hostStatus > Date.now() && clock?.pausedAtMs != null, 'host disconnect did not freeze the guest world');
  await delay(100);
  const x = guest.state.flotsam[0].x;
  await delay(200);
  assert.equal(guest.state.flotsam[0].x, x, 'simulation changed with the host disconnected');
  await assert.rejects(join('new-guest'), (error) => error.code === 503);
  assert.equal((await reserve(null, hostTicket)).status, 401);
  assert.equal((await reserve(guestId, hostTicket)).status, 410);
  assert.equal((await reserve(hostId, hostTicket, { ...version, protocolVersion: -1 })).status, 426);
  await assert.rejects(client.reconnect(host.reconnectionToken), (error) => error.code === 403);

  const seat = await reserve(hostId, hostTicket);
  assert.equal(seat.status, 200);
  // A fresh Client is equivalent to a reloaded tab for the wire flow.
  const resumedHost = await new Client(ws).consumeSeatReservation(await seat.json());
  t.after(() => { try { resumedHost.connection.close(); } catch {} });
  let currentHostTicket;
  resumedHost.onMessage(ROOM_RESUME_TICKET, (ticket) => { currentHostTicket = ticket; });
  assert.equal(resumedHost.roomId, roomId);
  assert.equal(resumedHost.sessionId, host.sessionId);
  assert.notEqual(resumedHost.reconnectionToken, host.reconnectionToken);
  await waitFor(() => hostStatus === null && clock?.pausedAtMs === null, 'host resume did not unfreeze');
  await waitFor(() => guest.state.flotsam[0].x !== x, 'simulation did not restart after host resume');
  const hostState = await waitFor(() => resumedHost.state?.players?.get(hostId), 'host state did not restore');
  assert.equal(hostState.selectedHotbar, 3);
  assert.equal((await reserve(hostId, hostTicket)).status, 410, 'used token was not rotated');

  await waitFor(() => guestTicket, 'guest did not receive an app resume ticket');
  guest.connection.close();
  const guestSeat = await waitFor(async () => {
    const result = await reserve(guestId, guestTicket);
    return result.ok ? result : null;
  }, 'guest seat did not become available');
  const resumedGuest = await new Client(ws).consumeSeatReservation(await guestSeat.json());
  assert.equal(resumedGuest.roomId, roomId);
  assert.equal(resumedGuest.sessionId, guest.sessionId);
  let oldGuestTicket;
  resumedGuest.onMessage(ROOM_RESUME_TICKET, (ticket) => { oldGuestTicket = ticket; });
  await waitFor(() => oldGuestTicket, 'resumed guest ticket did not arrive');
  assert.notEqual(oldGuestTicket, guestTicket);
  await resumedGuest.leave(true);
  assert.equal((await reserve(guestId, oldGuestTicket)).status, 410, 'manual leave reserved a guest seat');

  await waitFor(() => currentHostTicket, 'resumed host ticket did not arrive');
  assert.notEqual(currentHostTicket, hostTicket);
  await resumedHost.leave(true);
  await waitFor(async () => (await reserve(hostId, currentHostTicket)).status === 404, 'manual host close did not dispose the room');
});

test('an expired host seat is never authorized, and expiry finalizes its old room', async () => {
  const host = { sessionId: 'session', _reconnectionToken: 'x'.repeat(32) };
  let resolveWait;
  let disconnected = false;
  let removedPlayer = false;
  const room = Object.assign(Object.create(WorldRoom.prototype), {
    state: { hostUserId: 'host', roomCode: 'fake', players: { get: () => undefined, delete: () => { removedPlayer = true; } } },
    worldClock: { pausedAtMs: null },
    sessionToUser: new Map([['session', { userId: 'host', username: 'Host' }]]),
    userToClient: new Map([['host', host]]),
    lastFoodAt: new Map(), lastMove: new Map(), lastRaftImpact: new Map(), disconnected: new Map(), closingRoom: false,
    resumeTickets: new Map([['host', host._reconnectionToken]]),
    changeWorldPause: () => {}, broadcast: () => {}, trySendSnapshot: () => {}, broadcastSystemMessage: () => {},
    allowReconnection: () => new Promise((_, reject) => { resolveWait = reject; }),
    disconnect: async () => { disconnected = true; },
  });
  const pending = room.onLeave(host, false);
  room.disconnected.get('host').until = Date.now() - 1;
  assert.equal(room.reserveAuthenticatedResume('host', host._reconnectionToken), null);
  resolveWait(new Error('deadline'));
  await pending;
  assert.equal(disconnected, true);
  assert.equal(removedPlayer, true);
});
