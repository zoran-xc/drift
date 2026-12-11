import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { CameraRig } from '../src/engine/camera-rig.js';
import { DebugCamera } from '../src/engine/debug-camera.js';

const center = new Vector3(1, 0, -2);

function setup() {
  const camera = new PerspectiveCamera(63, 1.6);
  camera.position.set(5, 3, 4);
  camera.lookAt(center);
  camera.zoom = 1.2;
  camera.updateProjectionMatrix();
  const debug = new DebugCamera();
  const distance = camera.position.distanceTo(center);
  const update = (dt = 0) => debug.update(camera, distance, dt);
  return { camera, debug, distance, update };
}

test('orbit preserves pivot, then fly look preserves eye and updates the pivot for the next orbit', () => {
  const { camera, debug, distance, update } = setup();
  const start = camera.position.clone();
  debug.drag(camera, distance, 'orbit', 200, 35, 600, false);
  update();
  assert.ok(camera.position.distanceTo(start) > 3);
  assert.ok(Math.abs(camera.position.distanceTo(center) - distance) < 1e-9);
  assert.ok(camera.getWorldDirection(new Vector3()).dot(center.clone().sub(camera.position).normalize()) > .99999);
  const eye = camera.position.clone(), rotation = camera.quaternion.clone();
  debug.drag(camera, distance, 'fly', 125, -45, 600, false);
  update();
  assert.ok(camera.position.distanceTo(eye) < 1e-9);
  assert.ok(camera.quaternion.angleTo(rotation) > .3);
  const newPivot = camera.getWorldDirection(new Vector3()).multiplyScalar(distance).add(eye);
  debug.drag(camera, distance, 'orbit', 125, 45, 600, false);
  update();
  assert.ok(Math.abs(camera.position.distanceTo(newPivot) - distance) < 1e-9);
  assert.ok(camera.getWorldDirection(new Vector3()).dot(newPivot.sub(camera.position).normalize()) > .99999);
});

test('pan and dolly translate without changing orientation or projection; wheel follows its cursor', () => {
  const { camera, debug, distance, update } = setup();
  const start = camera.position.clone(), rotation = camera.quaternion.clone();
  const projection = camera.projectionMatrix.clone();
  debug.drag(camera, distance, 'pan', 100, 20, 600, false);
  update();
  assert.ok(camera.position.distanceTo(start) > 1);
  const direction = camera.getWorldDirection(new Vector3());
  assert.ok(Math.abs(camera.position.clone().sub(start).dot(direction)) < 1e-9);
  const before = camera.position.clone();
  debug.drag(camera, distance, 'dolly', 100, 0, 600, false);
  update();
  assert.ok(camera.position.clone().sub(before).dot(direction) > 1);

  camera.updateMatrixWorld();
  const target = new Vector3(.4, .25, 0).unproject(camera);
  debug.scroll(camera, distance, -240, false, .4, .25);
  update();
  camera.updateMatrixWorld();
  const projected = target.project(camera);
  assert.ok(Math.abs(projected.x - .4) < 1e-9 && Math.abs(projected.y - .25) < 1e-9);
  assert.ok(camera.quaternion.equals(rotation));
  assert.ok(camera.projectionMatrix.equals(projection));
});

test('fly wheel only changes speed; arrows follow the aim, E rises, and releasing keys stops translation', () => {
  const { camera, debug, distance, update } = setup();
  const start = camera.position.clone();
  const forward = camera.getWorldDirection(new Vector3());
  debug.scroll(camera, distance, -240, true, .5, .5);
  assert.equal(update(), false);
  assert.ok(camera.position.equals(start));

  debug.key('ArrowUp', true);
  assert.equal(update(1), true);
  const delta = camera.position.clone().sub(start);
  assert.ok(delta.length() > 5);
  assert.ok(delta.normalize().dot(forward) > .99999);
  debug.releaseKeys();
  const idle = camera.position.clone();
  update(1);
  assert.ok(camera.position.equals(idle));

  debug.key('KeyE', true);
  debug.key('Shift', true);
  update(1);
  assert.ok(camera.position.y - idle.y > 25);
  debug.reset();
  assert.equal(update(1), false);
});

test('frame moves the pivot to the preview subject without changing view direction', () => {
  const { camera, debug, update } = setup();
  const rotation = camera.quaternion.clone();
  const subject = new Vector3(20, 4, -7);
  debug.frame(camera, subject, 5);
  assert.ok(update());
  assert.ok(camera.quaternion.equals(rotation));
  assert.ok(Math.abs(camera.position.distanceTo(subject) - 5) < 1e-9);
  assert.ok(camera.getWorldDirection(new Vector3()).dot(subject.sub(camera.position).normalize()) > .99999);
});


test('saved raft framing snaps both camera position and aim, then resumes smoothing', () => {
  const camera = new PerspectiveCamera(63, 1.6);
  const rig = new CameraRig();
  rig.syncInitial(camera);
  const raft = new Vector3(2250, 0, -3400);

  rig.updateSavedWorld(camera, raft, 2, 0, 0, true);
  assert.ok(camera.position.distanceTo(raft) < 7);
  const target = raft.clone().add(new Vector3(-Math.cos(.26) * 5.8 * .31, .45, Math.sin(.26) * 5.8 * .31));
  assert.ok(camera.getWorldDirection(new Vector3()).dot(target.sub(camera.position).normalize()) > .99999);

  const startX = camera.position.x;
  rig.updateSavedWorld(camera, raft.clone().add(new Vector3(2, 0, 0)), 2, .016, 0);
  assert.ok(camera.position.x > startX && camera.position.x < startX + 2);
});
