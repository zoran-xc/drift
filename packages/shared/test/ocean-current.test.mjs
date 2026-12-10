import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY_LENGTH_SEC, OCEAN_YEAR_DAYS, sampleDebrisDrift, sampleOceanCurrent } from '../dist/index.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (x, z, t = 0) => sampleOceanCurrent(42, x, z, t);

test('a seeded current has one heading within 2 km and turns gradually offshore', () => {
  const start = at(0, 0);
  assert.notDeepEqual(start, sampleOceanCurrent(43, 0, 0));
  for (const [x, z] of [[2000, 0], [-2000, 0], [0, 2000], [1400, 1400], [1900, 450]]) {
    assert.deepEqual(at(x, z), start);
  }
  assert.ok(distance(at(1999, 0), at(2001, 0)) < .00001);
  assert.ok(distance(at(5000, 1900), at(5001, 1900)) < .002);
  assert.ok(distance(at(8500, 2500), start) > .4);
  for (let x = -20000; x <= 20000; x += 500) {
    const current = at(x, x * .7);
    assert.ok(Math.hypot(current.x, current.z) >= .57);
  }
  assert.ok(Math.hypot(...Object.values(sampleDebrisDrift(42, 0, 0))) < .05);
});

test('the current evolves with world seasons without ever reversing the starter sea', () => {
  const year = DAY_LENGTH_SEC * OCEAN_YEAR_DAYS;
  const start = at(0, 0);
  assert.ok(distance(at(0, 0, year / 4), start) > .12);
  assert.ok(distance(at(0, 0, year), start) < 1e-12);
  assert.ok(distance(at(0, 0, year / 4), at(0, 0, year / 4 + 1)) < .00001);
  for (let day = 0; day < OCEAN_YEAR_DAYS; day++) {
    const current = at(0, 0, day * DAY_LENGTH_SEC);
    assert.ok(current.x * start.x + current.z * start.z > .4);
  }
});
