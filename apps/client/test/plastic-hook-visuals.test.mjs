import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Camera, Scene, Vector3 } from 'three';

function center(position, row) {
  const point = new Vector3();
  for (let i = 0; i < 6; i++) {
    const v = row * 7 + i;
    point.x += position.getX(v);
    point.y += position.getY(v);
    point.z += position.getZ(v);
  }
  return point.divideScalar(6);
}

test('hook rolls gently on release, rocks with waves, and tips its claw down only with a catch', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, watch: null },
  });
  t.after(() => vite.close());
  const { PlasticHookVisuals } = await vite.ssrLoadModule('/src/engine/plastic-hook-visuals.ts');
  const { createRopeCoilModel } = await vite.ssrLoadModule('/src/engine/rope-coil-model.ts');
  const coil = createRopeCoilModel(false);
  t.after(() => coil.dispose());
  const grip = coil.group.getObjectByName('rope-coil-grip').position;
  const freeEnd = coil.group.getObjectByName('rope-coil-tail').position;
  const box = coil.group.children[0].geometry.boundingBox;
  // Local +X becomes world-up in the hand; the rope end should leave beside
  // the bundle, not protrude vertically through the fingers.
  assert(grip.x - box.getCenter(new Vector3()).x > .065);
  assert(Math.abs(freeEnd.x - grip.x) < .012);
  const exit = coil.group.getObjectByName('rope-coil-exit-direction').position.clone().normalize();
  assert(Math.abs(exit.length() - 1) < 1e-6);
  const { HookRope } = await vite.ssrLoadModule('/src/engine/hook-rope.ts');
  const connected = new HookRope();
  t.after(() => connected.dispose());
  const ropeStart = new Vector3(), tangent = new Vector3(.25, -.4, .88).normalize();
  connected.update(ropeStart, new Vector3(.48, -.05, .1), .13, tangent);
  const joined = connected.mesh.geometry.getAttribute('position');
  assert(center(joined, 0).distanceTo(ropeStart) < 1e-5);
  assert(center(joined, 1).normalize().dot(tangent) > .91);
  assert(Math.abs(new Vector3().fromBufferAttribute(joined, 0).length() - .008) < 1e-5);


  const scene = new Scene(), camera = new Camera();
  const visuals = new PlasticHookVisuals(scene);
  t.after(() => visuals.dispose());
  const anchor = new Vector3(0, 1.6, 0);
  const player = { userId: 'player', hookPhase: 'air', hookX: 3, hookY: 2, hookZ: -4 };
  let tide = 0, slopeX = 0, slopeZ = 0;
  const surface = (x, z) => tide + slopeX * (x - player.hookX) + slopeZ * (z - player.hookZ);
  const update = () => visuals.update([player], 'player', camera, .05, surface, (id, out) => {
    assert.equal(id, 'player');
    out.copy(anchor);
    return true;
  });

  update();
  const hook = scene.getObjectByName('plastic-hook');
  const rope = scene.getObjectByName('hook-rope');
  for (const part of ['hook-wood-grip', 'hook-offset-spine', 'hook-woven-wrap', 'hook-flat-beak', 'hook-cord-eye']) {
    assert(hook.getObjectByName(part)?.isMesh, part);
  }
  assert(!hook.children.some(child => /bottle|float/i.test(child.name)));

  const shaft = new Vector3(1, 0, 0).applyQuaternion(hook.quaternion);
  const clawCurve = new Vector3(0, 0, 1).applyQuaternion(hook.quaternion);
  assert(shaft.y < -.12 && shaft.y > -.45);
  assert(clawCurve.y > -.4);
  const release = hook.quaternion.clone();
  for (let frame = 0; frame < 4; frame++) update();
  const releaseRoll = release.angleTo(hook.quaternion);
  assert(releaseRoll > .06 && releaseRoll < .2);
  const positions = rope.geometry.getAttribute('position');
  const normals = rope.geometry.getAttribute('normal'), indices = rope.geometry.getIndex();
  const a = new Vector3().fromBufferAttribute(positions, indices.getX(0));
  const b = new Vector3().fromBufferAttribute(positions, indices.getX(1)).sub(a);
  const c = new Vector3().fromBufferAttribute(positions, indices.getX(2)).sub(a);
  assert(b.cross(c).dot(new Vector3().fromBufferAttribute(normals, indices.getX(0))) > 0);
  assert(Math.abs(a.distanceTo(anchor) - .012) < 1e-5);
  assert(center(positions, 0).distanceTo(anchor) < 1e-5);

  anchor.x = -.4;
  player.hookY = 1.6;
  update();
  assert.equal(rope.geometry.getAttribute('position'), positions);
  assert(center(positions, 0).distanceTo(anchor) < 1e-5);
  const tail = hook.getObjectByName('hook-rope-tail');
  const end = tail ? tail.getWorldPosition(new Vector3()) : hook.localToWorld(new Vector3(-.194, 0, -.05));
  assert(center(positions, 28).distanceTo(end) < 1e-5);
  assert(center(positions, 14).y < (anchor.y + end.y) / 2 - .1);

  player.hookPhase = 'water';
  for (let frame = 0; frame < 12; frame++) update();
  assert(Math.abs(hook.position.y - .055) < 1e-3);
  const calm = hook.quaternion.clone();
  assert(Math.abs(shaft.set(1, 0, 0).applyQuaternion(calm).y) < .02);
  assert(Math.abs(clawCurve.set(0, 0, 1).applyQuaternion(calm).y) < .02);

  tide = .08;
  slopeX = .18;
  slopeZ = -.11;
  for (let frame = 0; frame < 10; frame++) update();
  assert(Math.abs(hook.position.y - .135) < 1e-3);
  assert(shaft.set(1, 0, 0).applyQuaternion(hook.quaternion).y > .12);
  assert(hook.quaternion.angleTo(calm) < .35);
  assert(center(positions, 28).distanceTo(tail.getWorldPosition(new Vector3())) < 1e-5);

  player.hookHasCatch = true;
  update();
  assert(clawCurve.set(0, 0, 1).applyQuaternion(hook.quaternion).y > -.95, 'the catch transition is eased');
  for (let frame = 0; frame < 12; frame++) update();
  assert(shaft.set(1, 0, 0).applyQuaternion(hook.quaternion).y < -.1);
  assert(clawCurve.set(0, 0, 1).applyQuaternion(hook.quaternion).y < -.95);
  assert(center(positions, 28).distanceTo(tail.getWorldPosition(new Vector3())) < 1e-5);
  visuals.update([], 'player', camera, .05, surface);
  assert.equal(scene.children.length, 0);
});
