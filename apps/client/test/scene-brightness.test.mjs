import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { DEFAULT_USER_SETTINGS, GRAPHICS_BRIGHTNESS, normalizeGraphicsBrightness } from '@drift/shared';

test('brightness adjusts ACES exposure with extra night visibility and scopes the preview lift', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { getSceneExposure } = await vite.ssrLoadModule('/src/engine/scene-exposure.ts');
  const { DriftSceneManager } = await vite.ssrLoadModule('/src/engine/scene-manager.ts');
  const { min, max, standard } = GRAPHICS_BRIGHTNESS;

  assert.equal(getSceneExposure(standard, 0, null), 1.08);
  assert.equal(getSceneExposure(standard, 1, null), 1.08);
  assert.ok(getSceneExposure(min, 0, null) < 1.08);
  assert.ok(getSceneExposure(max, 0, null) > 3);
  assert.ok(getSceneExposure(max, 0, null) > getSceneExposure(max, 1, null));
  assert.equal(getSceneExposure(standard, 1, 1.35), 1.08);
  assert.ok(getSceneExposure(standard, 0, 1.35) > 1.08);

  // Exercise the manager's actual settings and preview paths without requiring a GPU.
  const mgr = Object.assign(Object.create(DriftSceneManager.prototype), {
    mode: 'menu', renderer: { shadowMap: {} }, brightness: standard, atmosphere: { daylight: 0 },
    quality: 'medium', camera: { fov: DEFAULT_USER_SETTINGS.graphics.fov, updateProjectionMatrix() {} }, disposed: false, worldClock: { pausedAtMs: 0 },
    previewNightBrightnessFloor: null, frozenSceneNeedsDraw: false, restoreRoomViewAfterDebug: false,
    casterShadows: { configure() {} }, sunLight: { castShadow: true },
    weatherEffects: { setCloudShadowsEnabled() {} }, skyDome: { setIndirectLighting() {} },
  });
  mgr.setPreviewNightBrightnessFloor(1.35);
  assert.ok(mgr.renderer.toneMappingExposure > 1.08);
  mgr.mode = 'room';
  mgr.applyGraphics(DEFAULT_USER_SETTINGS.graphics);
  assert.equal(mgr.renderer.toneMappingExposure, 1.08);
  mgr.applyGraphics({ ...DEFAULT_USER_SETTINGS.graphics, brightness: max });
  assert.ok(mgr.renderer.toneMappingExposure > 3);
  assert.equal(mgr.frozenSceneNeedsDraw, true);
  assert.equal(mgr.restoreRoomViewAfterDebug, false);

  assert.equal(normalizeGraphicsBrightness(undefined), standard);
  assert.equal(normalizeGraphicsBrightness(Infinity), standard);
  assert.equal(normalizeGraphicsBrightness(0), min);
  assert.equal(normalizeGraphicsBrightness(5), max);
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
