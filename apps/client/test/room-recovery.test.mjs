import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ROOM_RESUME_GRACE_SEC } from '@drift/shared';

test('a tab keeps only its own resume record across reload, and expired/terminal attempts do not retry', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });
  const path = '/src/net/room-recovery.ts';
  const { readResumeIdentity, storeResumeIdentity, retryRoomResume, RoomResumeHttpError } = await vite.ssrLoadModule(path);
  const descriptor = { userId: 'sailor', roomId: 'room', roomCode: 'A4YB95', worldId: 'w', isHost: true, token: 'x'.repeat(32) };
  storeResumeIdentity(descriptor);
  assert.equal(readResumeIdentity('another-account'), null);
  const afterReload = await vite.ssrLoadModule(path + '?reload');
  assert.deepEqual(afterReload.readResumeIdentity('sailor'), descriptor);
  storeResumeIdentity({ ...descriptor, planned: 'saved' });
  assert.equal(afterReload.readResumeIdentity('sailor').planned, 'saved');
  storeResumeIdentity(null);
  assert.equal(afterReload.readResumeIdentity('sailor'), null);

  for (const status of [401, 404, 410, 426]) {
    let attempts = 0;
    await assert.rejects(
      retryRoomResume({ lostAt: Date.now(), signal: new AbortController().signal, random: () => 0,
        connect: async () => { attempts++; throw new RoomResumeHttpError(status); } }),
      (error) => error.status === status,
    );
    assert.equal(attempts, 1);
  }
  let triedExpired = false;
  await assert.rejects(retryRoomResume({
    lostAt: Date.now() - ROOM_RESUME_GRACE_SEC * 1000 - 1, signal: new AbortController().signal,
    connect: async () => { triedExpired = true; },
  }), (error) => error.status === 410);
  assert.equal(triedExpired, false);
  let retried = 0;
  assert.equal(await retryRoomResume({ lostAt: Date.now(), signal: new AbortController().signal, random: () => 0,
    connect: async () => { if (++retried === 1) throw new RoomResumeHttpError(409); return 'original-room'; },
  }), 'original-room');
  assert.equal(retried, 2);
});
