import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WORLD_GRAVITY_MPS2 } from '@drift/shared';
import { createServer } from 'vite';

test('storm swell uses deep-water dispersion and keeps each train continuous through phase wrap', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { hurricaneSwellPhase } = await vite.ssrLoadModule('/src/engine/hurricane-swell.ts');
  const tau = 2 * Math.PI;
  const omega = [.072, .089].map((k) => Math.sqrt(WORLD_GRAVITY_MPS2 * k));
  assert.deepEqual(hurricaneSwellPhase(0), [0, 0]);
  for (let i = 0; i < omega.length; i++) {
    const frequency = omega[i];
    assert.ok(Math.abs(hurricaneSwellPhase(.5)[i] - .5 * frequency) < 1e-12);
    const wrap = 100_000 * tau / frequency;
    const before = hurricaneSwellPhase(wrap - .0001)[i];
    const after = hurricaneSwellPhase(wrap + .0001)[i];
    assert.ok(before > 6 && after < .001);
    assert.ok(Math.abs(Math.sin(before) - Math.sin(after)) < .001);
  }
});
