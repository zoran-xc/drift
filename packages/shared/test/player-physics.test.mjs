import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GAME_CONFIG,
  RAFT_DECK_TOP_Y,
  WATER_SURFACE_Y,
  createStarterShipConstruct,
  getRaftSpawnPoint,
  resolveRaftMovement,
  stepPlayerPhysics,
} from '../dist/index.js';
import { SEA_WATER_DENSITY_KG_M3 } from '../dist/world/buoyancy.js';

const raft = createStarterShipConstruct();
const neutral = { forward: 0, strafe: 0, jumpHeld: false, crouchActive: false, sprintRequested: false };
const dt = 1 / 60;

function player(overrides = {}) {
  return {
    ...getRaftSpawnPoint(raft),
    vx: 0, vy: 0, vz: 0, yaw: 0,
    onRaft: true, swimming: false, leapingOutOfWater: false,
    posture: 'stand', moving: false, sprinting: false,
    ...overrides,
  };
}

test('ground accelerates and brakes while a jump retains momentum and can change direction', () => {
  const state = player();
  stepPlayerPhysics(state, { ...neutral, forward: 1 }, dt, raft);
  assert.ok(state.vz < 0 && state.vz > -GAME_CONFIG.WALK_SPEED);
  const started = state.vz;
  stepPlayerPhysics(state, neutral, dt, raft);
  assert.ok(state.vz < 0 && state.vz > started);

  for (let i = 0; i < 10; i++) stepPlayerPhysics(state, { ...neutral, forward: 1 }, dt, raft);
  stepPlayerPhysics(state, { ...neutral, forward: 1, jumpHeld: true }, dt, raft);
  const launched = state.vz;
  assert.equal(state.posture, 'jump');
  stepPlayerPhysics(state, neutral, dt, raft);
  assert.ok(Math.abs(state.vz - launched) < 1e-8);
  stepPlayerPhysics(state, { ...neutral, strafe: 1 }, dt, raft);
  assert.ok(state.vx > 0.25 && state.vx < 0.5);
  assert.ok(state.vz < launched * 0.9);
  for (let i = 0; i < 11; i++) stepPlayerPhysics(state, { ...neutral, strafe: 1 }, dt, raft);
  assert.ok(state.vx > GAME_CONFIG.WALK_SPEED / 2);
  assert.ok(state.vz < 0);
});

test('water slows entry and the passive descent, while swim and dive inputs still work', () => {
  const state = player({ y: WATER_SURFACE_Y + 0.05, vy: -5, onRaft: false });
  stepPlayerPhysics(state, neutral, dt, null);
  assert.equal(state.posture, 'swim');
  assert.ok(state.vy > -2);
  for (let i = 0; i < 30; i++) stepPlayerPhysics(state, neutral, dt, null);
  const halfSecondVelocity = state.vy;
  for (let i = 0; i < 30; i++) stepPlayerPhysics(state, neutral, dt, null);
  assert.ok(state.y < WATER_SURFACE_Y - 0.5 && state.y > WATER_SURFACE_Y - 1);
  assert.ok(state.vy > halfSecondVelocity + 0.15 && state.vy < -0.35);
  for (let i = 0; i < 40; i++) stepPlayerPhysics(state, { ...neutral, jumpHeld: true }, dt, null);
  assert.equal(state.y, WATER_SURFACE_Y);
  assert.equal(state.posture, 'swim');
  for (let i = 0; i < 40; i++) stepPlayerPhysics(state, { ...neutral, crouchActive: true }, dt, null);
  assert.ok(state.y < WATER_SURFACE_Y - 1);
});

test('immersed volume reverses passive motion below equilibrium without breaking the surface', () => {
  const wet = { onRaft: false, swimming: true, posture: 'swim' };
  const shallow = player({ ...wet, y: WATER_SURFACE_Y });
  const middle = player({ ...wet, y: GAME_CONFIG.SEA_LEVEL - GAME_CONFIG.PLAYER_HEIGHT * 0.86 });
  const deep = player({ ...wet, y: GAME_CONFIG.SEA_LEVEL - GAME_CONFIG.PLAYER_HEIGHT - 0.2 });
  stepPlayerPhysics(shallow, neutral, dt, null);
  stepPlayerPhysics(middle, neutral, dt, null);
  stepPlayerPhysics(deep, neutral, dt, null);
  assert.ok(shallow.vy < middle.vy && middle.vy < 0 && deep.vy > 0);

  const equilibriumY = GAME_CONFIG.SEA_LEVEL - GAME_CONFIG.PLAYER_HEIGHT * 1000 / SEA_WATER_DENSITY_KG_M3;
  for (let i = 0; i < 60 * 30; i++) {
    stepPlayerPhysics(shallow, neutral, dt, null);
    stepPlayerPhysics(deep, neutral, dt, null);
    assert.ok(shallow.swimming && shallow.y <= WATER_SURFACE_Y);
    assert.ok(deep.swimming && deep.y <= WATER_SURFACE_Y);
  }
  assert.ok(Math.abs(shallow.y - equilibriumY) < 0.01);
  assert.ok(Math.abs(deep.y - equilibriumY) < 0.01);

  const strongUpwardMotion = player({ ...wet, y: WATER_SURFACE_Y - 0.03, vy: GAME_CONFIG.JUMP_VELOCITY });
  stepPlayerPhysics(strongUpwardMotion, neutral, dt, null);
  assert.equal(strongUpwardMotion.y, WATER_SURFACE_Y);
  assert.equal(strongUpwardMotion.vy, 0);
  assert.equal(strongUpwardMotion.leapingOutOfWater, false);
  assert.equal(strongUpwardMotion.posture, 'swim');
});

test('raft blocks sides and underside, supports landing, and allows swimming below the volume', () => {
  const edge = -GAME_CONFIG.BLOCK_SIZE / 2 - GAME_CONFIG.PLAYER_RADIUS;
  const swim = player({ x: -2, y: WATER_SURFACE_Y, z: 0, onRaft: false, swimming: true });
  for (let i = 0; i < 60; i++) stepPlayerPhysics(swim, { ...neutral, strafe: 1 }, dt, raft);
  assert.ok(Math.abs(swim.x - edge) < 1e-8);
  assert.ok(swim.y < WATER_SURFACE_Y);

  const fromAbove = { x: 0, y: 1, z: 0 };
  assert.equal(resolveRaftMovement(raft, fromAbove, { ...fromAbove, y: -1 }).y, RAFT_DECK_TOP_Y);
  const fromBelow = { x: 0, y: -2.5, z: 0 };
  const beneath = resolveRaftMovement(raft, fromBelow, { ...fromBelow, y: -0.65 });
  assert.ok(beneath.y < -GAME_CONFIG.PLAYER_HEIGHT);
  assert.equal(resolveRaftMovement(raft, { ...fromBelow, x: -2 }, fromBelow).x, 0);

  const climber = player({ x: edge, y: WATER_SURFACE_Y, z: 0, onRaft: false, swimming: true });
  for (let i = 0; i < 50; i++) stepPlayerPhysics(climber, { ...neutral, jumpHeld: i === 0, strafe: 1 }, dt, raft);
  assert.equal(climber.y, RAFT_DECK_TOP_Y);
  assert.equal(climber.onRaft, true);
});

test('solid block volumes respect the raft transform and match their narrow geometry', () => {
  const rotated = {
    ...raft, yaw: Math.PI / 2, origin: { x: 5, y: 0, z: 8 },
    blocks: { '1,0,0': { typeId: 'pillar', rotation: 0, hp: 100 } },
  };
  const from = { x: 4, y: 0.2, z: 6.5 };
  assert.ok(Math.abs(resolveRaftMovement(rotated, from, { ...from, x: 6 }).x - 4.54) < 1e-8);
  const outside = { ...from, z: 5.95 };
  assert.equal(resolveRaftMovement(rotated, outside, { ...outside, x: 6 }).x, 6);
});

test('legacy swimming poses inside the hull can exit but cannot re-enter from the side', () => {
  const state = player({ x: 0, y: WATER_SURFACE_Y, z: 0, swimming: true, onRaft: false });
  for (let i = 0; i < 36; i++) stepPlayerPhysics(state, { ...neutral, strafe: -1 }, dt, raft);
  const side = -GAME_CONFIG.BLOCK_SIZE * 0.5 - GAME_CONFIG.PLAYER_RADIUS;
  assert.ok(state.x < side);
  const reentry = resolveRaftMovement(raft, state, { x: 0, y: state.y, z: state.z });
  assert.ok(Math.abs(reentry.x - side) < 1e-8);
});

test('diagonal descent slides beside a corner while the hull overlaps the body', () => {
  const side = -GAME_CONFIG.BLOCK_SIZE * 0.5 - GAME_CONFIG.PLAYER_RADIUS;
  const next = resolveRaftMovement(
    raft,
    { x: -2, y: -0.65, z: -0.95 },
    { x: 0.2, y: -0.95, z: 0.2 },
  );
  assert.ok(next.x < -0.75);
  assert.ok(next.z < 0.2);
  assert.equal(next.y, -0.95);

  const slide = resolveRaftMovement(
    raft,
    { x: side, y: -0.65, z: -0.5 },
    { x: side + 0.2, y: -0.95, z: 0.2 },
  );
  assert.equal(slide.x, side);
  assert.equal(slide.z, 0.2);
});
