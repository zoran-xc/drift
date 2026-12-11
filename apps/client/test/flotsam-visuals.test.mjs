import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { FLOTSAM_SEEDS, createInitialWorldSnapshot, getShipFlagLocal } from '@drift/shared';
import { createServer } from 'vite';

test('flag uses the authoritative local anchor and animated cloth stays attached to its pole', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { flagEntryDistance } = await vite.ssrLoadModule('/src/engine/flag-through-water.ts');
  const span = 2, waterDepth = .7, height = 2;
  const entry = flagEntryDistance(span, waterDepth, height);
  const remaining = span - entry;
  assert.ok(entry < span * waterDepth / (waterDepth + height));
  assert.ok(Math.abs(1.333 * entry / Math.hypot(entry, waterDepth) - remaining / Math.hypot(remaining, height)) < .004);
  const { RaftFlag } = await vite.ssrLoadModule('/src/engine/raft-flag.ts');
  const flag = new RaftFlag(new THREE.Texture());
  t.after(() => flag.dispose());
  const raft = createInitialWorldSnapshot({ name: 'Flag example' }).constructs[0];
  const anchor = getShipFlagLocal(raft);
  flag.sync(raft);
  assert.ok(anchor && flag.group.visible);
  assert.deepEqual(flag.group.position.toArray(), [anchor.x, anchor.y, anchor.z]);
  const cloth = flag.group.getObjectByName('red-cloth-pennant');
  const stick = flag.group.getObjectByName('flagpole-glow-stick');
  assert.ok(stick?.isMesh && stick.position.y > 1.9);
  assert.ok(stick.geometry.parameters.radiusTop <= .012 && stick.geometry.parameters.height > .2);
  assert.ok(stick.material.emissiveIntensity > 0 && stick.material.emissiveIntensity < .6);
  let castsLight = false;
  flag.group.traverse(node => { castsLight ||= !!node.isLight; });
  assert.equal(castsLight, false);
  const attrs = cloth.geometry.getAttribute('position');
  const join = [...attrs.array.slice(0, 12)];
  const end = attrs.getZ(attrs.count - 1);
  flag.update(.364, .75);
  assert.deepEqual([...attrs.array.slice(0, 12)], join, 'fabric edge stays on pole');
  assert.notEqual(attrs.getZ(attrs.count - 1), end, 'loose tip flies');
  assert.ok(attrs.array.every(Number.isFinite));
  assert.equal(new THREE.Box3().setFromObject(flag.group, true).max.y > 1.9, true);
  assert.equal(flag.group.getObjectsByProperty('name', 'red-cloth-pennant').length, 1);
  assert.ok(Math.abs(cloth.parent.rotation.y) < 1e-9);
  flag.update(.364, .75, Math.PI / 2, 12);
  assert.ok(Math.abs(cloth.parent.rotation.y + Math.PI / 2) < 1e-9, 'fabric extends in view-local wind direction');
  assert.deepEqual([...attrs.array.slice(0, 12)], join);
  flag.sync({ ...raft, kind: "base", shipCore: undefined, blocks: {} });
  assert.equal(flag.group.visible, false);
});

test('extended server slots render lazily and can be picked up without appearing on the menu', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FlotsamAmbience } = await vite.ssrLoadModule('/src/engine/flotsam-ambience.ts');
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    createRadialGradient: () => ({ addColorStop() {} }), beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillRect() {},
  }) }) };
  t.after(() => previous === undefined ? delete globalThis.document : Object.assign(globalThis, {document:previous}));
  const ambience = new FlotsamAmbience();
  t.after(() => ambience.dispose());
  const index = FLOTSAM_SEEDS.length + 5;
  const slots = Array.from({ length: index + 1 }, () => ({ x: 0, z: 0, active: false, kind: 'leaf', generation: 1 }));
  slots[index].active = true;
  ambience.setRoomPositions(slots);
  const eye = new THREE.PerspectiveCamera(75, 1.5);
  eye.position.set(0, 1, 2);
  eye.lookAt(0, 0, 0);
  ambience.update(.016, 0, 0, 1, true, () => 0, eye, 800);
  assert.equal(ambience.group.children.filter(o => o.visible).length, 1);
  assert.equal(ambience.group.children.length, FLOTSAM_SEEDS.length + 1, 'inactive extended slots create no meshes');
  assert.equal(ambience.getFocused(eye).id, `flotsam:${index}:1`);
  const surfaceY = ambience.group.children.find(o => o.visible).position.y;
  slots[index].generation = 2;
  slots[index].surfaceOffset = -2;
  slots[index].emerging = true;
  ambience.update(.016, 0, 0, 1, true, () => 0, eye, 800);
  const emerging = ambience.group.children.find(o => o.visible);
  assert.ok(Math.abs(emerging.position.y - (surfaceY - 2)) < .001, 'a new object starts below the sea');
  assert.equal(ambience.getFocused(eye), null, 'emerging objects are not interactable');
  slots[index].surfaceOffset = 0;
  ambience.update(.016, 0, 0, 1, true, () => 0, eye, 800);
  assert.ok(emerging.position.y > surfaceY - 2 && emerging.position.y < surfaceY, 'the same object rises smoothly');
  slots[index].emerging = false;
  ambience.update(1, 0, 0, 1, true, () => 0, eye, 800);
  assert.equal(ambience.group.children.find(o => o.visible), emerging);
  assert.equal(ambience.getFocused(eye).id, `flotsam:${index}:2`);
  slots[index].generation = 3;
  slots[index].x = 3;
  ambience.update(.016, 0, 0, 1, true, () => 0, eye, 800);
  assert.equal(ambience.getFocused(eye), null);
  assert.equal(ambience.group.children.find(o => o.visible).position.x, 3, 'new generation never slides in from old position');
  ambience.update(.016, 0, 0, 1, false, () => 0, eye, 800);
  assert.equal(ambience.group.children.filter(o => o.visible).length, FLOTSAM_SEEDS.length);
});

test('floating cargo has meter-scale silhouettes and exactly five barrel looks', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { createFloatingSalvageModel } = await vite.ssrLoadModule('/src/engine/floating-salvage-models.ts');
  const metrics = (kind, look = 0) => {
    const model = createFloatingSalvageModel(kind, new THREE.Texture(), look);
    const box = new THREE.Box3().setFromObject(model.group, true);
    assert.ok(box.getCenter(new THREE.Vector3()).length() < 1e-6);
    assert.ok(model.group.children.every(mesh => mesh.geometry.attributes.position.array.every(Number.isFinite)));
    model.dispose();
    return box.getSize(new THREE.Vector3());
  };
  const barrel = Array.from({ length: 5 }, (_, i) => metrics('barrel', i));
  for (const size of barrel) assert.ok(size.x < 1 && size.z < 1 && size.y >= 1.2 && size.y <= 1.25);
  assert.equal(new Set(barrel.map(size => size.x.toFixed(3))).size, 5);
  assert.ok(metrics('cargo-crate').z >= .98 && metrics('cargo-crate').z <= 1.02);
  assert.ok(metrics('long-crate').z >= 1.98 && metrics('long-crate').z <= 2.02);
  assert.ok(metrics('leafy-trunk').x >= 1.55 && metrics('leafy-trunk').x <= 1.7);
  assert.ok(metrics('drift-sofa').x > 1.5);
});
