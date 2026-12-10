import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createServer } from 'vite';
import { FLOTSAM_SEEDS, FLOTSAM_VARIANTS, floatsInSeawater, getItemWaterBody } from '@drift/shared';

test('drift salvage has distinct inventory art and solid held/dropped geometry', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createSalvageItemModel, isSalvageItem } = await vite.ssrLoadModule('/src/engine/salvage-item-models.ts');
  const { createFlotsamModel } = await vite.ssrLoadModule('/src/engine/flotsam-models.ts');
  const { FlotsamAmbience } = await vite.ssrLoadModule('/src/engine/flotsam-ambience.ts');
  const { getItemPixelCanvas } = await vite.ssrLoadModule('/src/assets/pixel-sprites.ts');
  const previous = globalThis.document;
  globalThis.document = {
    createElement: () => {
      const pixels = new Map();
      const canvas = { pixels, getContext: () => context };
      const context = {
        createRadialGradient: () => ({ addColorStop() {} }),
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        fillRect(x, y, w, h) {
          if (canvas.width !== 16) return;
          assert.ok(x >= 0 && x + w <= 16 && y >= 0 && y + h <= 16);
          for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) pixels.set(j * 16 + i, this.fillStyle);
        },
      };
      return canvas;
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
    if (itemId === 'plastic') {
      const shard = drop.group.children[0];
      assert.ok(shard.geometry.getAttribute('color') && shard.geometry.getAttribute('uv'));
      assert.ok(shard.material.map?.isCanvasTexture);
      assert.ok(shard.material.roughness > .65);
      assert.ok(size.x > .25 && size.z > .25 && size.y < .075);
      assert.equal(held.group.children[0].material.map, shard.material.map);
    }
    held.dispose();
    drop.dispose();
  }
  assert.equal(signatures.size, 3);
  assert.equal(isSalvageItem('crate_block'), false);
  const wood = new THREE.Texture();
  const variants = Object.keys(FLOTSAM_VARIANTS);
  for (const kind of variants) {
    const model = createFlotsamModel(kind, wood);
    const bounds = new THREE.Box3().setFromObject(model.group, true);
    assert.ok(bounds.getCenter(new THREE.Vector3()).length() < 1e-6, kind);
    assert.ok(model.halfHeight > .01, kind);
    assert.ok(bounds.getSize(new THREE.Vector3()).lengthSq() > .02, kind);
    if (kind.startsWith('leaf')) assert.equal(model.group.children.length, FLOTSAM_VARIANTS[kind].count);
    model.dispose();
  }
  const sea = new FlotsamAmbience();
  const eye = new THREE.PerspectiveCamera(75, 1.5);
  eye.position.set(0, 1, 2);
  eye.lookAt(0, 0, 0);
  const bodies = FLOTSAM_SEEDS.map((seed) => ({ ...seed, active: false, generation: 0 }));
  bodies[0] = { x: 0, z: 0, kind: 'leaf-bundle', active: true, generation: 4 };
  sea.setRoomPositions(bodies);
  sea.update(.016, 0, 0, 1, true, () => 0, eye, 800);
  const focus = sea.getFocused(eye);
  assert.deepEqual([focus.id, focus.itemId, focus.count], ['flotsam:0:4', 'palm_leaf', 3]);
  assert.equal(sea.group.children.filter(child => child.visible).length, 1);
  bodies[0].active = false;
  sea.update(.016, 0, 0, 1, true, () => 0, eye, 800);
  assert.equal(sea.getFocused(eye), null);
  assert.equal(sea.group.children.some(child => child.visible), false);
  sea.dispose();
});
