import assert from 'node:assert/strict';
import test from 'node:test';
import { createStarterShipConstruct, getSurfaceCurrent, isPositionOverRaft } from '@drift/shared';
import { recycleFlotsam, stepFloatingBody } from '../src/systems/flotsam-system.js';

test('surface current moves debris, near-surface swimmers shove it aside, and the hull deflects it', () => {
  const current = getSurfaceCurrent(24, 0);
  const body = { x: 5, z: 0, vx: 0, vz: 0 };
  const radius = 0.30;
  stepFloatingBody(body, radius, [], undefined, current, 0.05);
  assert.ok(body.x > 5 && body.z > 0);

  const swimmer = { x: 4.9, y: -0.5, z: 0, posture: 'swim' };
  stepFloatingBody(body, radius, [swimmer], undefined, current, 0.05);
  assert.ok(Math.hypot(body.x - swimmer.x, body.z - swimmer.z) >= 0.62 - 1e-8);
  assert.ok(body.vx > current.x);

  const submerged = { ...body, vx: 0, vz: 0 };
  const noContact = { ...submerged };
  stepFloatingBody(submerged, radius, [{ ...swimmer, y: -4 }], undefined, current, 0.05);
  stepFloatingBody(noContact, radius, [], undefined, current, 0.05);
  assert.deepEqual(submerged, noContact);

  const raft = createStarterShipConstruct();
  const pinned = { x: -1.1, z: 0.75, vx: 0, vz: 0 };
  const pushing = { ...swimmer, x: -1.2, z: 0.75 };
  stepFloatingBody(pinned, radius, [pushing], raft, current, 0.05);
  assert.ok(!isPositionOverRaft(raft, pinned.x, pinned.z, radius));
  assert.ok(Math.hypot(pinned.x - pushing.x, pinned.z - pushing.z) >= 0.62 - 1e-8);
  assert.ok(Math.abs(pinned.z - 0.75) > 0.1);

  const outflow = { x: 35, z: 44 };
  recycleFlotsam(outflow, { x: 12, z: 21 });
  assert.deepEqual(outflow, { x: -9, z: 0 });
});
