import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('ocean test drops coexist, drift or sink, expire independently, and stay bounded', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanDemoDrops } = await vite.ssrLoadModule('/src/engine/ocean-demo-drops.ts');
  const demo = new OceanDemoDrops();
  t.after(() => demo.clear());
  const water = () => 0;
  const hits = [];
  const tick = steps => {
    for (let i = 0; i < steps; i++) demo.update(.1, water, (...hit) => hits.push(hit));
  };
  assert.ok(demo.spawn({ kind: 'block', material: 'wood' }, 42, 3, 2, water));
  const log = demo.group.children[0];
  const x = log.position.x, z = log.position.z;
  tick(20);
  assert.ok(Math.hypot(log.position.x - x, log.position.z - z) > .1);
  assert.equal(demo.state, 'impact');

  assert.ok(demo.spawn({ kind: 'block', material: 'metal' }, 42, 3, 2, water));
  const weight = demo.group.children[1];
  assert.equal(demo.state, 'falling');
  assert.equal(demo.count, 2);
  assert.equal(demo.group.children[0], log);
  tick(40);
  assert.deepEqual(hits.map(hit => hit[3]), ['wood', 'metal']);
  assert.ok(weight.position.y < -.2);
  assert.equal(demo.count, 2);

  tick(542);
  assert.equal(demo.count, 1);
  assert.equal(demo.group.children[0], weight);
  tick(20);
  assert.equal(demo.count, 0);
  assert.equal(demo.state, 'idle');

  for (let i = 0; i < 24; i++) assert.ok(demo.spawn({ kind: 'block', material: 'stone' }, 42, 3, 2, water));
  assert.equal(demo.spawn({ kind: 'block', material: 'metal' }, 42, 3, 2, water), false);
  let disposed = false;
  demo.group.children[0].geometry.addEventListener('dispose', () => { disposed = true; });
  demo.clear();
  assert.equal(demo.count, 0);
  assert.equal(demo.group.children.length, 0);
  assert.equal(disposed, true);
});
