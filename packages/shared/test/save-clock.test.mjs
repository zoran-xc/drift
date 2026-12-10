import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, getOceanEnvironment, getOceanTimeSec,
  getRoomTimeMs, getSnapshotWorldTimeMs, migrateWorldSnapshot, setRoomClockPaused,
} from '../dist/index.js';

test('legacy snapshot restores its saved daylight phase instead of the current wall clock', () => {
  const legacy = { ...createInitialWorldSnapshot({ name: 'Legacy', worldSeed: 817 }), dayTime: 0.83 };
  const time = getSnapshotWorldTimeMs(legacy);
  const day = getOceanEnvironment(getOceanTimeSec(time), legacy.worldSeed).day;
  assert.ok(Math.abs(day - 0.08) < 1e-7);
  assert.ok(time <= legacy.updatedAt);
  assert.equal(getSnapshotWorldTimeMs(legacy), time);
});

test('saved world clock survives decoding and continues from save time with no offline catch-up', () => {
  const now = Date.UTC(2026, 11, 10);
  const save = createInitialWorldSnapshot({ name: 'Saved', worldSeed: 88 });
  save.worldTimeMs = now - 750_000;
  const restoredWorldMs = getSnapshotWorldTimeMs(migrateWorldSnapshot(save));
  assert.equal(restoredWorldMs, save.worldTimeMs);
  const clock = { pausedAtMs: null, pausedTotalMs: now - restoredWorldMs };
  assert.equal(getRoomTimeMs(clock, now), restoredWorldMs);
  assert.equal(getRoomTimeMs(clock, now + 1250), restoredWorldMs + 1250);
  const paused = setRoomClockPaused(clock, true, now + 1250);
  assert.equal(getRoomTimeMs(paused, now + 720_000), restoredWorldMs + 1250);
});
