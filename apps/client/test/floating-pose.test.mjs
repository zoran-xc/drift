import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('floating props follow fast crests without overshooting their local draft', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { dampFloatingY } = await vite.ssrLoadModule('/src/engine/floating-pose.ts');
  for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
    let y = 0;
    for (let time = 0; time < 8; time += dt) {
      const draft = Math.sin(time * 2.5) * 2.1 - 0.025;
      y = dampFloatingY(y, draft, .045, dt);
      assert.ok(Math.abs(y - draft) <= .0450001);
    }
    for (let i = 0; i < 120; i++) y = dampFloatingY(y, 1.4, .045, dt);
    assert.ok(Math.abs(y - 1.4) < 1e-7);
  }
});
