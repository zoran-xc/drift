import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createServer } from 'vite';
import { floatsInSeawater, getItemWaterBody } from '@drift/shared';

test('drift salvage has distinct inventory art and solid held/dropped geometry', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createSalvageItemModel, isSalvageItem } = await vite.ssrLoadModule('/src/engine/salvage-item-models.ts');
  const { getItemPixelCanvas } = await vite.ssrLoadModule('/src/assets/pixel-sprites.ts');
  const previous = globalThis.document;
  globalThis.document = {
    createElement: () => {
      const pixels = new Map();
      const context = {
        fillRect(x, y, w, h) {
          assert.ok(x >= 0 && x + w <= 16 && y >= 0 && y + h <= 16);
          for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) pixels.set(j * 16 + i, this.fillStyle);
        },
      };
      return { pixels, getContext: () => context };
    },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });

  const signatures = new Set();
  for (const itemId of ['plank', 'plastic', 'tool_hammer']) {
    assert.equal(isSalvageItem(itemId), true);
    const png = getItemPixelCanvas(itemId);
    assert.equal(png.width, 16);
    assert.equal(png.height, 16);
    assert.ok(png.pixels.size > 38);
    signatures.add(JSON.stringify([...png.pixels]));
    const held = createSalvageItemModel(itemId, null, 'held', false);
    const drop = createSalvageItemModel(itemId, null, 'drop', true);
    const box = new THREE.Box3().setFromObject(drop.group);
    const size = box.getSize(new THREE.Vector3());
    assert.ok(!box.isEmpty() && size.x > .13 && size.z > .20 && size.y > .01);
    assert.ok(size.y < size.z * .4, 'drop must lie flat');
    assert.ok(box.getCenter(new THREE.Vector3()).length() < 1e-6);
    assert.ok(Math.abs(drop.halfHeight - size.y / 2) < 1e-6);
    assert.equal(held.group.children.every(mesh => !mesh.castShadow), true);
    assert.equal(drop.group.children.every(mesh => mesh.castShadow), true);
    if (itemId === 'tool_hammer') {
      assert.equal(drop.group.children.length, 2);
      assert.deepEqual([...new Set(drop.group.children.map(mesh => mesh.material.userData.waterMaterial))], ['wood']);
      const head = drop.group.children[1];
      head.geometry.computeBoundingBox();
      const headSize = head.geometry.boundingBox.getSize(new THREE.Vector3());
      assert.ok(headSize.x > .23 && headSize.y > .11 && headSize.z > .11);
      assert.equal(getItemWaterBody('tool_hammer').material, 'wood');
      assert.equal(floatsInSeawater(getItemWaterBody('tool_hammer')), true);
    }
    if (itemId === 'plastic') assert.equal(Boolean(drop.group.children[0].geometry.getAttribute('color')), true);
    held.dispose();
    drop.dispose();
  }
  assert.equal(signatures.size, 3);
  assert.equal(isSalvageItem('crate_block'), false);
});
