import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { DebugCamera } from '../src/engine/debug-camera.js';

test('WASD moves the orbit center in screen-relative directions without changing altitude', () => {
  const camera = new PerspectiveCamera();
  camera.position.set(2, 3, 4);
  camera.lookAt(8, 0, 4);
  const debug = new DebugCamera();
  assert.equal(debug.update(camera, 8, 1), false);

  debug.key('KeyW', true);
  assert.ok(debug.update(camera, 8, 1));
  assert.ok(Math.abs(camera.position.x - 7) < 1e-9);
  assert.equal(camera.position.y, 3);

  debug.key('KeyD', true);
  const start = camera.position.clone();
  debug.update(camera, 8, 1);
  assert.ok(Math.abs(camera.position.distanceTo(start) - 5) < 1e-9);
  assert.ok(camera.position.z > start.z);
  debug.releaseKeys();
  const end = camera.position.clone();
  debug.update(camera, 8, 1);
  assert.deepEqual(camera.position.toArray(), end.toArray());
});

test('drag keeps the center framed; scrolling changes distance without touching the projection', () => {
  const camera = new PerspectiveCamera(63);
  const center = new Vector3(1, 0, -2);
  camera.position.set(5, 3, 4);
  camera.lookAt(center);
  camera.zoom = 1.2;
  camera.updateProjectionMatrix();
  const projection = camera.projectionMatrix.clone();
  const cameraStart = camera.position.clone();
  const startDistance = camera.position.distanceTo(center);
  const facingCenter = () => camera.getWorldDirection(new Vector3())
    .dot(center.clone().sub(camera.position).normalize());
  const debug = new DebugCamera();
  debug.rotate(camera, startDistance, 100, 35);
  debug.update(camera, startDistance, .1);
  assert.ok(camera.position.distanceTo(cameraStart) > 3);
  assert.ok(Math.abs(camera.position.distanceTo(center) - startDistance) < 1e-9);
  assert.ok(facingCenter() > .99999);
  const rotation = camera.quaternion.clone();
  debug.scroll(camera, startDistance, -240);
  debug.update(camera, startDistance, .1);
  assert.ok(camera.position.distanceTo(center) < startDistance * .7);
  assert.ok(facingCenter() > .99999);
  assert.ok(camera.quaternion.equals(rotation));
  assert.equal(camera.fov, 63);
  assert.equal(camera.zoom, 1.2);
  assert.ok(camera.projectionMatrix.equals(projection));
  debug.reset();
  assert.equal(debug.update(camera, startDistance, 1), false);
});
