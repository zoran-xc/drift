import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('surface wind drives visual wind waves independently of upper wind and long swell', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../',import.meta.url)), configFile:false,
    optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,ws:false,watch:null},
  });
  t.after(() => vite.close());
  const { OceanAtmosphere } = await vite.ssrLoadModule('/src/engine/ocean-atmosphere.ts');
  const sky = new OceanAtmosphere();
  sky.preview = { sea:'rough', sky:'overcast', hour:14, playing:false,
    precipitation:.85, wind:10, windHeading:90, waveDirection:18 };
  sky.update(.016, 0, false);
  const cloud = sky.cloudDrift.toArray();
  const aloft = sky.cloudWind.toArray();
  const direction = sky.windWaveDirection;
  const fixedSwell = sky.waveDirection;
  assert.ok(Math.abs(sky.surfaceWind.x) < 1e-8 && sky.surfaceWind.y === 10);
  assert.ok(Math.abs(direction - fixedSwell) <= .421);
  sky.preview.windHeading = -90;
  sky.update(.016, 0, false);
  assert.ok(Math.abs(sky.surfaceWind.x) < 1e-8 && sky.surfaceWind.y === -10);
  assert.deepEqual(sky.cloudDrift.toArray(), cloud, 'surface override must not drag clouds around');
  assert.deepEqual(sky.cloudWind.toArray(), aloft);
  assert.equal(sky.waveDirection, fixedSwell);
  assert.notEqual(sky.windWaveDirection, direction);
  sky.preview = null;
  sky.seed = 53;
  sky.update(.016, 0, true, 1796941100000, null, 0, 0);
  const here = sky.surfaceWind.clone();
  sky.update(.016, 0, true, 1796941100000, null, 1100, -900);
  assert.ok(sky.surfaceWind.distanceTo(here) > .1, 'other sea regions have other wind');
});
