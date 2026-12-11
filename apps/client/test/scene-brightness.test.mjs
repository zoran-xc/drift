import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { DEFAULT_USER_SETTINGS, GRAPHICS_BRIGHTNESS, normalizeGraphicsBrightness, resolveGraphicsProfile } from '@drift/shared';

test('brightness adjusts ACES exposure with extra night visibility and scopes the preview lift', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { getSceneExposure, SCENE_TONE } = await vite.ssrLoadModule('/src/engine/scene-exposure.ts');
  const { createAtmosphereUniforms } = await vite.ssrLoadModule('/src/engine/atmosphere-scattering.ts');
  const { DriftSceneManager } = await vite.ssrLoadModule('/src/engine/scene-manager.ts');
  const { min, max, standard } = GRAPHICS_BRIGHTNESS;

  assert.equal(getSceneExposure(standard, 0, null), 1.08);
  assert.equal(getSceneExposure(standard, 1, null), 1.08);
  assert.ok(getSceneExposure(min, 0, null) < 1.08);
  assert.ok(getSceneExposure(max, 0, null) > 3);
  assert.ok(getSceneExposure(max, 0, null) > getSceneExposure(max, 1, null));
  assert.equal(getSceneExposure(standard, 1, 1.35), 1.08);
  assert.ok(getSceneExposure(standard, 0, 1.35) > 1.08);
  assert.ok(getSceneExposure(standard, 1, null, 'warm_cinema') < 1.08);
  assert.ok(getSceneExposure(standard, 1, null, 'crisp_daylight') > 1.08);

  // Exercise the manager's actual settings and preview paths without requiring a GPU.
  const mgr = Object.assign(Object.create(DriftSceneManager.prototype), {
    mode: 'menu', renderer: { shadowMap: {}, extensions: { has: () => false } }, brightness: standard, atmosphere: { daylight: 0 },
    graphics: resolveGraphicsProfile('medium'), atmosphereUniforms: createAtmosphereUniforms(),
    activeOceanMode: 'smooth_analytic', activeWaterOptics: false, capturesOpaqueWater: false,
    quality: 'medium', camera: { fov: DEFAULT_USER_SETTINGS.graphics.fov, updateProjectionMatrix() {} }, disposed: false, worldClock: { pausedAtMs: 0 },
    previewNightBrightnessFloor: null, frozenSceneNeedsDraw: false, restoreRoomViewAfterDebug: false,
    casterShadows: { configure() {} }, sunLight: { castShadow: true },
    weatherEffects: { setCloudShadowsEnabled() {} }, skyDome: { setIndirectLighting() {}, setCloudProfile() {} },
    dynamicSkyIbl: { configure() {} },
  });
  mgr.setPreviewNightBrightnessFloor(1.35);
  assert.ok(mgr.renderer.toneMappingExposure > 1.08);
  mgr.mode = 'room';
  mgr.applyGraphics(DEFAULT_USER_SETTINGS.graphics);
  assert.equal(mgr.renderer.toneMapping, SCENE_TONE.realistic.mapping);
  assert.equal(mgr.renderer.toneMappingExposure, 1.08);
  mgr.applyGraphics({ ...DEFAULT_USER_SETTINGS.graphics, advanced: { toneProfile: 'warm_cinema' } });
  assert.equal(mgr.renderer.toneMapping, SCENE_TONE.warm_cinema.mapping);
  assert.equal(mgr.renderer.toneMappingExposure, getSceneExposure(standard, 0, null, 'warm_cinema'));
  mgr.applyGraphics({ ...DEFAULT_USER_SETTINGS.graphics, advanced: { toneProfile: 'crisp_daylight' } });
  assert.equal(mgr.renderer.toneMapping, SCENE_TONE.crisp_daylight.mapping);
  assert.equal(mgr.renderer.toneMappingExposure, getSceneExposure(standard, 0, null, 'crisp_daylight'));
  mgr.applyGraphics({ ...DEFAULT_USER_SETTINGS.graphics, brightness: max });
  assert.ok(mgr.renderer.toneMappingExposure > 3);
  assert.equal(mgr.frozenSceneNeedsDraw, true);
  assert.equal(mgr.restoreRoomViewAfterDebug, false);

  assert.equal(normalizeGraphicsBrightness(undefined), standard);
  assert.equal(normalizeGraphicsBrightness(Infinity), standard);
  assert.equal(normalizeGraphicsBrightness(0), min);
  assert.equal(normalizeGraphicsBrightness(5), max);
});

test('changing ocean mode in a paused scene requests a refresh without changing the room clock', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { DriftSceneManager } = await vite.ssrLoadModule('/src/engine/scene-manager.ts');
  const { createAtmosphereUniforms } = await vite.ssrLoadModule('/src/engine/atmosphere-scattering.ts');
  const worldClock = { pausedAtMs: 20 };
  let replacements = 0;
  const mgr = Object.assign(Object.create(DriftSceneManager.prototype), {
    mode: 'room', renderer: { shadowMap: {}, extensions: { has: () => true } },
    brightness: GRAPHICS_BRIGHTNESS.standard, atmosphere: { daylight: 0 }, atmosphereUniforms: createAtmosphereUniforms(),
    quality: 'medium', camera: { fov: 75 }, disposed: false, worldClock,
    activeOceanMode: 'fft_medium', activeWaterOptics: true, capturesOpaqueWater: true,
    frozenSceneNeedsDraw: false, restoreRoomViewAfterDebug: false,
    casterShadows: { configure() {} }, sunLight: { castShadow: true },
    weatherEffects: { setCloudShadowsEnabled() {} }, skyDome: { setIndirectLighting() {}, setCloudProfile() {} },
    dynamicSkyIbl: { configure() {} },
    replaceOceanSurface(factory) { assert.equal(factory, null); replacements++; },
  });
  mgr.applyGraphics({ quality: 'medium', fov: 75, advanced: { oceanMode: 'smooth_analytic' } });
  assert.equal(replacements, 1);
  assert.equal(mgr.activeOceanMode, 'smooth_analytic');
  assert.equal(mgr.restoreRoomViewAfterDebug, true);
  assert.equal(worldClock.pausedAtMs, 20);
});

test('older settings retain their preferences, brightness persists, and reset restores 100%', async (t) => {
  const data = new Map([['drift_user_settings_v1', JSON.stringify({ graphics: { fov: 89, quality: 'high' } })]]);
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value),
  } } });
  t.after(() => {
    if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const { useSettingsStore } = await vite.ssrLoadModule('/src/stores/settings-store.ts');
  const current = () => useSettingsStore.getState().settings.graphics;
  assert.equal(current().brightness, 1);
  assert.equal(current().renderScale, 1);
  assert.equal(current().fov, 89);
  assert.equal(current().quality, 'high');
  useSettingsStore.getState().updateGraphics({ brightness: 1.6 });
  useSettingsStore.getState().updateGraphics({ showFps: true, renderScale: 0.7 });
  assert.equal(current().renderScale, 0.7);
  assert.equal(current().brightness, 1.6);
  assert.equal(current().showFps, true);
  assert.equal(JSON.parse(data.get('drift_user_settings_v1')).graphics.brightness, 1.6);
  assert.equal(JSON.parse(data.get('drift_user_settings_v1')).graphics.renderScale, 0.7);
  useSettingsStore.getState().resetAllSettings();
  assert.equal(current().renderScale, 1);
  assert.equal(current().brightness, 1);
});
