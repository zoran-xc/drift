import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Box3, Euler, PerspectiveCamera, Quaternion, Vector3 } from 'three';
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
  const { FirstPersonGrip, gripAnchorForItem, hasItemGrip } = await vite.ssrLoadModule('/src/engine/first-person-grip.ts');
  const { HAND_LENGTH_M, FEMALE_ANATOMY } = await vite.ssrLoadModule('/src/engine/humanoid-anatomy.ts');

  // The Node test exercises pivots, not texture painting; native Chrome covers real canvas/WebGL.
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, quadraticCurveTo() {},
    fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }),
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  }) }) };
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
  hand.group.visible = true;
  const settledItem = (id) => {
    hand.setHeldItem(id);
    for (let i = 0; i < 6; i++) hand.update(.05, 0, false, false, false);
  };
  const shape = () => skin.skeleton.bones.flatMap((bone) => bone.quaternion.toArray());
  const queuedSupport = shape();
  settledItem(null);
  assert.notDeepEqual(shape(), queuedSupport);
  const openGrip = shape();
  hand.playAction('pickup');
  for (let i = 0; i < 26; i++) hand.update(1 / 60, 0, false, false, false);
  assert.notDeepEqual(shape(), openGrip, 'empty pickup blends the authored finger pinch');
  for (let i = 0; i < 30; i++) hand.update(1 / 60, 0, false, false, false);
  assert.deepEqual(shape(), openGrip);
  const before = shape();
  function render(view) {
    camera.fov = view;
    camera.updateProjectionMatrix();
    hand.syncProjection();
    hand.update(0, 0, false, false, false);
    camera.updateMatrixWorld(true);
    const ndc = wrist.getWorldPosition(new Vector3()).project(camera);
    assert.ok(ndc.x > 0.35 && ndc.x < 0.90);
    assert.ok(ndc.y < -0.35 && ndc.y > -0.95);
    assert.ok(new Box3().setFromObject(grip, true).max.z < -0.1);
    return ndc;
  }
  assert.ok(render(45).distanceTo(render(110)) < 0.001);
  const wristMount = grip.getObjectByName('first-person-licensed-right-hand').parent;
  const palmFacingCamera = () => {
    camera.updateMatrixWorld(true);
    const palm = new Vector3(0, 0, 1).transformDirection(wristMount.matrixWorld);
    const towardCamera = camera.getWorldPosition(new Vector3())
      .sub(wristMount.localToWorld(new Vector3(-.055, 0, 0))).normalize();
    return palm.dot(towardCamera);
  };
  for (const fov of [45, 75, 110]) {
    render(fov);
    assert.ok(palmFacingCamera() > .65, 'the empty right palm faces the first-person camera');
  }
  hand.applyDNA({ ...DEFAULT_AVATAR_DNA, face: { ...DEFAULT_AVATAR_DNA.face, skinTone: '#ac7444' } });
  assert.equal(skin.material.color.getHexString(), 'ac7444');
  settledItem('plank');
  assert.notDeepEqual(shape(), before);
  assert.deepEqual(shape(), queuedSupport);
  assert.ok(palmFacingCamera() > 0, 'the plank rests on the palm side');
  for (let i = 0; i < 4; i++) hand.update(0.05, 0, false, false, false);
  assert.ok(render(45).distanceTo(render(110)) < 0.001);

  const item = frame.children.find((object) => object !== grip).children[0];
  const heldPlank = item.localToWorld(new Vector3(...gripAnchorForItem('plank')));
  assert.ok(wristMount.worldToLocal(heldPlank).distanceTo(new Vector3(-.090, .021, .024)) < 1e-6);
  settledItem(null);
  assert.equal(item.parent, null);
  assert.deepEqual(shape(), before);
  // Across the real animation poses the wrist's first ring tracks the actual
  // joint, and a visible item's contact follows the same transform every frame.
  const sleeve = grip.getObjectByName('first-person-forearm-extension');
  assert.equal(wristMount.parent, sleeve.parent);
  assert.equal(wristMount.isBone, true);
  const palmPoint = new Vector3();
  const relativeRingX = () => {
    camera.updateMatrixWorld(true);
    const edge = palmPoint.fromBufferAttribute(sleeve.geometry.getAttribute('position'), 0);
    return wristMount.worldToLocal(sleeve.localToWorld(edge)).x;
  };
  const emptyRingX = relativeRingX();
  const itemMount = frame.children.find((object) => object !== grip);
  hand.setHeldItem('tool_hammer');
  for (let i = 0; i < 16; i++) {
    hand.update(1 / 60, 0, false, false, false);
    assert.ok(Math.abs(relativeRingX() - emptyRingX) < .000001);
    const held = itemMount.children[0];
    if (held) {
      const center = held.localToWorld(new Vector3(...gripAnchorForItem('tool_hammer')));
      const localCenter = wristMount.worldToLocal(center.clone());
      assert.ok(localCenter.distanceTo(new Vector3(-.0812, .002, .0468)) < 1e-6,
        'tool shaft stays inside the same hand-local grip on every rendered frame');
      assert.ok(palmFacingCamera() > .5, 'the palm stays turned toward the player as the hammer rises');
    }
  }
  assert.equal(itemMount.children.length, 1);

  // Evaluate the actual deformed skin against the real rectangular bevelled
  // handle. Each fingertip contributes contact, not only a single mesh anchor.
  const timber = itemMount.children[0];
  const rawHandleRotation = new Quaternion().setFromEuler(new Euler(.12, -.28, -.14)).invert();
  const modelCenter = new Vector3(...gripAnchorForItem('tool_hammer'));
  const positions = skin.geometry.getAttribute('position');
  const weights = skin.geometry.getAttribute('skinWeight');
  const joints = skin.geometry.getAttribute('skinIndex');
  const closest = new Map();
  for (let i = 0; i < positions.count; i++) {
    const point = skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld);
    timber.worldToLocal(point).sub(modelCenter).applyQuaternion(rawHandleRotation);
    let dominant = 0;
    for (let j = 1; j < 4; j++) {
      if (weights.getComponent(i, j) > weights.getComponent(i, dominant)) dominant = j;
    }
    const bone = skin.skeleton.bones[joints.getComponent(i, dominant)].name;
    const x = Math.abs(point.x) - .0205, z = Math.abs(point.z) - .0195;
    const distance = Math.hypot(Math.max(0, x), Math.max(0, z)) + Math.min(0, Math.max(x, z)) - .003;
    closest.set(bone, Math.min(closest.get(bone) ?? Infinity, distance));
  }
  for (const name of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    const distance = closest.get(`${name}_03_r`);
    assert.ok(Math.abs(distance) < .004, `${name} fingertip contacts the bevel within 4 mm (got ${distance})`);
  }
  assert.ok(Math.min(...closest.values()) > -.004, 'no deformed hand vertex penetrates deeper than 4 mm');
  // The profile itself follows the straight hand tangent up to the forearm:
  // no old hard-coded rising or falling centreline turning at the thenar.
  const rings = sleeve.geometry.getAttribute('position');
  for (let i = 2; i < rings.count / 32; i++) {
    const sum = new Vector3();
    for (let j = 0; j < 32; j++) sum.add(new Vector3().fromBufferAttribute(rings, i * 32 + j));
    sum.multiplyScalar(1 / 32).sub(wristMount.position);
    assert.ok(Math.hypot(sum.y, sum.z) < .0025, 'forearm rings share the wrist centerline');
  }
  const styles = new Set();
  const smallItems = ['tool_hammer', 'plank', 'plastic', 'palm_leaf', 'stone', 'scrap_metal', 'debug_wand'];
  const noGrip = [null, 'foundation_block', 'crate_block', 'pillar_block', 'unknown_future_item'];
  for (const held of smallItems) {
    settledItem(held);
    assert.ok(hasItemGrip(held));
    styles.add(JSON.stringify(shape()));
    assert.equal(itemMount.children.length, 1, held);
    camera.updateMatrixWorld(true);
    for (const object of [grip, itemMount.children[0]]) {
      object.traverse((part) => {
        if (!part.isMesh) return;
        assert.ok(part.geometry.getAttribute('normal').array.every(Number.isFinite), held);
        assert.ok(new Box3().setFromObject(part, true).max.z < -.1, `${held} respects the camera near plane`);
      });
    }
  }
  assert.equal(styles.size, smallItems.length, 'the seven small items have separately fitted finger poses');
  for (const held of noGrip) {
    settledItem(held);
    assert.ok(!hasItemGrip(held));
    assert.equal(itemMount.children.length, 0, held);
    assert.deepEqual(shape(), before, `${held} keeps a relaxed bare hand`);
  }

  // Both body views share an anatomically right canonical grip, not the
  // left-facing surface implied by the asset's pre-transform bone name.
  const right = new FirstPersonGrip(false, false);
  const left = new FirstPersonGrip(false, true);
  for (let i = 0; i < 50 && !left.group.getObjectByName('hand_r'); i++) await new Promise(resolve => setImmediate(resolve));
  const at = (rig, name) => rig.group.getObjectByName(name).getWorldPosition(new Vector3());
  assert.ok(at(right, 'hand_r').length() < 1e-7);
  assert.ok(at(right, 'index_01_r').y > at(right, 'pinky_01_r').y);
  assert.ok(at(left, 'index_01_r').y < at(left, 'pinky_01_r').y);
  assert.ok(at(right, 'middle_03_r').z > at(right, 'middle_01_r').z, 'right fingers curl toward canonical +Z palm');
  let bodySkin;
  right.group.traverse(node => { if (node.isSkinnedMesh) bodySkin = node; });
  const projectedLength = () => {
    right.group.updateMatrixWorld(true);
    const vertex = new Vector3();
    let minX = 0;
    for (let i = 0; i < bodySkin.geometry.getAttribute('position').count; i++) {
      bodySkin.getVertexPosition(i, vertex).applyMatrix4(bodySkin.matrixWorld);
      minX = Math.min(minX, vertex.x);
    }
    return -minX;
  };
  assert.ok(Math.abs(projectedLength() - HAND_LENGTH_M) < .0005);
  right.applyDNA({ ...DEFAULT_AVATAR_DNA, gender: 'female' });
  assert.ok(Math.abs(projectedLength() - HAND_LENGTH_M * FEMALE_ANATOMY.handScale[1]) < .0005);
  left.dispose();
  right.dispose();

  let disposed = false;
  skin.material.addEventListener('dispose', () => { disposed = true; });
  hand.dispose();
  assert.equal(disposed, true);
});
