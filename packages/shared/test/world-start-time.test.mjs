import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DAY_LENGTH_SEC, createInitialWorldSnapshot, getOceanDay, getOceanTimeSec,
  getSnapshotDayOffsetSec, getSnapshotWorldTimeMs, migrateWorldSnapshot,
} from '../dist/index.js';

function hour(world) {
  return getOceanDay(getOceanTimeSec(getSnapshotWorldTimeMs(world)), world.worldSeed, getSnapshotDayOffsetSec(world)) * 24;
}
test('both new-world modes start at 09:00 for every seed; migrated worlds keep their saved hour', () => {
  for (const mode of ['standard', 'chill']) {
    for (const worldSeed of [0, 11, 89923412]) {
      const world = migrateWorldSnapshot(createInitialWorldSnapshot({name:'Morning',mode,worldSeed}));
      assert.equal(hour(world), 9);
      const legacyNoon = migrateWorldSnapshot({ ...world, dayTime: .25 });
      assert.equal(hour(legacyNoon), 12);
      const persisted = migrateWorldSnapshot({ ...world, worldTimeMs: getSnapshotWorldTimeMs(world) + DAY_LENGTH_SEC * 125,
        dayTime: .625, dayOffsetSec: undefined });
      assert.equal(hour(persisted), 21);
    }
  }
});
