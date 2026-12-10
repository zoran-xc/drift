import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, DAY_LENGTH_SEC, getOceanCalendar, getOceanSeasonMidpoint, getOceanSolar,
  getOceanTimeSec, getRoomTimeMs, getSnapshotSeasonEpochSec, getSnapshotWorldTimeMs,
  migrateWorldSnapshot, setRoomClockPaused,
} from '../dist/index.js';

test('calendar starts in summer, changes seasons every 45 days and keeps 12 months', () => {
  const world = createInitialWorldSnapshot({ name: 'Summer Start', worldSeed: 8844 });
  const time = getSnapshotWorldTimeMs(world);
  const start = getSnapshotSeasonEpochSec(world);
  const first = getOceanCalendar(getOceanTimeSec(time), start);
  assert.deepEqual(first, { year: 1, month: 4, day: 1, season: 'summer', hour: 9, yearDay: 45.375 });
  assert.equal(getOceanCalendar(start + 15 * DAY_LENGTH_SEC, start).month, 5);
  assert.equal(getOceanCalendar(start + 44.99 * DAY_LENGTH_SEC, start).season, 'summer');
  assert.equal(getOceanCalendar(start + 45 * DAY_LENGTH_SEC, start).season, 'autumn');
  assert.equal(getOceanCalendar(start + 90 * DAY_LENGTH_SEC, start).season, 'winter');
  assert.deepEqual(getOceanCalendar(start + 135 * DAY_LENGTH_SEC, start),
    { year: 2, month: 1, day: 1, season: 'spring', hour: 0, yearDay: 0 });
  assert.equal(getOceanCalendar(start + 180 * DAY_LENGTH_SEC, start).season, 'summer');
});

test('seasons preserve clock and date across checkpoint, resume and pause', () => {
  const world = createInitialWorldSnapshot({ name: 'Checkpoint', worldSeed: 42 });
  world.worldTimeMs = getSnapshotWorldTimeMs(world);
  world.seasonEpochSec = getSnapshotSeasonEpochSec(world);
  world.worldTimeMs += (45 + 12 / 24) * DAY_LENGTH_SEC * 1000;
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify(world)));
  const epoch = getSnapshotSeasonEpochSec(restored);
  assert.equal(epoch, world.seasonEpochSec);
  const at = Date.UTC(2026, 11, 10);
  const clock = { pausedAtMs: null, pausedTotalMs: at - restored.worldTimeMs, seasonEpochSec: epoch };
  const saved = getOceanCalendar(getOceanTimeSec(getRoomTimeMs(clock, at)), epoch);
  assert.equal(saved.season, 'autumn');
  const paused = setRoomClockPaused(clock, true, at);
  const resumed = setRoomClockPaused(paused, false, at + 1e6);
  assert.deepEqual(getOceanCalendar(getOceanTimeSec(getRoomTimeMs(resumed, at + 1e6)), resumed.seasonEpochSec), saved);
});

test('opening summer has faint 05:30 horizon and a mid-bright 07:00; winter has shorter light', () => {
  const summer = getOceanSeasonMidpoint('summer'), winter = getOceanSeasonMidpoint('winter');
  const first = 45;
  const dark = getOceanSolar(4.8, first), rim = getOceanSolar(5.5, first);
  const six = getOceanSolar(6, first), seven = getOceanSolar(7, first);
  assert.equal(dark.twilight, 0);
  assert.ok(rim.twilight > .02 && rim.daylight < .08);
  assert.ok(six.daylight > rim.daylight && six.daylight < .23);
  assert.ok(seven.daylight >= .46 && seven.daylight <= .67);
  const length = yearDay => getOceanSolar(12, yearDay).sunset - getOceanSolar(12, yearDay).sunrise;
  assert.ok(length(summer) > 13.4);
  assert.ok(length(winter) < 11);
  assert.ok(getOceanSolar(12, summer).direction.y > getOceanSolar(12, winter).direction.y);
  for (let hour = 0; hour < 24; hour += .1) {
    const { x, y, z } = getOceanSolar(hour, first).direction;
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-10);
  }
});
