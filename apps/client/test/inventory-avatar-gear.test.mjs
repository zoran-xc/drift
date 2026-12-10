import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('inventory avatar equipment follows gear across all six slots', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createInventoryAvatarGear } = await vite.ssrLoadModule('/src/engine/inventory-avatar-gear.ts');
  const gear = createInventoryAvatarGear();
  const hood = gear.group.getObjectByName('inventory-hood');
  const goggles = gear.group.getObjectByName('inventory-goggles');
  gear.setEquipment();
  assert.equal(hood.visible, false);
  assert.equal(goggles.visible, false);
  gear.setEquipment({ slot6: { itemId: 'gear_sailor_hood', count: 1 } });
  assert.equal(hood.visible, true);
  assert.equal(goggles.visible, false);
  gear.setEquipment({
    slot1: { itemId: 'gear_deck_goggles', count: 1 },
    slot4: { itemId: 'gear_sailor_hood', count: 1 },
  });
  assert.ok(hood.visible && goggles.visible);
  gear.setEquipment({ slot6: { itemId: 'gear_deck_goggles', count: 1 } });
  assert.equal(hood.visible, false);
  assert.equal(goggles.visible, true);
  let disposed = 0;
  hood.children[0].geometry.addEventListener('dispose', () => { disposed++; });
  goggles.children[0].geometry.addEventListener('dispose', () => { disposed++; });
  gear.dispose();
  assert.equal(disposed, 2);
});
