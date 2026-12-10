import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAYER_SWIM_SURFACE_Y, stepPlayerPhysics } from '../dist/index.js';

const dt = 1 / 60;
const idle = { forward: 0, strafe: 0, jumpHeld: false, crouchActive: false, sprintRequested: false };
const space = { ...idle, jumpHeld: true };
const swimmer = (y = -8, vy = 0) => ({
  x: 0, y, z: 0, vx: 0, vy, vz: 0, yaw: 0,
  onRaft: false, swimming: true, leapingOutOfWater: false,
  posture: 'swim', moving: false, sprinting: false,
});
const step = (p, input) => stepPlayerPhysics(p, input, dt, null);

test('a tap gives a distinct instant kick, including when descending', () => {
  const p = swimmer();
  step(p, space);
  assert.ok(p.vy > 2, 'the kick should be felt on the first physics frame');
  const sinking = swimmer(-8, -1.2);
  step(sinking, space);
  assert.ok(sinking.vy > 1 && sinking.vy < p.vy, 'the kick opposes rather than erasing descent');
  const boosted = p.vy;
  for (let i = 0; i < 12; i++) step(p, idle);
  assert.ok(p.vy > 0 && p.vy < boosted, 'release coasts without applying another stroke');
  assert.ok(p.y > -7.72);
});

test('rapid tapping cannot stack kicks; a new kick is available after recovery', () => {
  const p = swimmer();
  step(p, space);
  for (let i = 0; i < 8; i++) {
    step(p, idle);
    step(p, space);
    assert.ok(p.vy < 2.6);
  }
  for (let i = 0; i < 18; i++) step(p, idle);
  const before = p.vy;
  step(p, space);
  assert.ok(p.vy - before > 1.9);
});

test('holding stays near cruise speed at depth, braking to a stable surface; dive overrides', () => {
  const p = swimmer();
  for (let i = 0; i < 30; i++) step(p, space);
  assert.ok(p.vy > 3.2 && p.vy < 3.5);
  const cruise = p.vy;
  for (let i = 0; i < 36; i++) step(p, space);
  assert.ok(Math.abs(p.vy - cruise) < 0.06);
  for (let i = 0; i < 210; i++) {
    step(p, i < 100 ? space : i % 2 ? idle : space);
    assert.ok(p.y <= PLAYER_SWIM_SURFACE_Y + 1e-8);
    assert.equal(p.swimming, true);
  }
  assert.ok(Math.abs(p.y - PLAYER_SWIM_SURFACE_Y) < 0.001);
  step(p, { ...space, crouchActive: true });
  assert.ok(p.vy < -0.4);
});
