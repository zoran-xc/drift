import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, ShaderMaterial } from 'three';
import { createServer } from 'vite';

test('spawn overlay responds to sight direction, eye height, spawn radius and room cell capacity', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FlotsamSpawnOverlay } = await vite.ssrLoadModule('/src/engine/flotsam-spawn-overlay.ts');
  const overlay = new FlotsamSpawnOverlay();
  const material = new ShaderMaterial();
  t.after(() => { overlay.dispose(); material.dispose(); });
  overlay.bind(material);
  const camera = new PerspectiveCamera(75, 16 / 9, .1, 420);
  camera.position.set(0, 1.65, 0);
  const { uFlotsamSpawnBounds: bounds, uFlotsamSpawnMap: map } = material.uniforms;
  const colorAt = (x, z) => {
    const { data, width } = map.value.image;
    const row = Math.floor((z - bounds.value.y) * bounds.value.z * width);
    const col = Math.floor((x - bounds.value.x) * bounds.value.z * width);
    return [...data.slice((row * width + col) * 4, (row * width + col) * 4 + 4)];
  };
  let elapsed = 0;
  const draw = (radius = 150, natural = [], drops = []) => {
    overlay.update(elapsed, radius, camera, [], [], natural, drops);
    elapsed += 180;
  };
  const zone = (x, z) => {
    const [r, g, , opacity] = colorAt(x, z);
    return !opacity ? 'off' : r > g ? 'no' : 'yes';
  };
  draw();
  assert.equal(zone(0, 9), 'no', 'player exclusion includes behind the camera');
  assert.equal(zone(0, -30), 'no');
  assert.equal(zone(0, 31), 'yes');
  assert.equal(zone(0, 160), 'off');

  camera.rotation.y = Math.PI;
  draw();
  assert.equal(zone(0, -30), 'yes');
  assert.equal(zone(0, 31), 'no');
  camera.position.y = 52;
  draw();
  assert.equal(zone(0, 31), 'yes', 'visible limit measures camera-to-water distance');

  const manual = Array.from({ length: 6 }, () => ({ phase: 'floating', x: 55, z: 2 }));
  draw(150, [], manual);
  assert.equal(zone(35, 18), 'no', 'manual drops also fill the cell cap');
  draw(150, [], [{ phase: 'floating', x: 63, z: 2 }]);
  assert.equal(zone(65, 2), 'no', 'spacing checks the neighboring cell too');
  draw(80);
  assert.equal(zone(0, -86), 'off');
  overlay.hide();
  assert.equal(bounds.value.z, 0);
});
