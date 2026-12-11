import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Vector3 } from 'three';
import { createServer } from 'vite';

test('body-rig arms follow locomotion, item transitions, a single strike and a free-hand pickup', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FirstPersonBody } = await vite.ssrLoadModule('/src/engine/first-person-body.ts');
  const { gripAnchorForItem } = await vite.ssrLoadModule('/src/engine/first-person-grip.ts');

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

  const camera = new PerspectiveCamera(75, 1.6, .1, 100);
  const body = new FirstPersonBody(camera);
  t.after(() => body.dispose());
  const right = body.group.getObjectByName('avatar-right-hand');
  const left = body.group.getObjectByName('avatar-left-hand');
  const { rightArmPivot, leftArmPivot, handSocket } = body.group.userData.playerRig;
  for (let i = 0; i < 50 && !right.getObjectByName('hand_r'); i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(right.parent.name, 'r_forearm');
  assert.equal(left.parent.name, 'l_forearm');
  assert.equal(handSocket.parent, right);
  assert.equal(camera.children.length, 0);
  assert.equal(body.group.getObjectByName('first-person-forearm-extension'), undefined);
  assert.ok(right.getObjectByName('hand_r')?.isBone);
  const neutralThumb = right.getObjectByName('thumb_01_r').quaternion.clone();
  const dtSec = 1 / 60;
  let timeSec = 0;
  const advance = (count, { posture = 'stand', moving = false, blocked = false, pitch = 0, tap } = {}) => {
    for (let i = 0; i < count; i++) {
      timeSec += dtSec;
      body.update({ x: 0, y: .5, z: 0 }, {
        timeSec, dtSec, phaseOffset: 0, posture, moving, sprinting: false,
        facingYaw: Math.PI, stepDistance: moving ? 2 * dtSec : 0,
      }, null, { y: 0, pitch: 0, roll: 0 }, pitch, blocked);
      tap?.(i);
    }
  };
  const item = () => body.group.userData.heldItemState.itemId;
  advance(45);
  assert.ok(Math.abs(rightArmPivot.rotation.x) < .1, 'empty right arm rests naturally');
  const idleAngle = rightArmPivot.rotation.x;
  advance(17, { moving: true });
  assert.ok(Math.abs(rightArmPivot.rotation.x - idleAngle) > .1, 'empty locomotion still swings the real arm');

  assert.equal(body.playAction('pickup'), true);
  advance(17);
  assert.ok(right.getObjectByName('thumb_01_r').quaternion.angleTo(neutralThumb) > .04);
  advance(20);
  assert.ok(right.getObjectByName('thumb_01_r').quaternion.angleTo(neutralThumb) < 1e-6);
  body.setHeldItem('tool_hammer');
  advance(8);
  assert.equal(item(), null, 'no hammer before the hand reaches the hip');
  advance(20);
  assert.equal(item(), 'tool_hammer');
  assert.equal(handSocket.children.length, 1);
  const gripCenter = () => handSocket.children[0].localToWorld(new Vector3(...gripAnchorForItem('tool_hammer')))
    .distanceTo(handSocket.getWorldPosition(new Vector3()));

  let hitCount = 0;
  assert.equal(body.playAction('interact', () => hitCount++), true);
  advance(10, { moving: true, pitch: -.62, tap: () => assert.ok(gripCenter() < 1e-6) });
  assert.equal(hitCount, 0, 'backswing is not contact');
  assert.ok(rightArmPivot.rotation.x < -.74);
  advance(8, { moving: true, pitch: -.62, tap: () => assert.ok(gripCenter() < 1e-6) });
  assert.equal(hitCount, 1, 'contact occurs exactly once during the strike');
  advance(12, { moving: true });
  assert.equal(hitCount, 1);

  assert.equal(body.playAction('pickup'), true);
  advance(15);
  assert.ok(leftArmPivot.rotation.x < -.75, 'use the free left arm without releasing the hammer');
  assert.equal(item(), 'tool_hammer');
  advance(19);

  body.setHeldItem('plank');
  advance(5);
  body.setHeldItem('palm_leaf');
  assert.equal(item(), 'tool_hammer', 'stow the old object before showing another');
  const swaps = [];
  advance(30, { tap: () => swaps.push(item()) });
  assert.ok(swaps.includes(null));
  assert.ok(!swaps.includes('plank'), 'intermediate highlights never put an old queued item in hand');
  assert.equal(item(), 'palm_leaf');
  body.setHeldItem(null, true);
  assert.equal(handSocket.children.length, 0, 'actual inventory removal ejects the model immediately');

  const finger = right.getObjectByName('middle_02_r');
  const neutralFinger = finger.quaternion.clone();
  body.setHeldItem('stone', true);
  const cupped = neutralFinger.angleTo(finger.quaternion);
  body.setHeldItem('tool_plastic_hook', true);
  const hollow = neutralFinger.angleTo(finger.quaternion);
  body.setHeldItem(null, true);
  assert.equal(body.playAction('interact'), true);
  advance(4);
  const fist = neutralFinger.angleTo(finger.quaternion);
  assert.ok(fist > hollow && hollow > cupped && cupped > .1, JSON.stringify({ fist, hollow, cupped }));
  advance(30);
  assert.ok(neutralFinger.angleTo(finger.quaternion) < 1e-6);
  const handMaterials = [];
  right.traverse(part => { if (part.isSkinnedMesh) handMaterials.push(part.material); });
  assert.ok(handMaterials.length > 0 && handMaterials.every(material => material.roughness >= .9 && material.metalness === 0));

  body.setHeldItem('tool_hammer', true);
  advance(45, { posture: 'swim', moving: true });
  const carryArm = rightArmPivot.rotation.x;
  const freeArm = leftArmPivot.rotation.x;
  advance(11, { posture: 'swim', moving: true });
  assert.ok(Math.abs(rightArmPivot.rotation.x - carryArm) < .05, 'occupied swim hand does not stroke');
  assert.ok(Math.abs(leftArmPivot.rotation.x - freeArm) > .1, 'empty swim arm still strokes');
  assert.equal(item(), 'tool_hammer');
  assert.ok(gripCenter() < 1e-6);
});
