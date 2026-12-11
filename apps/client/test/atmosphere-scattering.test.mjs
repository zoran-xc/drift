import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Scene, Vector4 } from 'three';
import { createServer } from 'vite';
import { GRAPHICS_QUALITIES, resolveGraphicsProfile } from '@drift/shared';

test('atmosphere quality profiles choose the sky probe size and the fog sample budget', async (t) => {
  const { volumetricFogSteps, skyIblSize } = await loadAtmosphere(t);
  const profiles = GRAPHICS_QUALITIES.map(quality => [quality, resolveGraphicsProfile(quality)]);
  assert.deepEqual(profiles.map(([quality, profile]) => skyIblSize(quality, profile.skyIbl)), [64, 128, 128, 256]);
  assert.deepEqual(profiles.map(([quality, profile]) => volumetricFogSteps(quality, profile.volumetricFog)), [0, 8, 16, 24]);
  assert.equal(skyIblSize('low', 'high'), 128);
  assert.equal(skyIblSize('ultra', 'low'), 128);
  assert.equal(skyIblSize('ultra', 'off'), 0);
  assert.equal(volumetricFogSteps('low', 'high'), 16);
  assert.equal(volumetricFogSteps('ultra', 'low'), 8);
});

test('the sky probe waits 250 ms and invalidates on material changes to the sky', async (t) => {
  const { createAtmosphereUniforms, DynamicSkyIbl } = await loadAtmosphere(t);
  const uniforms = createAtmosphereUniforms();
  const scene = new Scene();
  const ibl = new DynamicSkyIbl({ extensions: { has: () => true } }, scene, uniforms);
  t.after(() => ibl.dispose());
  const sun = (altitude, azimuth) => {
    const rad = degrees => degrees * Math.PI / 180;
    uniforms.uDriftSkySun.value.set(Math.cos(rad(altitude)) * Math.cos(rad(azimuth)),
      Math.sin(rad(altitude)), Math.cos(rad(altitude)) * Math.sin(rad(azimuth)));
  };
  sun(0, 179);
  uniforms.uDriftSkyState.value.set(.5, .25, .5, .5);
  ibl.configure('medium', 'low', 'realistic');
  assert.equal(ibl.needsBake(0), true);

  // Snapshot a completed bake without allocating WebGL resources in Node.
  const disposed = [];
  const environment = { isTexture: true };
  scene.environment = environment;
  Object.assign(ibl, {
    lastBake: 100, lastAltitude: 0, lastAzimuth: 179 * Math.PI / 180,
    bakedWeather: new Vector4(.5, .25, .5, .5), bakedMode: 'low', bakedTone: 'realistic',
    target: { texture: environment, dispose: () => disposed.push('environment') },
    camera: { renderTarget: { width: 128, dispose: () => disposed.push('capture') } },
  });
  sun(1.4, -179);
  assert.equal(ibl.needsBake(350), false);
  sun(1.6, -179);
  assert.equal(ibl.needsBake(349), false);
  assert.equal(ibl.needsBake(350), true);
  sun(0, -177);
  assert.equal(ibl.needsBake(350), true);
  sun(0, 179);
  for (const component of ['x', 'z', 'w']) {
    uniforms.uDriftSkyState.value[component] = .53;
    assert.equal(ibl.needsBake(350), false);
    uniforms.uDriftSkyState.value[component] = .55;
    assert.equal(ibl.needsBake(350), true);
    uniforms.uDriftSkyState.value[component] = .5;
  }
  ibl.configure('medium', 'high', 'realistic');
  assert.equal(ibl.needsBake(350), true);
  ibl.configure('medium', 'low', 'warm_cinema');
  assert.equal(ibl.needsBake(349), false);
  assert.equal(ibl.needsBake(350), true);
  ibl.configure('medium', 'off', 'realistic');
  assert.equal(ibl.needsBake(350), false);
  assert.equal(scene.environment, null);
  assert.deepEqual(disposed, ['environment', 'capture']);
});

async function loadAtmosphere(t) {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const [scattering, ibl] = await Promise.all([
    vite.ssrLoadModule('/src/engine/atmosphere-scattering.ts'), vite.ssrLoadModule('/src/engine/dynamic-sky-ibl.ts'),
  ]);
  return { ...scattering, ...ibl };
}
