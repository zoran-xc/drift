import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, SkinnedMesh, Vector3 } from 'three';
import { createServer } from 'vite';
import { DEFAULT_AVATAR_DNA } from '@drift/shared';

test('the local body uses player DNA and locomotion without head geometry or camera intersections', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FirstPersonBody } = await vite.ssrLoadModule('/src/engine/first-person-body.ts');
  const { createStylizedPlayerMesh, getPlayerAnimDebug, disposePlayerMesh } =
    await vite.ssrLoadModule('/src/engine/player-asset.ts');

  const camera = new PerspectiveCamera();
  camera.position.set(4, 2, 5);
  camera.rotation.set(-1.45, 0.7, 0, 'YXZ');
  const body = new FirstPersonBody(camera);
  const normalAvatar = createStylizedPlayerMesh();
  t.after(() => { body.dispose(); disposePlayerMesh(normalAvatar); });

  const meshes = (root) => root.children.filter((child) => child instanceof SkinnedMesh);
  assert.equal(meshes(body.group).length, 2);
  for (const local of meshes(body.group)) {
    const full = meshes(normalAvatar).find((mesh) => mesh.name === local.name);
    assert.ok(local.geometry.getAttribute('position').count < full.geometry.getAttribute('position').count);
    assert.deepEqual(full.material[0].clippingPlanes, null);
  }

  const dna = {
    ...DEFAULT_AVATAR_DNA,
    gender: 'female',
    proportions: { ...DEFAULT_AVATAR_DNA.proportions, heightScale: 1.15 },
    face: { ...DEFAULT_AVATAR_DNA.face, skinTone: '#ab7956' },
  };
  body.applyDNA(dna);
  const local = meshes(body.group).find((mesh) => mesh.visible);
  assert.equal(local.name, 'female-skinned-body');
  assert.equal(local.material[0].color.getHexString(), 'ab7956');
  assert.equal(body.group.scale.y, 1.15);

  body.update(0.44, {
    dtSec: 1 / 60, timeSec: 1, phaseOffset: 0, moving: true, sprinting: false, posture: 'swim',
  });
  assert.equal(getPlayerAnimDebug(body.group).state, 'swim_move');
  assert.ok(body.group.position.y < 0.44 && body.group.position.y > 0.20);
  assert.equal(body.group.rotation.y, camera.rotation.y + Math.PI);
  const [plane] = local.material[0].clippingPlanes;
  assert.ok(plane.distanceToPoint(camera.position) < -0.19);
  const floorAhead = camera.getWorldDirection(new Vector3()).add(camera.position);
  assert.ok(plane.distanceToPoint(floorAhead) > 0.7);
});
