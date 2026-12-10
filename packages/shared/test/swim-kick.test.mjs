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
    const before = p.vy, cooldown = p.swimKickCooldownS;
    step(p, space);
    assert.ok(p.vy - before < 0.7, 'held-speed thrust is allowed but there is no second impulsive kick');
    assert.ok(p.swimKickCooldownS < cooldown, 'rejected presses must not refresh the cooldown');
  }
  for (let i = 0; i < 18; i++) step(p, idle);
  const before = p.vy;
  step(p, space);
  assert.ok(p.vy - before > 1.9);
});

test('holding stays near cruise speed at depth, braking to a stable surface; dive overrides', () => {
  const p = swimmer();
  for (let i = 0; i < 30; i++) step(p, space);
  assert.ok(p.vy > 4.3 && p.vy < 4.45);
  const cruise = p.vy;
  for (let i = 0; i < 36; i++) step(p, space);
  assert.ok(Math.abs(p.vy - cruise) < 0.06);
  for (let i = 0; i < 250; i++) {
    step(p, i < 100 ? space : i % 2 ? idle : space);
    assert.ok(p.y <= PLAYER_SWIM_SURFACE_Y + 1e-8);
    assert.equal(p.swimming, true);
  }
  assert.ok(Math.abs(p.y - PLAYER_SWIM_SURFACE_Y) < 0.001);
  step(p, { ...space, crouchActive: true });
  assert.ok(p.vy < -0.4);
});


test('W and S follow opposite camera directions; strafe keeps its depth', () => {
  const down = swimmer(), back = swimmer(), side = swimmer();
  const lookPitch = -Math.PI / 4;
  for (let i = 0; i < 60; i++) {
    step(down, { ...idle, forward: 1, lookPitch });
    step(back, { ...idle, forward: -1, lookPitch });
    step(side, { ...idle, strafe: 1, lookPitch });
  }
  assert.ok(down.y < -9.5 && down.z < -1.5);
  assert.ok(back.y > -6.5 && back.z > 1.5);
  assert.ok(Math.abs(down.vy - down.vz) < 0.03 && Math.abs(back.vy - back.vz) < 0.03,
    'at 45 degrees vertical and horizontal components should match');
  assert.ok(side.x > 2.7 && Math.abs(side.y + 8) < 0.001);
});

test('Space and Ctrl override view pitch without disabling horizontal steering', () => {
  const rising = swimmer(), diving = swimmer(), straight = swimmer();
  for (let i = 0; i < 45; i++) {
    step(rising, { ...space, forward: 1, lookPitch: -1.3 });
    step(diving, { ...space, crouchActive: true, forward: 1, lookPitch: 1.3 });
    step(straight, { ...space, lookPitch: -1.3 });
  }
  assert.ok(rising.vy > 4.3 && Math.abs(rising.vy - straight.vy) < 0.001);
  assert.ok(diving.vy < -3.3 && rising.z < -1 && diving.z < -1);
  assert.ok(Math.abs(straight.z) < 0.001 && Math.abs(straight.x) < 0.001);
});

test('pitched movement treads at the surface and can steer back below it', () => {
  const p = swimmer(-5);
  for (let i = 0; i < 240; i++) {
    step(p, { ...idle, forward: 1, lookPitch: 1.3, sprintRequested: true });
    assert.ok(p.y <= PLAYER_SWIM_SURFACE_Y + 1e-8);
    assert.equal(p.swimming, true);
  }
  assert.ok(Math.abs(p.y - PLAYER_SWIM_SURFACE_Y) < 0.001);
  for (let i = 0; i < 45; i++) step(p, { ...idle, forward: 1, lookPitch: -Math.PI / 4 });
  assert.ok(p.y < PLAYER_SWIM_SURFACE_Y - 1);
});
