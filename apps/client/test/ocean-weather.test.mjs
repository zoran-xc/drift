import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera } from 'three';
import { createServer } from 'vite';

test('rain and sea fog can be previewed independently and vary independently in the world', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanAtmosphere } = await vite.ssrLoadModule('/src/engine/ocean-atmosphere.ts');
  const air = new OceanAtmosphere();
  let clearDensity;
  for (const fog of [0, .92]) {
    for (const precipitation of [0, .86]) {
      air.preview = { sea: 'calm', sky: 'clear', hour: 15.4, playing: false, fog, precipitation };
      air.update(0, 0, false);
      assert.equal(air.seaFog, fog);
      assert.equal(air.precipitation, precipitation);
      if (!fog) {
        clearDensity ??= air.fogDensity;
        assert.equal(air.fogDensity, clearDensity);
      } else assert.ok(air.fogDensity > clearDensity * 5);
    }
  }
  air.preview = null;
  air.seed = 881;
  const states = new Set();
  for (let sec = 0; sec < 1800; sec += 2) {
    air.update(2, 0, true, Date.UTC(2026, 0, 1) + sec * 1000);
    states.add(`${air.precipitation > .1}/${air.seaFog > .15}`);
  }
  assert.equal(states.size, 4);

  const { RainImpacts } = await vite.ssrLoadModule('/src/engine/rain-impacts.ts');
  const impacts = new RainImpacts();
  t.after(() => impacts.dispose());
  const camera = new PerspectiveCamera();
  camera.position.set(7, 2, 9);
  camera.lookAt(7, 0, 0);
  air.precipitation = .86;
  for (let i = 0; i < 20; i++) {
    impacts.update(.05, air, camera, 'high', () => 1.25, true);
  }
  const drops = impacts.mesh.geometry.getAttribute('aDrop');
  assert.ok(impacts.mesh.visible && drops.count === impacts.mesh.geometry.instanceCount);
  const falling = [], splashes = [];
  for (let i = 0; i < drops.count; i++) {
    const age = drops.getW(i);
    if (age < 0) falling.push(i);
    else if (age < .47) splashes.push(i);
  }
  assert.ok(falling.length > 0 && splashes.length > 0);
  assert.ok([...falling, ...splashes].every((i) => drops.getY(i) === 1.25));
  impacts.update(.05, air, camera, 'low', () => 1.25, true);
  assert.ok(impacts.mesh.geometry.instanceCount < drops.count);
  impacts.update(.05, air, camera, 'low', () => 1.25, false);
  assert.ok(!impacts.mesh.visible);
  assert.ok([...falling, ...splashes].every((i) => drops.getW(i) >= .47));
});

test('clouds have the same first-frame layout in the save preview and room at the same world time', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanAtmosphere } = await vite.ssrLoadModule('/src/engine/ocean-atmosphere.ts');
  const save = new OceanAtmosphere();
  const room = new OceanAtmosphere();
  save.seed = room.seed = 881;
  const savedAt = Date.UTC(2026, 11, 10) + 324_500;
  save.update(.015, 180, false, savedAt + 3600_000, savedAt);
  // Paused rooms may draw for the first time with zero elapsed frame time.
  room.update(0, 0, true, savedAt);
  assert.deepEqual(room.sky, save.sky);
  assert.deepEqual(room.cloudDrift.toArray(), save.cloudDrift.toArray());
  assert.deepEqual(room.highCloudDrift.toArray(), save.highCloudDrift.toArray());
  assert.ok(room.cloudDrift.toArray().every((v) => v >= 0 && v < 1));
  assert.ok(room.cloudDrift.toArray().some((v) => v > 0.1));
  const original = room.cloudDrift.toArray();
  const high = room.highCloudDrift.toArray();
  room.update(.015, 0, true, savedAt + 15);
  const change = room.cloudDrift.toArray().map((v, i) => ((v - original[i] + 1.5) % 1) - .5);
  assert.ok(change.every((v) => Math.abs(v) < .001));
  assert.ok(change[0] < 0 && change[3] > 0);
  const highChange = room.highCloudDrift.toArray().map((v, i) => ((v - high[i] + 1.5) % 1) - .5);
  assert.ok(highChange[0] < change[2] && highChange[1] > change[3]);
  const other = new OceanAtmosphere();
  other.seed = 882;
  other.update(0, 0, true, savedAt);
  assert.notDeepEqual(other.cloudDrift.toArray(), save.cloudDrift.toArray());
  const { createCloudNoise } = await vite.ssrLoadModule('/src/engine/cloud-noise.ts');
  const firstTexture = createCloudNoise(), secondTexture = createCloudNoise();
  assert.notEqual(firstTexture, secondTexture);
  assert.equal(firstTexture.image.data, secondTexture.image.data);
  assert.equal(firstTexture.image.data.length, 40 ** 3 * 2);
  firstTexture.dispose();
  secondTexture.dispose();
});
