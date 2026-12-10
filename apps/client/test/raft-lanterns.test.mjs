import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createServer } from 'vite';

test('only nearby lanterns emit runtime lights, with one high-quality point shadow', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { RaftLanterns } = await vite.ssrLoadModule('/src/engine/raft-lanterns.ts');
  const pool = new RaftLanterns();
  t.after(() => pool.dispose());
  const boat = new THREE.Group();
  boat.position.set(25, 2, -7);
  boat.rotation.z = .15;
  boat.add(pool.group);
  [0, 2, 4, 7].forEach(x => pool.add(x, .11, 0, 1, 0));
  const eye = boat.localToWorld(new THREE.Vector3(2.1, 1.6, 0));
  const live = () => pool.group.children.filter(object => object.isPointLight && object.visible);
  for (const [quality, count, shadows] of [['low', 1, 0], ['medium', 2, 0], ['high', 3, 1]]) {
    pool.update(eye, quality);
    assert.equal(live().length, count);
    assert.equal(live().filter(light => light.castShadow).length, shadows);
    assert.equal(live()[0].position.x, 2);
    assert.equal(live()[0].decay, 2);
    assert.ok(live()[0].distance > 0 && live()[0].distance < 8);
  }
  const fixture = pool.group.children.find(object => object.isInstancedMesh);
  assert.equal(fixture.count, 4);
  pool.update(eye, 'high', false);
  assert.equal(live().length, 0);
  assert.equal(fixture.count, 4);
  pool.update(new THREE.Vector3(100, 2, 100), 'high');
  assert.equal(live().length, 0);
  pool.clear();
  assert.equal(fixture.count, 0);
});
