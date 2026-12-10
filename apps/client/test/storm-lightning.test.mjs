import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('only rainy storms strike, at staggered intervals without a flash train', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { StormStrikeClock } = await vite.ssrLoadModule('/src/engine/storm-lightning.ts');
  const clock = new StormStrikeClock();
  assert.equal(clock.update(60, .90, .2, true), false);
  assert.equal(clock.update(60, .4, .9, true), false);
  assert.equal(clock.update(60, .90, .9, false), false);
  for (let i = 0; i < 50; i++) assert.equal(clock.update(0, .90, .9, true), false);
  const times = [];
  for (let step = 1; step <= 6000; step++) {
    if (clock.update(.02, .90, .9, true)) times.push(step);
  }
  assert.ok(times[0] >= 120 && times[0] <= 226);
  const gaps = times.slice(1).map((n, i) => n - times[i]);
  assert.ok(gaps.length > 4 && gaps.every((d) => d >= 500));
  assert.ok(new Set(gaps).size > 3);
  assert.equal(clock.update(60, .4, .9, true), false);
  assert.equal(clock.update(1, .90, .9, true), false);
});
