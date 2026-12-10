import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY_LENGTH_SEC, getOceanDay, getOceanEnvironment, getOceanTimeSec, getOceanWeather,
  getSnapshotDayOffsetSec, getSnapshotWorldTimeMs, migrateWorldSnapshot, setRoomClockPaused } from '../dist/index.js';

test('one day lasts 30 minutes and old saves keep their hour without shifting the simulation clock', () => {
  for (const time of [-1607, 0, 573, 763500]) {
    const day = getOceanDay(time, 53);
    assert.ok(Math.abs(day - getOceanDay(time + 1800, 53)) < 1e-8);
    const sixHours = (getOceanDay(time + 450, 53) - day + 1) % 1;
    assert.ok(Math.abs(sixHours - .25) < 1e-8);
  }
  assert.equal(DAY_LENGTH_SEC, 1800);
  const save = migrateWorldSnapshot({ schemaVersion: 1, worldId: 'clock', name: 'old file', worldSeed: 123, dayTime: .81,
    updatedAt: Date.UTC(2026, 11, 10), worldTimeMs: Date.UTC(2026, 11, 9), constructs: [] });
  save.dayOffsetSec = getSnapshotDayOffsetSec(save);
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify(save)));
  const worldTime = getSnapshotWorldTimeMs(restored);
  assert.equal(worldTime, save.worldTimeMs);
  assert.ok(Math.abs(getOceanDay(getOceanTimeSec(worldTime), 123, restored.dayOffsetSec) - .06) < 1e-8);
  const paused = setRoomClockPaused({ pausedAtMs: null, pausedTotalMs: 0, dayOffsetSec: restored.dayOffsetSec }, true, 100);
  assert.equal(setRoomClockPaused(paused, false, 500).dayOffsetSec, restored.dayOffsetSec);
});

test('front gathers before rain and bands stay continuous across front boundaries', () => {
  const seed = 123;
  let approaching = null;
  let storm = null;
  let previous = getOceanEnvironment(-1, seed);
  for (let t = 0; t < 20 * DAY_LENGTH_SEC; t++) {
    const current = getOceanEnvironment(t, seed);
    if (!approaching && current.weather.approach > .45) approaching = current;
    if (approaching === current) {
      assert.equal(current.weather.precipitation, 0);
      assert.ok(current.sky.cloudCover > .4);
      assert.equal(current.weather.heading, getOceanWeather(t + 10, seed).heading);
      assert.ok(getOceanWeather(t + 190, seed).precipitation > .1);
    }
    if (current.weather.thunder > .9) storm = current;
    assert.ok(Math.abs(current.sea.waveScale - previous.sea.waveScale) < .065, 'no wave pops');
    assert.ok(Math.abs(current.sky.cloudCover - previous.sky.cloudCover) < .018, 'no cloud pops');
    assert.ok(Math.abs(current.weather.precipitation - previous.weather.precipitation) < .026, 'no rain pops');
    previous = current;
  }
  assert.ok(approaching);
  assert.ok(storm?.weather.precipitation > .7);
});

test('seeded runs have persistent sunny spells, rare storms and at most three weather flips per rolling game day', () => {
  const seeds = [1, 9, 42, 123, 834, 2026, -101, 0];
  let clear = 0, rain = 0, storm = 0, steps = 0, longestClear = 0;
  for (const seed of seeds) {
    let last = null, since = 0;
    const recent = [];
    for (let t = -3 * DAY_LENGTH_SEC; t < 90 * DAY_LENGTH_SEC; t += 15) {
      const { kind } = getOceanWeather(t, seed);
      steps++;
      if (kind === 'clear') clear++;
      if (kind === 'rain') rain++;
      if (kind === 'storm') storm++;
      if (kind === last) continue;
      if (last === 'clear') longestClear = Math.max(longestClear, (t - since) / DAY_LENGTH_SEC);
      if (last === 'storm') assert.ok(t - since < .61 * DAY_LENGTH_SEC);
      if (last !== null) recent.push(t);
      while (recent[0] <= t - DAY_LENGTH_SEC) recent.shift();
      assert.ok(recent.length <= 3);
      since = t;
      last = kind;
    }
  }
  assert.ok(longestClear >= 3 && longestClear <= 6.5);
  assert.ok(clear / steps > .66);
  assert.ok(storm / steps > .01 && storm / steps < .08 && storm < rain * .4);
});
