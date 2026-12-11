import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStarterShipConstruct, RAFT_DECK_TOP_Y, stepPlayerPhysics } from '../dist/index.js';

const block = (typeId, rotation = 0) => ({ typeId, rotation, hp: 100 });
const neutral = { forward: 0, strafe: 0, jumpHeld: false, crouchActive: false, sprintRequested: false };
const player = (overrides) => ({
  x: 0, z: .86, y: RAFT_DECK_TOP_Y, vx: 0, vy: 0, vz: 0, yaw: 0,
  onRaft: true, swimming: false, leapingOutOfWater: false,
  posture: 'stand', moving: false, sprinting: false, ...overrides,
});
const advance = (state, raft, move, steps) => {
  for (let i = 0; i < steps; i++) stepPlayerPhysics(state, { ...neutral, ...move }, 1 / 60, raft);
};

for (const height of [1, 2]) {
  test(`${height}-grid stairs walk onto a floor and back without jumping`, () => {
    const raft = createStarterShipConstruct();
    raft.origin = { x: 0, y: 0, z: 0 };
    raft.gridSize = 1;

    raft.blocks = {
      '0,0,1': block('old_wood_foundation'),
      '0,0,0': block('old_wood_foundation'),
      '0,0,-1': block('old_wood_foundation'),
      [`0,${height},-${height},surface`]: block('build_floor_wood'),
      '0,0,0,access': block(height === 1 ? 'build_half-stairs_wood' : 'build_stairs_wood'),
    };
    const state = player();
    for (let i = 0; i < 120 && state.z > -height; i++) advance(state, raft, { forward: 1 }, 1);
    assert.ok(state.z <= -height && state.onRaft, JSON.stringify(state));
    assert.ok(Math.abs(state.y - height - RAFT_DECK_TOP_Y) < .001, JSON.stringify(state));
    for (let i = 0; i < 120 && state.z < .8; i++) advance(state, raft, { forward: -1 }, 1);
    assert.ok(state.z >= .8 && state.onRaft, JSON.stringify(state));
    assert.ok(Math.abs(state.y - RAFT_DECK_TOP_Y) < .001, JSON.stringify(state));
  });

  test(`${height}-grid ladder climbs from its front, crosses the landing, and descends`, () => {
    const raft = createStarterShipConstruct();
    raft.origin = { x: 0, y: 0, z: 0 };
    raft.gridSize = 1;

    raft.blocks = {
      '0,0,1': block('old_wood_foundation'),
      '0,0,0': block('old_wood_foundation'),
      '0,0,-1': block('old_wood_foundation'),
      [`0,${height},-1,surface`]: block('build_floor_wood'),
      '0,0,0,access': block(height === 1 ? 'build_half-ladder_wood' : 'build_ladder_wood'),
    };
    const wrongFace = player({ z: -.6, yaw: Math.PI });
    advance(wrongFace, raft, { forward: 1 }, 4);
    assert.ok(wrongFace.y <= RAFT_DECK_TOP_Y + .001 && !wrongFace.ladderKey);
    const state = player();
    for (let i = 0; i < 130 && state.z > -.65; i++) advance(state, raft, { forward: 1 }, 1);
    assert.ok(state.z <= -.65 && state.onRaft, JSON.stringify(state));
    assert.ok(Math.abs(state.y - height - RAFT_DECK_TOP_Y) < .002, JSON.stringify(state));
    for (let i = 0; i < 130 && state.y > RAFT_DECK_TOP_Y + .001; i++) advance(state, raft, { forward: -1 }, 1);
    assert.ok(state.onRaft && !state.ladderKey, JSON.stringify(state));
    assert.ok(Math.abs(state.y - RAFT_DECK_TOP_Y) < .001, JSON.stringify(state));
  });
}

test('a rotated ladder caps ascent without a landing, holds on release, and lets the player strafe off', () => {
  const raft = createStarterShipConstruct();
  raft.origin = { x: 5, y: 0, z: 8 };
  raft.gridSize = 1;
  raft.yaw = Math.PI / 2;
  raft.blocks = {
    '1,0,0': block('old_wood_foundation'),
    '0,0,0': block('old_wood_foundation'),
    '0,0,0,access': block('build_ladder_wood', 1),
  };
  const state = player({ x: 5, z: 7.14, yaw: Math.PI });
  advance(state, raft, { forward: 1 }, 110);
  assert.ok(Math.abs(state.y - 2 - RAFT_DECK_TOP_Y) < .001, JSON.stringify(state));
  assert.ok(state.ladderKey && !state.onRaft);
  advance(state, raft, {}, 12);
  assert.ok(Math.abs(state.y - 2 - RAFT_DECK_TOP_Y) < .001 && !state.moving);
  advance(state, raft, { strafe: 1 }, 12);
  assert.ok(!state.ladderKey && state.y < 2);
});
