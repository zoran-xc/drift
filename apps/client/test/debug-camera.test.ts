import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { DebugCamera } from '../src/engine/debug-camera.js';

test('debug camera moves horizontally in the direction of the current view', () => {
  const camera = new PerspectiveCamera();
  camera.position.set(2, 3, 4);
  camera.lookAt(8, 0, 4);
  const debug = new DebugCamera();
  assert.equal(debug.update(camera, 1), false);

  debug.key('KeyW', true);
  assert.ok(debug.update(camera, 1));
  assert.ok(Math.abs(camera.position.x - 7) < 1e-9);
  assert.equal(camera.position.y, 3);

  debug.key('KeyD', true);
  const start = camera.position.clone();
  debug.update(camera, 1);
  assert.ok(Math.abs(camera.position.distanceTo(start) - 5) < 1e-9);
  assert.ok(camera.position.z > start.z);
  debug.releaseKeys();
  const end = camera.position.clone();
  debug.update(camera, 1);
  assert.deepEqual(camera.position.toArray(), end.toArray());
});

test('right drag keeps the eye fixed, clamps pitch, and zoom resets on exit', () => {
  const camera = new PerspectiveCamera();
  camera.position.set(2, 3, 4);
  camera.zoom = 1.2;
  const debug = new DebugCamera();
  debug.rotate(camera, 100, 10000);
  debug.scroll(camera, -50000);
  debug.update(camera, .1);
  assert.deepEqual(camera.position.toArray(), [2, 3, 4]);
  assert.equal(camera.zoom, 3.5);
  assert.ok(Math.abs(camera.quaternion.x) < 1);
  debug.reset(camera);
  assert.equal(camera.zoom, 1.2);
  assert.equal(debug.update(camera, 1), false);
});
