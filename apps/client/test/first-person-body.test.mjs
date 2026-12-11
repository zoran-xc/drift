import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Euler, PerspectiveCamera, Quaternion, Raycaster, SkinnedMesh, Vector3 } from 'three';
import { createServer } from 'vite';
import { createStarterShipConstruct, DEFAULT_AVATAR_DNA, DEFAULT_USER_SETTINGS, getPlayerEyeHeight, RAFT_DECK_TOP_Y } from '@drift/shared';

test('the local body uses player DNA and locomotion without head geometry or camera intersections', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FirstPersonBody } = await vite.ssrLoadModule('/src/engine/first-person-body.ts');
  const { createStylizedPlayerMesh, getPlayerAnimDebug, getPlayerHeadPivot, disposePlayerMesh } =
    await vite.ssrLoadModule('/src/engine/player-asset.ts');

  const { BASE_POSE_Y } = await vite.ssrLoadModule('/src/engine/humanoid-anatomy.ts');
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
    local.geometry.computeBoundingBox();
    full.geometry.computeBoundingBox();
    const geometry = local.geometry;
    const xyz = geometry.getAttribute('position');
    const skinIndex = geometry.getAttribute('skinIndex');
    const torsoVertices = Array.from({ length: xyz.count }, (_, i) => i)
      .filter(i => skinIndex.getX(i) === 1 && skinIndex.getY(i) === 0);
    assert.ok(torsoVertices.length > 0);
    assert.ok(Math.max(...torsoVertices.map(i => xyz.getY(i))) <= BASE_POSE_Y + 0.446 + 1e-6, local.name);
    assert.ok(geometry.groups.some(group => group.materialIndex === 4), 'arms use the regular avatar arm geometry');
    assert.ok(full.geometry.boundingBox.max.y > BASE_POSE_Y + 0.7, full.name);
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

  const feet = { x: 4, y: 0.44, z: 5 };
  const wave = { y: 0, roll: 0, pitch: 0 };
  const params = { dtSec: 1 / 60, timeSec: 1, phaseOffset: 0, moving: true,
    sprinting: false, facingYaw: 0.7 + Math.PI };
  const eye = () => getPlayerHeadPivot(body.group).localToWorld(new Vector3(0, 0.132, 0.098));
  for (const posture of ['stand', 'crouch', 'crouch-low', 'jump', 'swim', 'stand']) {
    for (let i = 0; i < 60; i++) {
      body.update(feet, { ...params, posture, onRaft: posture !== 'jump' }, null, wave);
      const socket = eye();
      assert.ok(Math.hypot(camera.position.x - socket.x, camera.position.z - socket.z) < 1e-7, posture);
    }
    assert.equal(body.group.visible, true);
    assert.equal(local.material[0].visible, posture !== 'swim');
    assert.equal(local.material[4].visible, true);
    if (posture === 'crouch') assert.ok(Math.abs(camera.position.y - feet.y - 1.15) < .01);
    if (posture === 'crouch-low') assert.ok(Math.abs(camera.position.y - feet.y - .81) < .01);
    if (posture === 'swim') {
      assert.equal(getPlayerAnimDebug(body.group).state, 'swim_move');
      assert.ok(Math.abs(camera.position.y - (feet.y + getPlayerEyeHeight('swim'))) < 1e-5);
      const behind = body.group.userData.playerRig.posePivot.getWorldPosition(new Vector3()).sub(camera.position);
      assert.ok(behind.dot(new Vector3(Math.sin(0.7), 0, Math.cos(0.7))) > 0.45);
    }
  }
  const raft = createStarterShipConstruct();
  raft.blocks['0,1,0'] = { typeId: 'crate', rotation: 0, hp: 100 };
  const low = { ...params, posture: 'crouch-low', onRaft: true, moving: false };
  body.update({ x: 0, y: RAFT_DECK_TOP_Y, z: 0 }, low, raft, wave);
  const under = camera.position.y;
  assert.ok(under < RAFT_DECK_TOP_Y + .94, 'first frame never moves the camera through the ceiling');
  for (let i = 0; i < 45; i++) body.update({ x: 0, y: RAFT_DECK_TOP_Y, z: 0 }, low, raft, wave);
  assert.ok(getPlayerHeadPivot(body.group).localToWorld(new Vector3(0, .214, 0)).y < RAFT_DECK_TOP_Y + 1,
    'the tall avatar bends at the waist and knees sufficiently to fit');
  const lowEye = camera.position.y;
  const rigPosture = body.group.userData.playerRig;
  const lowKnee = rigPosture.leftKneePivot.rotation.x;
  const lowAnkle = Math.abs(rigPosture.leftAnklePivot.rotation.x);
  const lowHip = rigPosture.posePivot.position.y;
  assert.ok(rigPosture.bodyPivot.rotation.x > 1.3, 'torso folds close to horizontal');
  body.update({ x: 1.2, y: RAFT_DECK_TOP_Y, z: 0 }, { ...low, posture: 'crouch' }, raft, wave);
  assert.ok(camera.position.y > lowEye && camera.position.y < RAFT_DECK_TOP_Y + 1.15, 'eye rises gradually beyond the roof');
  for (let i = 0; i < 60; i++) body.update({ x: 1.2, y: RAFT_DECK_TOP_Y, z: 0 }, { ...low, posture: 'crouch' }, raft, wave);
  assert.ok(lowKnee < rigPosture.leftKneePivot.rotation.x, 'deeper crouch straightens the knees');
  assert.ok(lowAnkle < Math.abs(rigPosture.leftAnklePivot.rotation.x), 'deeper crouch straightens the ankles');
  assert.ok(lowHip > rigPosture.posePivot.position.y, 'hips sit higher in the folded pose');
  for (let i = 0; i < 90; i++) body.update(feet, { ...params, posture: 'stand', onRaft: true }, null, wave);

  const stand = { ...params, posture: 'stand', dtSec: 0 };
  body.update(feet, stand, null, wave, 0);
  const neutralEye = camera.position.clone();
  const head = getPlayerHeadPivot(body.group);
  const neck = head.getWorldPosition(new Vector3());
  const forward = head.localToWorld(new Vector3(0, 0, 1)).sub(neck).normalize();
  body.update(feet, stand, null, wave, -1.5);
  const down = camera.position.clone().sub(neutralEye);
  assert.ok(down.y < -0.05 && down.dot(forward) > 0.04);
  assert.ok(Math.abs(neck.distanceTo(neutralEye) - neck.distanceTo(camera.position)) < 1e-7);
  body.update(feet, stand, null, wave, 0);
  assert.ok(camera.position.distanceTo(neutralEye) < 1e-7);

  assert.deepEqual(local.material[0].clippingPlanes, null);
  // Probe just behind the front of the chest from above: the first hit must be its top, not legs.
  const rig = body.group.userData.playerRig;
  body.group.updateMatrixWorld(true);
  local.computeBoundingSphere();
  const chest = rig.bodyPivot.localToWorld(new Vector3(0, 0.446, 0.012));
  const rayOrigin = rig.bodyPivot.localToWorld(new Vector3(0, 0.7, 0.012));
  const ray = new Raycaster(rayOrigin, chest.clone().sub(rayOrigin).normalize(), 0.1, 1);
  const [hit] = ray.intersectObject(local);
  assert.ok(hit && hit.point.distanceTo(chest) < 0.05, 'closed body hides legs through the chest');

});

test('camera levels the horizon by default and optionally follows the full platform tilt', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { FirstPersonController } = await vite.ssrLoadModule('/src/engine/player-controller.ts');
  const previous = [globalThis.window, globalThis.document];
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const camera = new PerspectiveCamera();
  const controller = new FirstPersonController({}, camera, DEFAULT_USER_SETTINGS);
  t.after(() => {
    controller.dispose();
    [globalThis.window, globalThis.document] = previous;
  });
  const tilt = new Quaternion().setFromEuler(new Euler(0.38, 0, 1.9));
  const neutral = new Quaternion().setFromEuler(new Euler(-0.2, 0.9, 0, 'YXZ'));
  controller.setPose({ x: 0, y: 0.44, z: 0, yaw: 0.9, pitch: -0.2 });
  const eye = new Vector3(1, 2, 3);
  camera.position.copy(eye);
  controller.updateCamera(tilt, 0, 1);
  assert.ok(camera.quaternion.angleTo(neutral) < 1e-7);
  assert.deepEqual(camera.position.toArray(), eye.toArray());
  controller.applySettings({ ...DEFAULT_USER_SETTINGS, controls: {
    ...DEFAULT_USER_SETTINGS.controls, lockHorizon: false,
  } });
  controller.updateCamera(tilt, 0, 1);
  assert.ok(camera.quaternion.angleTo(tilt.clone().multiply(neutral)) < 1e-7);
  controller.applySettings(DEFAULT_USER_SETTINGS);
  controller.updateCamera(tilt, 0, 1);
  assert.ok(camera.quaternion.angleTo(neutral) < 1e-7);
});

test('looking down bends at the waist and lowers the raised hook and rope hands in the view', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const document = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) };
  t.after(() => { globalThis.document = document; return vite.close(); });
  const { FirstPersonBody } = await vite.ssrLoadModule('/src/engine/first-person-body.ts');
  const camera = new PerspectiveCamera(77, 16 / 10, .05, 50);
  const body = new FirstPersonBody(camera);
  t.after(() => body.dispose());
  const rig = body.group.userData.playerRig;
  const leftHand = body.group.getObjectByName('avatar-left-hand');
  const pose = { dtSec: 1 / 60, timeSec: 1, phaseOffset: 0, moving: false, sprinting: false, facingYaw: Math.PI, onRaft: false };
  const wave = { y: 0, roll: 0, pitch: 0 };
  const sample = (pitch, posture = 'stand') => {
    for (let i = 0; i < 60; i++) body.update({ x: 0, y: 0, z: 0 }, { ...pose, posture }, null, wave, pitch);
    camera.rotation.set(pitch, 0, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    return {
      waist: rig.bodyPivot.rotation.x,
      arm: rig.rightArmPivot.rotation.x,
      right: rig.handSocket.getWorldPosition(new Vector3()).project(camera).y,
      left: leftHand.getWorldPosition(new Vector3()).project(camera).y,
    };
  };

  body.setHeldItem('tool_plastic_hook', true);
  const forward = sample(0);
  const shaft = new Vector3(1, 0, 0).applyQuaternion(rig.handSocket.getWorldQuaternion(camera.quaternion.clone()));
  assert.ok(shaft.y > .9, 'hook sits upright in the first-person grip');
  for (const pitch of [-Math.PI / 6, -Math.PI / 4]) {
    const down = sample(pitch);
    assert.ok(down.waist > forward.waist + .12);
    assert.ok(down.right < forward.right - .1 && down.left < forward.left - .1, JSON.stringify(down));
  }
  assert.ok(Math.abs(sample(0).waist - forward.waist) < 1e-6, 'look must not accumulate in the rig');

  const crouchForward = sample(0, 'crouch');
  const crouchDown = sample(-.38, 'crouch');
  assert.ok(crouchDown.right < crouchForward.right && crouchDown.left < crouchForward.left);
  let visibleHook = false;
  const vertex = new Vector3();
  body.group.getObjectByName('plastic-hook').traverse((mesh) => {
    if (!mesh.isMesh || visibleHook) return;
    const points = mesh.geometry.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      mesh.localToWorld(vertex.fromBufferAttribute(points, i)).project(camera);
      if (Math.abs(vertex.x) < 1 && Math.abs(vertex.y) < 1 && Math.abs(vertex.z) < 1) {
        visibleHook = true;
        break;
      }
    }
  });
  assert.ok(visibleHook, 'the crouched hook remains in the view at a moderate downward angle');

  body.hookCharge = 1;
  assert.equal(sample(0).arm, sample(-Math.PI / 4).arm, 'full backswing keeps its authored joint angle');
  body.hookCharge = 0;
  body.setHeldItem(null, true);
  assert.ok(Math.abs(sample(0).arm - sample(-Math.PI / 4).arm) < 1e-5, 'empty arms hang naturally');
  assert.ok(Math.abs(sample(0, 'swim').waist - sample(-Math.PI / 4, 'swim').waist) < 1e-5, 'swim pose is unchanged');
});

test('swimming stows the rope and frees the left stroke without removing the selected hook', async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const document = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {} }) }) };
  t.after(() => { globalThis.document = document; return vite.close(); });
  const { createStylizedPlayerMesh, disposePlayerMesh, setPlayerHeldItem, getPlayerHookRopeOrigin,
    updatePlayerLocomotionAnimation, updatePlayerHookHands } = await vite.ssrLoadModule('/src/engine/player-asset.ts');
  for (const firstPerson of [true, false]) {
    const body = createStylizedPlayerMesh({ firstPerson });
    t.after(() => disposePlayerMesh(body));
    setPlayerHeldItem(body, 'tool_plastic_hook');
    const coil = body.getObjectByName('hook-rope-coil-mount');
    const rope = body.getObjectByName('hook-rope');
    const rig = body.userData.playerRig;
    const out = new Vector3();
    const update = (posture, moving = false, active = false) => {
      updatePlayerLocomotionAnimation(body, { posture, moving, dtSec: 1 / 60, timeSec: 1, phaseOffset: 0 });
      updatePlayerHookHands(body, 1 / 60, 0, active, posture === 'swim');
    };
    update('stand');
    assert.ok(coil.visible && rope.visible && getPlayerHookRopeOrigin(body, out));
    update('swim', true, true);
    assert.ok(!coil.visible && !rope.visible && !rig.handSocket.visible && !getPlayerHookRopeOrigin(body, out));
    update('swim');
    assert.ok(rig.handSocket.visible && body.getObjectByName('plastic-hook'));
    const angles = new Set();
    for (let i = 0; i < 90; i++) {
      update('swim', true);
      angles.add(rig.leftArmPivot.rotation.x.toFixed(1));
      assert.ok(!coil.visible && !rope.visible);
    }
    assert.ok(angles.size > 8, 'free left arm can complete the stroke');
    update('stand');
    assert.ok(coil.visible && rope.visible && getPlayerHookRopeOrigin(body, out));
  }
});
