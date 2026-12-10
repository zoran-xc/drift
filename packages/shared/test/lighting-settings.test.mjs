import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeLightingOverrides, resolveLighting } from '../dist/index.js';

test('lighting features inherit the quality preset but independent choices survive tier changes', () => {
  assert.deepEqual(normalizeLightingOverrides(null), {});
  assert.deepEqual(normalizeLightingOverrides(['on']), {});
  const overrides = normalizeLightingOverrides({ indirect: true, solarGlare: 'true', raftShadows: false, wrong: true });
  assert.deepEqual(overrides, { indirect: true, raftShadows: false });
  const medium = resolveLighting('medium', overrides);
  assert.equal(medium.indirect, true);
  assert.equal(medium.raftShadows, false);
  assert.equal(medium.entityShadows, true);
  assert.equal(medium.solarGlare, true);
  const low = resolveLighting('low', overrides);
  assert.equal(low.indirect, false);
  assert.equal(low.cloudShadows, false);
  assert.equal(low.placedLights, true);
  assert.equal(resolveLighting('high').indirect, true);
  assert.equal(resolveLighting('high', overrides).raftShadows, false);
});
