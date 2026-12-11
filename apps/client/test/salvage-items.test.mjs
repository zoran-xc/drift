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
  const { createFlotsamModel, createPlantFiberModel } = await vite.ssrLoadModule('/src/engine/flotsam-models.ts');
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
    assert.ok(size.y < size.z * (itemId === 'plastic' ? .53 : .4), 'drop stays low');
    const heldRadius = new THREE.Box3().setFromObject(held.group, true).getBoundingSphere(new THREE.Sphere()).radius;
    if (itemId === 'plank') {
      assert.ok(Math.abs(size.z - .98) < .01, 'loose board uses the world scale');
      assert.ok(heldRadius < .27, 'board stays hand-sized');
    }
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
      assert.ok([...new Set(png.pixels.values())].length >= 5, 'yellow shell fallback has distinct shading');
      const shard = drop.group.children[0];
      assert.ok(shard.geometry.getAttribute('color') && shard.geometry.getAttribute('uv'));
      assert.ok(shard.material.map?.isCanvasTexture);
      assert.ok(shard.material.roughness > .65);
      assert.ok(size.x > .60 && size.z > .43 && size.y > .17 && size.y < .23, 'torn jug retains a raised lip and handle');
      const colors = shard.geometry.getAttribute('color');
      for (let i = 0; i < colors.count; i++) assert.ok(colors.getX(i) > colors.getY(i) && colors.getY(i) > colors.getZ(i));
      assert.ok(heldRadius < .135, 'shell stays hand-sized');
      assert.equal(held.group.children[0].material.map, shard.material.map);
    }
    held.dispose();
    drop.dispose();
  }
  const { hasItemGrip } = await vite.ssrLoadModule('/src/engine/first-person-grip.ts');
  const { hasItemThumbnailModel } = await vite.ssrLoadModule('/src/assets/item-thumbnail.ts');
  for (const itemId of ['scrap', 'stone', 'raw_potato', 'raw_beet', 'cloth']) {
    assert.ok(isSalvageItem(itemId) && hasItemGrip(itemId) && hasItemThumbnailModel(itemId));
    const png = getItemPixelCanvas(itemId);
    assert.ok(png.pixels.size > 38);
    signatures.add(JSON.stringify([...png.pixels]));
    const drop = createSalvageItemModel(itemId, null, 'drop', true);
    const held = createSalvageItemModel(itemId, null, 'grip', false);
    t.after(drop.dispose);
    t.after(held.dispose);
    const bounds = new THREE.Box3().setFromObject(drop.group, true);
    assert.ok(bounds.getCenter(new THREE.Vector3()).length() < 1e-6, itemId);
    const size = bounds.getSize(new THREE.Vector3());
    assert.ok(size.y >= .038);
    assert.ok(Math.abs(drop.halfHeight - size.y / 2) < 1e-6);
    assert.ok(new THREE.Box3().setFromObject(held.group, true).getSize(new THREE.Vector3()).length() < .34);
    assert.ok(drop.group.children.every(mesh => mesh.material.userData.waterMaterial === getItemWaterBody(itemId).material));
    if (itemId === 'scrap') assert.ok(Math.abs(Math.max(size.x, size.z) - .8) < 1e-5);
  }
  assert.equal(signatures.size, 8);
  assert.equal(isSalvageItem('crate_block'), false);
  const leaf = createPlantFiberModel();
  const leafGeometry = leaf.group.children[0].geometry;
  leafGeometry.computeBoundingBox();
  assert.ok(Math.abs(leafGeometry.boundingBox.getSize(new THREE.Vector3()).z - .92) < .01);
  leaf.dispose();
  const wood = new THREE.Texture();
  const variants = Object.keys(FLOTSAM_VARIANTS);
  for (const kind of variants) {
    const model = createFlotsamModel(kind, wood);
    const bounds = new THREE.Box3().setFromObject(model.group, true);
    assert.ok(bounds.getCenter(new THREE.Vector3()).length() < 1e-6, kind);
    assert.ok(model.halfHeight > .01, kind);
    assert.ok(bounds.getSize(new THREE.Vector3()).lengthSq() > .02, kind);
    if (kind === 'leaf' || kind === 'leaf-pair' || kind === 'leaf-bundle') assert.equal(model.group.children.length, FLOTSAM_VARIANTS[kind].count);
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

test('floating salvage variants and parcel labels keep their stable true geometry', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createFlotsamModel, createPlantFiberModel } = await vite.ssrLoadModule('/src/engine/flotsam-models.ts');
  const { createDropParcelModel } = await vite.ssrLoadModule('/src/engine/drop-parcel-model.ts');
  const texture = new THREE.Texture();
  let textureDisposed = false;
  texture.addEventListener('dispose', () => { textureDisposed = true; });
  const used = [];
  const sample = (kind, n) => { const model = createFlotsamModel(kind, texture, n); used.push(model); return model.group; };
  t.after(() => { for (const model of used) model.dispose(); });
  const transforms = (group) => group.children.map(o => [...o.position.toArray(), ...o.rotation.toArray(), ...o.scale.toArray()]);
  assert.equal(sample('plank-pair', 0).children.length, 2, 'no rope geometry around a pair');
  assert.equal(sample('plank-bundle', 3).children.length, 3, 'no rope geometry around three pieces');
  assert.deepEqual(transforms(sample('plank-bundle', 2)), transforms(sample('plank-bundle', 8)));
  assert.notDeepEqual(transforms(sample('plank-bundle', 1)), transforms(sample('plank-bundle', 2)));

  const longSide = (group) => {
    const size = new THREE.Box3().setFromObject(group, true).getSize(new THREE.Vector3());
    return Math.max(size.x, size.z);
  };
  for (let variant = 0; variant < 8; variant++) {
    assert.ok(longSide(sample('plank', variant)) >= .8, 'every floating plank spans at least 80 cm');
    assert.ok(longSide(sample('leaf', variant)) >= .8, 'every floating leaf spans at least 80 cm');
    assert.ok(longSide(sample('plastic-bottle', variant)) >= .5, 'even crushed bottles span at least 50 cm');
  }
  const can = longSide(sample('plastic-can', 0));
  assert.ok(FLOTSAM_VARIANTS['plastic-can'].radius * 2 - can < .1, 'can collision keeps a small allowance');

  const body = (group) => group.children[0];
  const bottles = Array.from({ length: 8 }, (_, i) => sample('plastic-bottle', i));
  assert.equal(new Set(bottles.slice(0, 4).map(x => body(x).material.color.getHex())).size, 4);
  for (let i = 0; i < 4; i++) {
    const full = new THREE.Box3().setFromObject(bottles[i]).getSize(new THREE.Vector3());
    const crushed = new THREE.Box3().setFromObject(bottles[i + 4]).getSize(new THREE.Vector3());
    assert.ok(crushed.x < full.x * .96 && crushed.z > full.z, 'crushed body shortens and spreads sideways');
  }
  const jugs = Array.from({ length: 3 }, (_, i) => sample('plastic-jug', i));
  assert.equal(new Set(jugs.map(x => body(x).material.color.getHex())).size, 3);
  assert.equal(new Set(jugs.map(x => Array.from(body(x).geometry.attributes.position.array.slice(0, 60)).join(','))).size, 3);
  const fourthLeaf = createPlantFiberModel(4);
  assert.equal(fourthLeaf.group.children.length, 4);
  fourthLeaf.dispose();

  const parcel = createDropParcelModel(texture);
  const labels = parcel.group.children.filter(x => x.name === 'parcel-item-label');
  assert.equal(labels.length, 4);
  assert.ok(labels.every(x => x.children[1].material.map === texture));
  assert.ok(labels.every(x => x.children.every(mesh => mesh.userData.keepDry && !mesh.userData.pickupOutline)));
  assert.deepEqual(labels.map(x => x.rotation.y), [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]);
  const outlined = [];
  parcel.group.traverse(x => { if (x.userData.pickupOutline) outlined.push(x); });
  assert.equal(outlined.length, 1, 'only the cardboard outer surface pulses white');
  const box = new THREE.Box3().setFromObject(parcel.group);
  assert.ok(box.getCenter(new THREE.Vector3()).length() < 1e-6);
  assert.ok(Math.abs(box.getSize(new THREE.Vector3()).y / 2 - parcel.halfHeight) < 1e-6);
  parcel.dispose();
  assert.equal(textureDisposed, false, 'caller owns reusable icon texture');
});

test('approved broad leaf is hand-sized and pins at the existing stem grip', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createHeldPlantFiberModel } = await vite.ssrLoadModule('/src/engine/held-plant-fiber-model.ts');
  const { gripAnchorForItem } = await vite.ssrLoadModule('/src/engine/first-person-grip.ts');
  const model = createHeldPlantFiberModel(false, true);
  const worldModel = createHeldPlantFiberModel(true);
  t.after(model.dispose);
  t.after(worldModel.dispose);
  const meshes = model.group.children.filter((part) => part.isMesh);
  assert.equal(meshes.length, 3, 'leaf sheet plus two merged sets of colored veins');
  assert.ok(meshes.every(mesh => mesh.geometry.index && !mesh.castShadow));
  const grip = model.group.getObjectByName('held-leaf-grip').position;
  assert.deepEqual(grip.toArray(), gripAnchorForItem('palm_leaf'));
  assert.deepEqual(grip.toArray(), worldModel.group.getObjectByName('held-leaf-grip').position.toArray());
  assert.notDeepEqual(meshes[0].geometry.attributes.position.array, worldModel.group.children[0].geometry.attributes.position.array);
  const points = meshes[0].geometry.getAttribute('position');
  const point = new THREE.Vector3();
  let reach = 0;
  for (let i = 0; i < points.count; i++) reach = Math.max(reach, point.fromBufferAttribute(points, i).distanceTo(grip));
  assert.ok(reach > .36 && reach < .42, 'leaf stays hand-sized after centering its face');
});

test('crafted rope is one open braided coil, shared by the dropped and held models', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createResourceDropModel } = await vite.ssrLoadModule('/src/engine/resource-drop-model.ts');
  const { createHeldItemVisual } = await vite.ssrLoadModule('/src/engine/player-gear.ts');
  const { hasItemGrip } = await vite.ssrLoadModule('/src/engine/first-person-grip.ts');
  const { hasItemThumbnailModel } = await vite.ssrLoadModule('/src/assets/item-thumbnail.ts');
  assert.ok(hasItemGrip('rope'));
  assert.ok(hasItemThumbnailModel('rope'));
  for (const rope of [createResourceDropModel('rope', 1), createHeldItemVisual('rope', false)]) {
    t.after(rope.dispose);
    assert.equal(rope.group.name, 'rope-coil');
    assert.equal(rope.group.children.length, 1);
    const box = new THREE.Box3().setFromObject(rope.group, true);
    const size = box.getSize(new THREE.Vector3());
    assert.ok(size.x > .19 && size.x < .28 && size.y < .07 && size.z > .17);
    const positions = rope.group.children[0].geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) assert.ok(Math.hypot(positions.getX(i), positions.getZ(i)) > .04);
  }
});
