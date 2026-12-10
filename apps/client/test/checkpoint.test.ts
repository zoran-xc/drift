import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialWorldSnapshot, type SnapshotSyncPayload } from '@drift/shared';
import { RoomCheckpoints } from '../src/net/checkpoint.js';

function snapshot(roomGeneration: string, revision: number, requestId?: string): SnapshotSyncPayload {
  return {
    reason: requestId ? 'manual' : 'interval',
    roomGeneration, revision, requestId,
    snapshot: createInitialWorldSnapshot({ name: String(revision) }),
  };
}

const ignore = () => {};
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { resolve, promise };
}

test('manual success and ACK wait for the matching transaction; stale and foreign revisions are ignored', async () => {
  const gate = deferred();
  let requestId = '';
  let completed = false;
  const writes: string[] = [];
  const acknowledgements: number[] = [];
  const checkpoints = new RoomCheckpoints('room-a', async (data) => {
    writes.push(data.name);
    if (data.name === '2') await gate.promise;
  }, null);

  const result = checkpoints.request((id) => { requestId = id; }).then((value) => {
    completed = true;
    return value;
  });
  await checkpoints.accept(snapshot('room-z', 500, requestId), ignore, ignore, assert.fail);
  await checkpoints.accept(snapshot('room-a', 1), ignore, ignore, assert.fail);
  assert.equal(completed, false);
  const writing = checkpoints.accept(snapshot('room-a', 2, requestId), ignore, (key) => {
    acknowledgements.push(key.revision);
  }, assert.fail);
  await Promise.resolve();
  assert.equal(completed, false);
  assert.deepEqual(acknowledgements, []);
  gate.resolve();
  await writing;
  assert.equal((await result).status, 'saved');
  await checkpoints.accept(snapshot('room-a', 1), ignore, ignore, assert.fail);
  assert.deepEqual(writes, ['1', '2']);
  assert.deepEqual(acknowledgements, [2]);
});

test('failed persistence never emits an ACK and flags only genuine recent checkpoints', async () => {
  const oldSave = Date.now() - 1000;
  let requestId = '';
  const errors: unknown[] = [];
  const checkpoints = new RoomCheckpoints('room-b', async () => { throw new Error('storage full'); }, oldSave);
  const result = checkpoints.request((id) => { requestId = id; });
  await checkpoints.accept(snapshot('room-b', 1, requestId), assert.fail, assert.fail, (error) => errors.push(error));
  assert.deepEqual(await result, { status: 'failed', lastSavedAt: oldSave, recent: true });
  assert.equal(errors.length, 1);
  assert.equal(new RoomCheckpoints('room-c', async () => {}, Date.now() - 50_000).result('failed').recent, false);
});

test('switching room generations never allows an older write to finish after the new checkpoint', async () => {
  const writeStarted = deferred();
  const allowWrite = deferred();
  const writes: string[] = [];
  const former = new RoomCheckpoints('old', async () => {
    writeStarted.resolve();
    await allowWrite.promise;
    writes.push('old completed');
  }, null);
  const writingOld = former.accept(snapshot('old', 10), assert.fail, assert.fail, assert.fail);
  await writeStarted.promise;
  former.stop();
  const current = new RoomCheckpoints('new', async () => { writes.push('new completed'); }, null);
  const writingNew = current.accept(snapshot('new', 1), ignore, assert.fail, assert.fail);
  allowWrite.resolve();
  await Promise.all([writingOld, writingNew]);
  assert.deepEqual(writes, ['old completed', 'new completed']);
});
