import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { DEFAULT_AVATAR_DNA } from '@drift/shared';
import { createServer } from 'vite';

test('local grip stays in the lower right at both FOV limits, binds item contact, and disposes', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FirstPersonHand } = await vite.ssrLoadModule('/src/engine/first-person-hand.ts');

  // The Node test exercises pivots, not texture painting; native Chrome covers real canvas/WebGL.
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) };
  t.after(() => { if (previousDocument) globalThis.document = previousDocument; else delete globalThis.document; });

  const originalFetch = globalThis.fetch;
  const OriginalRequest = globalThis.Request;
  globalThis.Request = class extends OriginalRequest {
    constructor(input, init) {
      super(typeof input === 'string' && input.startsWith('/') ? new URL(input, 'https://drift.test').href : input, init);
    }
  };
  const originalProgressEvent = globalThis.ProgressEvent;
  const asset = await readFile(new URL('../src/assets/first-person-right-hand.glb', import.meta.url));
  globalThis.fetch = (input, init) => (typeof input === 'string' ? input : input.url).includes('first-person-right-hand.glb')
    ? Promise.resolve(new Response(asset))
    : originalFetch(input, init);
  // Node has Fetch and Event, but some supported releases lack ProgressEvent.
  globalThis.ProgressEvent ??= class extends Event {
    constructor(type, init) {
      super(type);
      Object.assign(this, init);
    }
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    globalThis.Request = OriginalRequest;
    if (originalProgressEvent) globalThis.ProgressEvent = originalProgressEvent;
    else delete globalThis.ProgressEvent;
  });

  const camera = new PerspectiveCamera(75, 1.6, 0.1, 100);
  const hand = new FirstPersonHand(camera);
  camera.add(hand.group);
  hand.group.visible = true;
  const grip = hand.group.getObjectByName('first-person-grip');
  const frame = hand.group.getObjectByName('first-person-grip-frame');
  hand.setHeldItem('plank'); // Poses requested before the model has loaded still take effect.
  for (let i = 0; i < 50 && !grip.getObjectByName('hand_r'); i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  const wrist = grip.getObjectByName('hand_r');
  assert.ok(wrist?.isBone, 'licensed model has an articulated right wrist');
  const meshes = [];
  grip.traverse((node) => { if (node.isSkinnedMesh) meshes.push(node); });
  assert.equal(meshes.length, 1, 'palm and all digits share a single mesh');
  const [skin] = meshes;
  assert.ok(skin.geometry.hasAttribute('skinWeight'));
  assert.equal(skin.skeleton.bones.length, 16);
  for (const digit of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    assert.ok(grip.getObjectByName(`${digit}_01_r`).isBone);
    assert.equal(grip.getObjectByName(`${digit}_02_r`).parent.name, `${digit}_01_r`);
    assert.equal(grip.getObjectByName(`${digit}_03_r`).parent.name, `${digit}_02_r`);
  }
  const shape = () => skin.skeleton.bones.flatMap((bone) => bone.quaternion.toArray());
  const queuedSupport = shape();
  hand.setHeldItem(null);
  assert.notDeepEqual(shape(), queuedSupport);
  const before = shape();
  function render(view) {
    camera.fov = view;
    camera.updateProjectionMatrix();
    hand.syncProjection();
    hand.update(0.05, 0, false, false, false);
    camera.updateMatrixWorld(true);
    const ndc = wrist.getWorldPosition(new Vector3()).project(camera);
    assert.ok(ndc.x > 0.35 && ndc.x < 0.90);
    assert.ok(ndc.y < -0.35 && ndc.y > -0.95);
    assert.ok(new Box3().setFromObject(grip, true).max.z < -0.1);
    return ndc;
  }
  assert.ok(render(45).distanceTo(render(110)) < 0.001);
  hand.applyDNA({ ...DEFAULT_AVATAR_DNA, face: { ...DEFAULT_AVATAR_DNA.face, skinTone: '#ac7444' } });
  assert.equal(skin.material.color.getHexString(), 'ac7444');
  hand.setHeldItem('plank');
  assert.notDeepEqual(shape(), before);
  assert.deepEqual(shape(), queuedSupport);
  for (let i = 0; i < 4; i++) hand.update(0.05, 0, false, false, false);
  assert.ok(render(45).distanceTo(render(110)) < 0.001);

  const item = frame.children.find((object) => object !== grip).children[0];
  assert.ok(item.localToWorld(new Vector3(0.057, -0.116, -0.117))
    .distanceTo(frame.getWorldPosition(new Vector3())) < 1e-7);
  hand.setHeldItem(null);
  assert.equal(item.parent, null);
  assert.deepEqual(shape(), before);
  const styles = new Set();
  for (const held of [null, 'plank', 'plastic', 'tool_hammer']) {
    hand.setHeldItem(held);
    styles.add(JSON.stringify(shape()));
    camera.updateMatrixWorld(true);
    grip.traverse((object) => {
      if (!object.isMesh) return;
      assert.ok(object.geometry.getAttribute('normal').array.every(Number.isFinite), object.name);
      assert.ok(new Box3().setFromObject(object, true).max.z < -0.1, object.name);
    });
  }
  assert.equal(styles.size, 4);

  let disposed = false;
  skin.material.addEventListener('dispose', () => { disposed = true; });
  hand.dispose();
  assert.equal(disposed, true);
});
