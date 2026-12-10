import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera } from 'three';
import { DAY_LENGTH_SEC, getOceanWeather } from '@drift/shared';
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
  const time = (sec) => Date.UTC(2026, 0, 1) + sec * 1000;
  let incoming = 0;
  for (let sec = 0; sec < 8 * DAY_LENGTH_SEC; sec += 5) {
    const { approach } = getOceanWeather(sec, air.seed);
    if (approach >= .49 && approach <= .56) { incoming = sec; break; }
  }
  assert.ok(incoming > 0);
  air.resetTransition();
  air.update(0, 0, true, time(incoming));
  assert.equal(air.precipitation, 0);
  assert.ok(air.cloudFront.w > .5, 'the cloud bank renders before rain begins');
  const heading = [...air.cloudFront.toArray().slice(0, 2)];
  const edge = air.cloudFront.z;
  air.update(1, 0, true, time(incoming + 45));
  assert.deepEqual(air.cloudFront.toArray().slice(0, 2), heading);
  assert.ok(air.cloudFront.z < edge && air.precipitation === 0, 'the bank approaches the overhead sky');
  air.update(2, 0, true, time(incoming + 215));
  assert.equal(air.cloudFront.w, 0);
  assert.ok(air.precipitation > .1);

  const heldStorm = new OceanAtmosphere();
  heldStorm.preview = { sea: 'rough', sky: 'overcast', hour: 15, playing: true };
  const intensities = [];
  for (let i = 0; i <= 100; i++) {
    heldStorm.update(1, i, false);
    intensities.push(heldStorm.precipitation);
  }
  assert.ok(intensities[0] > .5);
  assert.ok(Math.max(...intensities) - Math.min(...intensities) < 1e-9);
  heldStorm.preview.precipitation = .38;
  heldStorm.update(2, 101, false);
  assert.ok(Math.abs(heldStorm.precipitation - .38) < .01);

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

  const primary = new RainImpacts(), twin = new RainImpacts();
  t.after(() => { primary.dispose(); twin.dispose(); });
  const primaryDrops = primary.mesh.geometry.getAttribute('aDrop');
  const cameraFixed = new PerspectiveCamera();
  cameraFixed.position.copy(camera.position);
  cameraFixed.lookAt(7, 0, 0);
  const twinDrops = twin.mesh.geometry.getAttribute('aDrop');
  const arrivals = [], intervals = [];
  let peak = 0;
  for (let frame = 0; frame < 600; frame++) {
    const before = Array.from({ length: primaryDrops.count }, (_, i) => primaryDrops.getW(i));
    for (const emitter of [primary, twin]) {
      emitter.update(1 / 60, air, cameraFixed, 'high', () => 1.25, true);
    }
    let active = 0, arriving = 0;
    for (let slot = 0; slot < primaryDrops.count; slot++) {
      const age = primaryDrops.getW(slot);
      assert.equal(age, twinDrops.getW(slot));
      if (age >= .5) continue;
      active++;
      if (before[slot] >= .49) {
        arriving++;
        arrivals.push([frame, primaryDrops.getX(slot), primaryDrops.getZ(slot), age]);
      } else if (before[slot] < .48) {
        assert.ok(age > before[slot], 'a living drop must never be replaced early');
      }
    }
    if (arriving) intervals.push(arriving);
    peak = Math.max(peak, active);
  }
  assert.ok(peak > 60 && peak <= 96);
  assert.ok(new Set(intervals).size >= 4, 'arrival rate varies from frame to frame');
  assert.ok(arrivals.length > 800 && arrivals.length < 1300);
  assert.ok(new Set(arrivals.slice(0, 100).map((a) => a[3])).size > 90);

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
  assert.ok(change.some(v => Math.abs(v) > 1e-8));
  const highChange = room.highCloudDrift.toArray().map((v, i) => ((v - high[i] + 1.5) % 1) - .5);
  assert.ok(highChange.every(v => Math.abs(v) < .001));
  assert.ok(highChange.some((v, i) => Math.abs(v - change[i + 2]) > 1e-8));
  const other = new OceanAtmosphere();
  other.seed = 882;
  other.update(0, 0, true, savedAt);
  assert.notDeepEqual(other.cloudDrift.toArray(), save.cloudDrift.toArray());
  const { createCloudNoise } = await vite.ssrLoadModule('/src/engine/cloud-noise.ts');
  const firstTexture = createCloudNoise(), secondTexture = createCloudNoise();
  assert.notEqual(firstTexture, secondTexture);
  assert.equal(firstTexture.image.data, secondTexture.image.data);
  const bytes = firstTexture.image.data;
  assert.equal(bytes.length, 40 ** 3 * 4);
  const erosionSamples = new Set();
  for (let i = 0; i < bytes.length; i += 40 * 4) {
    assert.equal(bytes[i + 3], 255);
    erosionSamples.add(bytes[i + 2]);
  }
  assert.ok(erosionSamples.size > 40, 'cloud texture contains independent erosion detail');
  firstTexture.dispose();
  secondTexture.dispose();
});

test('marine presets form rain-bearing clouds, then enable rainfall; preview overrides reset', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanAtmosphere } = await vite.ssrLoadModule('/src/engine/ocean-atmosphere.ts');
  const { MARINE_PRESETS } = await vite.ssrLoadModule('/src/engine/marine-weather.ts');
  const air = new OceanAtmosphere();
  const hold = { hour: 12, playing: false };
  air.preview = { ...MARINE_PRESETS.clear, ...hold };
  air.update(0, 0, false);
  assert.ok(air.sky.cloudCover < .1);
  assert.equal(air.precipitation, 0);

  air.preview = { ...MARINE_PRESETS.clear, ...hold, precipitation: .76, playing: true };
  air.update(.05, 0, false);
  assert.ok(air.sky.cloudCover > .1);
  assert.equal(air.precipitation, 0);
  for (let i = 0; i < 120; i++) air.update(.05, 0, false);
  assert.ok(Math.abs(air.precipitation - .76) < .001);
  assert.ok(air.sky.cloudCover >= .9);

  const recorded = [], altitudes = [];
  for (const id of ['drizzle', 'rain', 'heavy', 'gale', 'cyclone']) {
    air.preview = { ...MARINE_PRESETS[id], ...hold };
    air.update(0, 0, false);
    recorded.push(air.precipitation);
    altitudes.push(air.cloudAltitudes.toArray());
  }
  assert.ok(recorded.every((rain, i) => rain > (recorded[i-1] ?? 0)));
  const [drizzle, rain, heavy, gale, cyclone] = altitudes;
  assert.equal(drizzle[0], 1);
  assert.equal(drizzle[1], 1);
  assert.ok(heavy[0] < rain[0] * .8 && heavy[1] > rain[1] * 1.4);
  assert.ok(gale[0] < heavy[0] && cyclone[0] <= gale[0]);
  assert.ok(gale[1] > heavy[1] && cyclone[1] >= gale[1]);
  assert.equal(cyclone[3], drizzle[3]);
  const highStorm = air.cloudStructure.y;
  air.preview = { ...MARINE_PRESETS.drizzle, ...hold };
  air.update(0, 0, false);
  assert.ok(air.cloudStructure.x > .95 && highStorm > .95);
  air.preview = {
    ...MARINE_PRESETS.clear, ...hold, cloudForm: 'cirrus', cloudHigh: 1.5,
    currentSpeed: 1.2, currentDirection: 90, waveDirection: 90, lightExposure: 0,
  };
  air.update(0, 0, false);
  assert.deepEqual(air.cloudBands.toArray(), [0, .12, 1]);
  assert.deepEqual(air.cloudAltitudes.toArray(), [1, 1, 1, 1.5]);
  assert.ok(Math.abs(air.previewCurrent.x) < 1e-8);
  assert.equal(air.previewCurrent.y, 1.2);
  assert.equal(air.waveDirection, Math.PI / 2);
  assert.equal(air.keyIntensity, 0);

  const waveTime = air.spectralTime, weatherTime = air.weatherTime;
  air.preview = { ...air.preview, playing: true, waveSpeed: 2 };
  air.update(.4, 0, false);
  assert.ok(Math.abs(air.spectralTime - waveTime - .8) < 1e-9);
  assert.ok(Math.abs(air.weatherTime - weatherTime - .4) < 1e-9);

  air.preview = null;
  air.resetTransition();
  air.update(0, 0, false);
  assert.deepEqual(air.cloudAltitudes.toArray(), [1, 1, 1, 1]);
  assert.equal(air.waveDirection, 0);
  assert.ok(air.keyIntensity > 0);
});

test('downpours spend the extra streak budget without thickening drizzle', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanAtmosphere } = await vite.ssrLoadModule('/src/engine/ocean-atmosphere.ts');
  const { WeatherEffects } = await vite.ssrLoadModule('/src/engine/weather-effects.ts');
  const weather = new WeatherEffects();
  t.after(() => weather.dispose());
  const sky = new OceanAtmosphere();
  const camera = new PerspectiveCamera();
  const count = (rate, quality) => {
    sky.precipitation = rate;
    weather.update(.016, sky, camera, quality, false, () => 0, false);
    return weather.rain.geometry.drawRange.count / 2;
  };
  for (const [quality, original, cap] of [
    ['low', 140, 430], ['medium', 360, 1250], ['high', 590, 2250],
  ]) {
    assert.equal(count(.24, quality), Math.ceil(original * Math.sqrt(.24)));
    assert.equal(count(.52, quality), Math.ceil(original * Math.sqrt(.52)));
    assert.ok(count(.76, quality) > 2.4 * original * Math.sqrt(.76));
    assert.equal(count(1, quality), cap);
  }
  count(0, 'high');
  assert.ok(!weather.rain.visible);
});

test('storm weather dims daylight and shortens visibility without locking the fog override', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { OceanAtmosphere } = await vite.ssrLoadModule('/src/engine/ocean-atmosphere.ts');
  const { MARINE_PRESETS } = await vite.ssrLoadModule('/src/engine/marine-weather.ts');
  const air = new OceanAtmosphere();
  const inspect = (preset, extra = {}) => {
    air.preview = { ...MARINE_PRESETS[preset], hour: 12, playing: false, ...extra };
    air.update(0, 0, false);
    return [air.seaFog, air.stormCeiling, air.keyIntensity, air.hemiIntensity,
      air.cloudAltitudes.x, air.cloudAltitudes.y, air.hurricane];
  };
  const fair = inspect('fair');
  const medium = inspect('rain');
  const heavy = inspect('heavy');
  const gale = inspect('gale');
  const cyclone = inspect('cyclone');
  assert.ok(medium[0] > fair[0] && heavy[0] > medium[0] * 3 && gale[0] > heavy[0] && cyclone[0] >= gale[0]);
  assert.ok(gale[1] > .65 && cyclone[1] > .95);
  assert.ok(gale[2] < fair[2] * .16 && cyclone[3] < fair[3] * .6);
  assert.ok(cyclone[4] < heavy[4] && cyclone[5] > heavy[5]);
  assert.equal(cyclone[6], 1);
  assert.equal(inspect('cyclone', { fog: 0 })[0], 0);
  assert.equal(inspect('cyclone', { fog: .42 })[0], .42);
  assert.equal(inspect('thunder')[6], 0);
  assert.ok(air.sky.storm >= .66 && air.precipitation >= .58);
});
