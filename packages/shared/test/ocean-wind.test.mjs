import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getOceanCloudTravel, getWaveHeight, getWindWaveHeading, sampleOceanCurrent, sampleOceanWind } from '../dist/index.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('wind fields are seeded, smooth, regional, and update over time', () => {
  const sample = sampleOceanWind(1234, 180, -110, 7466, .35);
  assert.deepEqual(sample, sampleOceanWind(1234, 180, -110, 7466, .35));
  assert.ok(distance(sample.surface, sampleOceanWind(1235, 180, -110, 7466, .35).surface) > .2);
  assert.ok(distance(sample.surface, sampleOceanWind(1234, 930, 70, 7466, .35).surface) > .5);
  assert.ok(distance(sample.surface, sampleOceanWind(1234, 180, -110, 7716, .35).surface) > .5);
  assert.ok(distance(sample.surface, sampleOceanWind(1234, 180.001, -110.001, 7466.001, .35).surface) < .003);
  assert.ok(distance(sample.aloft, sampleOceanWind(1234, 180.001, -110.001, 7466.001, .35).aloft) < .003);
  assert.ok(Math.abs(Math.hypot(sample.surface.x, sample.surface.z) - sample.surface.speed) < 1e-8);
  assert.ok(Math.abs(Math.hypot(sample.aloft.x, sample.aloft.z) - sample.aloft.speed) < 1e-8);
});

test('surface wind strengthens in storms while clouds may travel across it', () => {
  let maximum = 0;
  let minimum = Math.PI;
  for (let i = 0; i < 120; i++) {
    const clear = sampleOceanWind(9876, i * 83, -i * 21, i * 37, 0);
    const gale = sampleOceanWind(9876, i * 83, -i * 21, i * 37, 1);
    assert.ok(gale.surface.speed > clear.surface.speed);
    assert.ok(gale.surface.speed <= 14 && clear.surface.speed >= .9);
    const delta = gale.surface.heading - gale.aloft.heading;
    const angle = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
    maximum = Math.max(maximum, angle);
    minimum = Math.min(minimum, angle);
  }
  assert.ok(maximum > Math.PI / 2, 'independent fields can diverge by over a quarter turn');
  assert.ok(minimum < .12, 'aligned surface and upper winds naturally still occur');
});

test('short-wave response follows wind only in part and wraps across the compass seam', () => {
  assert.equal(getWindWaveHeading(.4, 2.1, 0), .4);
  const calm = getWindWaveHeading(.4, 1.1, 3);
  const storm = getWindWaveHeading(.4, 1.1, 14);
  assert.ok(.4 < calm && calm < storm && storm < 1.1);
  assert.ok(Math.abs(getWindWaveHeading(0, Math.PI, 14)) <= .42);
  const beforeOpposition = getWindWaveHeading(0, Math.PI - .001, 14);
  const afterOpposition = getWindWaveHeading(0, Math.PI + .001, 14);
  assert.ok(Math.abs(beforeOpposition - afterOpposition) < .003, 'no snap as the wind passes the opposing angle');
  const acrossNorth = getWindWaveHeading(3.12, -3.12, 12);
  assert.ok(acrossNorth > 3.12 && acrossNorth < 3.16);
  // Wind has its own field; existing drift and buoyancy remain deterministic and independent.
  const current = sampleOceanCurrent(9876, 300, 150);
  const wave = getWaveHeight(300, 150, 100);
  sampleOceanWind(9876, 300, 150, 100, 1);
  assert.deepEqual(sampleOceanCurrent(9876, 300, 150), current);
  assert.equal(getWaveHeight(300, 150, 100), wave);
});

test('cloud travel integrates upper wind without multiplying a changing velocity by the epoch', () => {
  const seed = 145082, x = 120, z = -700, time = 29_250_000, dt = .025;
  assert.deepEqual(getOceanCloudTravel(seed, x, z, 0), {x: 0, z: 0});
  const before = getOceanCloudTravel(seed, x, z, time - dt);
  const after = getOceanCloudTravel(seed, x, z, time + dt);
  const { aloft } = sampleOceanWind(seed, x, z, time);
  assert.ok(distance(aloft, {x: (after.x - before.x) / (2 * dt), z: (after.z - before.z) / (2 * dt)}) < 1e-5);
  const adjacent = getOceanCloudTravel(seed, x + .1, z, time - dt);
  assert.ok(distance(before, adjacent) < .5);
});
