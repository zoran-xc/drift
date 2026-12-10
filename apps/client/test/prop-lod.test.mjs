import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('prop LOD follows apparent size with hysteresis around both cutoffs', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { getPropLod, projectedPixels } = await vite.ssrLoadModule('/src/engine/prop-lod.ts');
  const close = projectedPixels(.34, 2, 75, 700);
  const mid = projectedPixels(.34, 8, 75, 700);
  const distant = projectedPixels(.34, 30, 75, 700);
  assert.equal(getPropLod(close, 'far'), 'near');
  assert.equal(getPropLod(mid, 'near'), 'mid');
  assert.equal(getPropLod(distant, 'mid'), 'far');
  assert.equal(getPropLod(30, 'near'), 'near');
  assert.equal(getPropLod(30, 'mid'), 'mid');
  assert.equal(getPropLod(10, 'far'), 'far');
  assert.equal(getPropLod(10, 'mid'), 'mid');
  assert.ok(projectedPixels(.34, 8, 45, 700) > mid);
});
