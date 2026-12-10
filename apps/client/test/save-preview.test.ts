import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialWorldSnapshot, getSnapshotWorldTimeMs } from '@drift/shared';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { CameraRig } from '../src/engine/camera-rig.js';
import { OceanAtmosphere } from '../src/engine/ocean-atmosphere.js';

test('saved menu preview retains the chosen night while visual waves animate', () => {
  const save = { ...createInitialWorldSnapshot({ name: 'Night', worldSeed: 11 }), dayTime: 0.75 };
  const at = getSnapshotWorldTimeMs(save);
  const ocean = new OceanAtmosphere();
  ocean.seed = save.worldSeed;
  ocean.update(0.1, 1, false, 0, at);
  const firstWave = ocean.waveTime;
  const weather = ocean.weatherTime;
  assert.ok(Math.abs(ocean.hour) < 1e-7);
  assert.equal(ocean.daylight, 0);
  ocean.update(0.1, 50, false, 0, at);
  assert.ok(Math.abs(ocean.hour) < 1e-7);
  assert.equal(ocean.weatherTime, weather);
  assert.notEqual(ocean.waveTime, firstWave);
  assert.equal(save.dayTime, 0.75);
});

test('wide saved menu preview frames the raft to the right of the screen center', () => {
  const camera = new PerspectiveCamera(72, 16 / 9, 0.1, 420);
  const point = new Vector3(33, 0, -18);
  const rig = new CameraRig();
  rig.updateSavedWorld(camera, point, 4, 2, 1);
  camera.updateMatrixWorld();
  const projected = point.clone().project(camera);
  assert.ok(projected.x > 0.2 && projected.x < 0.95, `raft center: ${projected.x}`);
});

test('menu portrait turns toward the same camera even on a rotated raft', () => {
  const raft = new Group();
  raft.position.set(4, 0, -3);
  raft.rotation.y = 1.8;
  const avatar = new Group();
  raft.add(avatar);
  const camera = new PerspectiveCamera();
  camera.position.set(9, 4, 5);
  const view = raft.worldToLocal(camera.position.clone());
  avatar.rotation.y = Math.atan2(view.x, view.z) + Math.PI;
  new CameraRig().faceMenuPortrait(camera, avatar, 2);
  const actual = new Vector3(Math.sin(avatar.rotation.y), 0, Math.cos(avatar.rotation.y));
  assert.ok(actual.dot(view.setY(0).normalize()) > 0.9);
});
