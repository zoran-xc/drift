import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('opening overlays releases intentionally; closing the last restores input, real loss pauses only solo', async (t) => {
  const vite = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null } });
  t.after(() => vite.close());
  const { useAppStore } = await vite.ssrLoadModule('/src/stores/app-store.ts');
  const { bindGameplayInput } = await vite.ssrLoadModule('/src/ui/gameplay-input.ts');
  const { window: oldWindow, document: oldDocument } = globalThis;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true });

  const store = useAppStore;
  const local = { userId: 'solo', life: 'alive' };
  store.setState({ inRoom: true, user: { id: 'solo' }, players: [local], isHost: true, pointerLocked: true });
  let requests = 0, releases = 0, enabled, changed;
  const unbind = bindGameplayInput({
    setInputEnabled: (value) => { enabled = value; },
    exitPointerLock: () => { releases++; },
    requestPointerLock: () => { requests++; },
    setOnPointerLockChange: (callback) => { changed = callback; },
  }, { focus() {} });
  t.after(() => { unbind(); Object.assign(globalThis, { window: oldWindow, document: oldDocument }); });
  assert.equal(enabled, true);

  store.getState().setInventoryOpen(true);
  assert.equal(enabled, false);
  assert.equal(releases, 1);
  store.getState().setInventoryOpen(false);
  assert.equal(requests, 0, 'wait for the pending intentional release');
  changed(false);
  assert.equal(requests, 1);
  assert.equal(store.getState().paused, false);
  changed(true);
  changed(false);
  assert.equal(store.getState().paused, true, 'unexpected solo unlock opens Escape menu');

  store.getState().setActiveModal('settings');
  store.getState().setActiveModal('none');
  assert.equal(requests, 1, 'closing settings never skips an underlying pause menu');
  store.getState().setPaused(false);
  assert.equal(requests, 2, 'Resume requests capture in the same call stack');

  store.setState({ players: [local, { userId: 'guest', life: 'alive' }] });
  changed(true);
  changed(false);
  assert.equal(store.getState().paused, false, 'multiplayer loss never pauses the room');
  store.setState({ players: [local] });
  document.hidden = true;
  window.dispatchEvent(new Event('blur'));
  assert.equal(enabled, false);
  assert.equal(store.getState().paused, true, 'actual blur pauses even when the pointer was already released');
});
