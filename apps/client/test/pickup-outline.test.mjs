import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createServer } from 'vite';

test('pickup outlines the nominated mesh in white, brightens nearby, and detaches with focus', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { PickupOutline } = await vite.ssrLoadModule('/src/engine/pickup-outline.ts');
  const outline = new PickupOutline();
  const world = new THREE.Group(), model = new THREE.Group();
  const geo = new THREE.BoxGeometry(.3, .3, .4);
  const mat = new THREE.MeshStandardMaterial();
  const body = new THREE.Mesh(geo, mat);
  const label = new THREE.Mesh(geo, mat);
  label.userData.pickupOutline = false;
  body.position.x = .15;
  model.add(body, label);
  world.add(model);
  world.position.set(-2, 0, 1);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-2, 0, 5);
  outline.update(model, camera);
  assert.equal(outline.mesh.parent, model);
  assert.equal(outline.mesh.children.length, 1, 'the label is not a second outline');
  const line = outline.mesh.children[0];
  assert.equal(line.material.color.getHex(), 0xffffff);
  assert.ok(Math.abs(line.matrix.elements[12] - .15) < 1e-8);
  assert.ok(line.geometry.getAttribute('position').count > 0);
  const faint = line.material.opacity;
  camera.position.z = 1.6;
  outline.update(model, camera);
  assert.ok(line.material.opacity > faint);
  outline.update(null, camera);
  assert.equal(outline.mesh.parent, null);
  assert.equal(outline.mesh.children.length, 0);
  assert.equal(model.children.length, 2);
  outline.dispose();
  mat.dispose();
  geo.dispose();
});
