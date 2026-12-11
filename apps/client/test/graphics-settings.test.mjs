import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveGraphicsProfile } from '@drift/shared';
import { createServer } from 'vite';

test('legacy lighting migrates once, and reset clears only overrides while keeping the current preset', async (t) => {
  const key = 'drift_user_settings_v1';
  const storage = new Map([[key, JSON.stringify({
    graphics: {
      quality: 'low', fov: 91, brightness: 1.25, renderScale: .75, showFps: true,
      lighting: { indirect: true, cloudShadows: true, raftShadows: true, entityShadows: false, solarGlare: 'true' },
      advanced: { cloudShadows: false, oceanMode: 'invalid', skyIbl: 'off' },
    },
    controls: { mouseSensitivity: 1.7 }, audio: { masterVolume: .4 }, keyBindings: { jumpSwimUp: 'KeyJ' },
  })]]);
  t.mock.method(storage, 'set');
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
    getItem: (k) => storage.get(k), setItem: (k, value) => storage.set(k, value),
  } } });
  t.after(() => {
    if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { useSettingsStore } = await vite.ssrLoadModule('/src/stores/settings-store.ts');
  const current = () => useSettingsStore.getState().settings;
  const update = useSettingsStore.getState().updateGraphics;
  const migrated = { indirect: true, cloudShadows: false, raftShadows: true, entityShadows: false, skyIbl: 'off' };
  assert.deepEqual(current().graphics.advanced, migrated);
  assert.deepEqual(JSON.parse(storage.get(key)), current());
  assert.equal(storage.set.mock.callCount(), 1);
  assert.equal(Object.hasOwn(current().graphics, 'lighting'), false);

  update({ quality: 'ultra' });
  const ultra = resolveGraphicsProfile(current().graphics.quality, current().graphics.advanced);
  assert.equal(ultra.cloudQuality, 'ultra');
  assert.equal(ultra.cloudShadows, false);
  assert.equal(ultra.entityShadows, false);
  update({ advanced: { ...current().graphics.advanced, waterOptics: false } });
  assert.deepEqual(current().graphics.advanced, { ...migrated, waterOptics: false });
  update({ advanced: {} });
  assert.deepEqual(current().graphics, {
    quality: 'ultra', fov: 91, brightness: 1.25, renderScale: .75, showFps: true, advanced: {},
  });
  assert.equal(resolveGraphicsProfile('ultra', current().graphics.advanced).waterOptics, true);
  assert.equal(current().controls.mouseSensitivity, 1.7);
  assert.equal(current().audio.masterVolume, .4);
  assert.equal(current().keyBindings.jumpSwimUp, 'KeyJ');
  assert.deepEqual(JSON.parse(storage.get(key)), current());
});
