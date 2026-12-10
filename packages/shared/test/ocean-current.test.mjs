import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sampleOceanCurrent } from '../dist/index.js';

test('world-space surface flow is steady, seeded, varying and continuous', () => {
  const seed = 42;
  const at = (x, z) => sampleOceanCurrent(seed, x, z);
  const start = at(0, 0);
  assert.deepEqual(start, at(0, 0));
  assert.notDeepEqual(start, sampleOceanCurrent(seed + 1, 0, 0));
  const samples = [-640, -320, 0, 320, 640].flatMap((x) => [-320, 0, 320].map((z) => at(x, z)));
  const speeds = samples.map(({ x, z }) => Math.hypot(x, z));
  assert.ok(Math.min(...speeds) > 0.18 && Math.max(...speeds) <= 0.85);
  assert.ok(Math.max(...speeds) - Math.min(...speeds) > 0.3);
  assert.ok(samples.some(({ x, z }) => x * start.x + z * start.z < 0), 'regions can flow in opposite directions');
  const close = at(0.001, -0.001);
  assert.ok(Math.hypot(start.x - close.x, start.z - close.z) < 0.0001);
});
