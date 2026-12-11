import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Vector3 } from 'three';
import { DEFAULT_AVATAR_DNA } from '@drift/shared';
import { createServer } from 'vite';

test('full-body avatar uses two independent authored hands mounted on the forearm bones', async (t) => {
  const asset = await readFile(new URL('../src/assets/first-person-right-hand.glb', import.meta.url));
  const previousFetch = globalThis.fetch;
  const PreviousRequest = globalThis.Request;
  const PreviousProgressEvent = globalThis.ProgressEvent;
  const previousDocument = globalThis.document;
  globalThis.Request = class extends PreviousRequest {
    constructor(input, init) {
      super(typeof input === 'string' && input.startsWith('/') ? new URL(input, 'https://drift.test') : input, init);
    }
  };
  globalThis.fetch = (input, init) => (typeof input === 'string' ? input : input.url).includes('first-person-right-hand.glb')
    ? Promise.resolve(new Response(asset))
    : previousFetch(input, init);
  globalThis.ProgressEvent ??= class extends Event {
    constructor(type, init) {
      super(type);
      Object.assign(this, init);
    }
  };
  globalThis.document = { createElement: () => ({ getContext: () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, quadraticCurveTo() {},
    fillRect() {}, createRadialGradient: () => ({ addColorStop() {} }),
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
  }) }) };
  t.after(() => {
    globalThis.fetch = previousFetch;
    globalThis.Request = PreviousRequest;
    if (PreviousProgressEvent) globalThis.ProgressEvent = PreviousProgressEvent;
    else delete globalThis.ProgressEvent;
    if (previousDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
  });
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());

  const { applyAvatarDNA, createStylizedPlayerMesh, disposePlayerMesh, setPlayerHeldItem } =
    await vite.ssrLoadModule('/src/engine/player-asset.ts');
  const player = createStylizedPlayerMesh();
  const bodyOnly = createStylizedPlayerMesh({ firstPerson: true });
  t.after(() => {
    disposePlayerMesh(player);
    disposePlayerMesh(bodyOnly);
  });

  const left = player.getObjectByName('avatar-left-hand');
  const right = player.getObjectByName('avatar-right-hand');
  assert.equal(left.parent.name, 'l_forearm');
  assert.equal(right.parent.name, 'r_forearm');
  assert.equal(bodyOnly.getObjectByName('avatar-right-hand').parent.name, 'r_forearm');
  assert.equal(bodyOnly.getObjectByName('avatar-left-hand').parent.name, 'l_forearm');

  for (let i = 0; i < 100 && (!left.getObjectByName('hand_r') || !right.getObjectByName('hand_r')); i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  const skin = (mount) => {
    let found;
    mount.traverse((node) => { if (node.isSkinnedMesh) found = node; });
    assert.ok(found?.skeleton.bones.length === 16);
    assert.equal(mount.getObjectByName('first-person-forearm-extension'), undefined);
    return found;
  };
  const leftSkin = skin(left);
  const rightSkin = skin(right);
  assert.equal(leftSkin.geometry, rightSkin.geometry);
  assert.notEqual(leftSkin.skeleton, rightSkin.skeleton);
  const world = (mount, name) => mount.getObjectByName(name).getWorldPosition(new Vector3());
  const mirrorError = (a, b) => new Vector3(-a.x, a.y, a.z).distanceTo(b);
  assert.ok(mirrorError(world(left, 'thumb_03_r'), world(right, 'thumb_03_r')) < 1e-5);
  assert.ok(world(right, 'thumb_03_r').z > world(right, 'hand_r').z);

  const leftThumb = left.getObjectByName('thumb_01_r');
  const rightThumb = right.getObjectByName('thumb_01_r');
  const leftRest = leftThumb.quaternion.clone();
  const rightRest = rightThumb.quaternion.clone();
  setPlayerHeldItem(player, 'tool_hammer');
  assert.ok(leftThumb.quaternion.equals(leftRest));
  assert.ok(rightThumb.quaternion.angleTo(rightRest) > 0.1);
  const { gripAnchorForItem } = await vite.ssrLoadModule('/src/engine/first-person-grip.ts');
  const socket = player.userData.playerRig.handSocket;
  assert.equal(socket.parent, right, 'held item follows the same forearm and wrist frame as the fingers');
  const sleeve = right.getObjectByName('avatar-wrist-transition');
  assert.ok(sleeve?.geometry);
  assert.equal(sleeve.parent, right.getObjectByName('hand-wrist-joint').parent);
  const { FOREARM_JOIN_DEPTH, FOREARM_JOIN_SIDES, MALE_ANATOMY, forearmJoinRing } =
    await vite.ssrLoadModule('/src/engine/humanoid-anatomy.ts');
  const join = forearmJoinRing(MALE_ANATOMY);
  const section = sleeve.geometry.getAttribute('position');
  for (let i = section.count - FOREARM_JOIN_SIDES; i < section.count; i++) {
    const v = new Vector3().fromBufferAttribute(section, i);
    assert.ok(Math.abs(v.x - FOREARM_JOIN_DEPTH) < 1e-6);
    assert.ok(Math.abs((v.y / join.rz) ** 2 + (v.z / join.rx) ** 2 - 1) < 1e-6);
  }
  const itemGrip = socket.children[0].localToWorld(new Vector3(...gripAnchorForItem('tool_hammer')));
  assert.ok(itemGrip.distanceTo(socket.getWorldPosition(new Vector3())) < 1e-7);
  setPlayerHeldItem(player, null);
  assert.ok(rightThumb.quaternion.equals(rightRest));

  for (const id of ['plank', 'plastic', 'palm_leaf', 'tool_hammer', 'stone', 'scrap', 'nail', 'raw_potato', 'raw_beet', 'cloth']) {
    setPlayerHeldItem(player, id);
    assert.equal(socket.children.length, 1, id);
    assert.ok(rightThumb.quaternion.angleTo(rightRest) > .1, id);
    const contact = socket.children[0].localToWorld(new Vector3(...gripAnchorForItem(id)));
    assert.ok(contact.distanceTo(socket.getWorldPosition(new Vector3())) < 1e-7, id);
  }
  for (const id of ['foundation_block', 'crate_block', 'pillar_block', 'scrap_metal', 'debug_wand', 'deck_lantern_item']) {
    setPlayerHeldItem(player, id);
    assert.equal(socket.children.length, 0, id);
    assert.ok(rightThumb.quaternion.equals(rightRest), id);
  }

  const wristY = right.position.y;
  applyAvatarDNA(player, {
    ...DEFAULT_AVATAR_DNA,
    gender: 'female',
    face: { ...DEFAULT_AVATAR_DNA.face, skinTone: '#9a654b' },
  });
  assert.notEqual(right.position.y, wristY);
  assert.equal(rightSkin.material.color.getHexString(), '9a654b');
  assert.equal(leftSkin.material.color.getHexString(), '9a654b');
});
