import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRAPHICS_QUALITIES, PIXEL_RATIO_CAP, normalizeGraphicsAdvancedOverrides, resolveGraphicsProfile } from '../dist/index.js';

test('four presets resolve the full documented graphics matrix', () => {
  const expected = {
    aerialPerspective: [true, true, true, true],
    volumetricFog: ['off', 'low', 'high', 'high'],
    cloudQuality: ['fast', 'medium', 'high', 'ultra'],
    cloudLayers: ['multi', 'multi', 'multi', 'multi'],
    cloudShadows: [false, true, true, true],
    skyIbl: ['low', 'low', 'high', 'high'],
    indirect: [false, false, true, true],
    solarGlare: [false, true, true, true],
    toneProfile: ['realistic', 'realistic', 'realistic', 'realistic'],
    shadowQuality: ['off', 'medium', 'high', 'high'],
    raftShadows: [false, true, true, true],
    entityShadows: [false, true, true, true],
    oceanMode: ['smooth_analytic', 'fft_medium', 'fft_high', 'fft_high'],
    waterOptics: [false, true, true, true],
    foliageQuality: ['low', 'medium', 'high', 'high'],
  };
  assert.deepEqual(GRAPHICS_QUALITIES, ['low', 'medium', 'high', 'ultra']);
  assert.deepEqual(PIXEL_RATIO_CAP, { low: 1, medium: 1.5, high: 2, ultra: 2 });
  GRAPHICS_QUALITIES.forEach((quality, index) => {
    assert.deepEqual(resolveGraphicsProfile(quality),
      Object.fromEntries(Object.entries(expected).map(([key, values]) => [key, values[index]])));
  });
});

test('valid custom values override the preset and absent keys inherit it', () => {
  const input = { indirect: true, solarGlare: false, cloudQuality: 'off', oceanMode: 'fft_medium',
    waterOptics: 'false', volumetricFog: undefined, unknown: true };
  const overrides = normalizeGraphicsAdvancedOverrides(input);
  assert.deepEqual(overrides, { indirect: true, solarGlare: false, cloudQuality: 'off', oceanMode: 'fft_medium' });
  assert.deepEqual(normalizeGraphicsAdvancedOverrides(null), {});
  assert.deepEqual(normalizeGraphicsAdvancedOverrides([]), {});
  assert.deepEqual(resolveGraphicsProfile('low', input), { ...resolveGraphicsProfile('low'), ...overrides });
  const ultra = resolveGraphicsProfile('ultra', overrides);
  assert.equal(ultra.waterOptics, true);
  assert.equal(ultra.solarGlare, false);
  assert.equal(resolveGraphicsProfile('ultra').solarGlare, true);
});
