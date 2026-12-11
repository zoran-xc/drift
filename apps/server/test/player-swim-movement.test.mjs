import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createStarterShipConstruct, GAME_CONFIG, getRaftBlockDimensions, getRaftHeadroom, PLAYER_SWIM_SURFACE_Y, RAFT_DECK_TOP_Y, stepPlayerPhysics,
} from '@drift/shared';
import { applyValidatedMovement } from '../dist/systems/movement-system.js';
import { PlayerRoomState } from '../dist/rooms/world-state.js';

test('server validator accepts client swim, climb, and landing poses sampled at room cadence', () => {
  const raft = createStarterShipConstruct();
  const client = {
    x: -1.07, y: -3.1, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0,
    swimming: true, onRaft: false, leapingOutOfWater: false, posture: 'swim',
    moving: false, sprinting: false,
  };
  const server = Object.assign(new PlayerRoomState(), { x: client.x, y: client.y, z: client.z, posture: 'swim' });
  const states = new Set();
  let greatestPoseError = 0;
  for (let frame = 1; frame <= 240; frame++) {
    const strafe = frame >= 150 && frame <= 190 ? 1 : 0;
    stepPlayerPhysics(client, { forward: 0, strafe, jumpHeld: true, crouchActive: false, sprintRequested: false }, 1 / 60, raft);
    states.add(client.posture);
    if (frame === 135) assert.ok(Math.abs(client.y - PLAYER_SWIM_SURFACE_Y) < 0.02);
    if (frame % 3 !== 0) continue;

    assert.ok(applyValidatedMovement(server, {
      x: client.x, y: client.y, z: client.z, yaw: client.yaw, pitch: 0,
      posture: client.posture, moving: client.moving, sprinting: client.sprinting, seq: frame,
    }, 0.05, raft));
    greatestPoseError = Math.max(greatestPoseError, Math.hypot(server.x - client.x, server.y - client.y, server.z - client.z));
  }
  assert.deepEqual([...states], ['swim', 'jump', 'stand']);
  assert.ok(greatestPoseError < 0.15, `server pose divergence: ${greatestPoseError} m`);
  assert.equal(client.y, RAFT_DECK_TOP_Y);
  assert.equal(server.y, RAFT_DECK_TOP_Y);
});

test('server preserves pitched swim and faster Space ascent sampled at room cadence', () => {
  const client = {
    x: 8, y: -12, z: 8, yaw: 0, vx: 0, vy: 0, vz: 0,
    swimming: true, onRaft: false, leapingOutOfWater: false, posture: 'swim',
    moving: false, sprinting: false,
  };
  const server = Object.assign(new PlayerRoomState(), { x: client.x, y: client.y, z: client.z, posture: 'swim' });
  const pitch = -0.9;
  for (let frame = 1; frame <= 120; frame++) {
    const jumpHeld = frame > 60;
    const move = { forward: 1, strafe: 0, lookPitch: pitch, jumpHeld, crouchActive: false, sprintRequested: true };
    stepPlayerPhysics(client, move, 1 / 60, null);
    if (frame === 60) assert.ok(client.y < -14 && client.z < 6);
    if (frame % 3 !== 0) continue;
    assert.ok(applyValidatedMovement(server, {
      x: client.x, y: client.y, z: client.z, yaw: client.yaw, pitch,
      posture: client.posture, moving: client.moving, sprinting: client.sprinting, seq: frame,
    }, 0.05, undefined));
    assert.ok(Math.hypot(server.x - client.x, server.y - client.y, server.z - client.z) < 1e-8);
  }
  assert.ok(client.vy > 4.3 && server.y > -12.5);
  assert.equal(server.pitch, pitch);
});


test('network and local players both duck under a one-metre opening, stay low on release and recover after exit', () => {
  const raft = createStarterShipConstruct();
  for (let x = -2; x <= 3; x++) raft.blocks[`${x},0,0`] = { typeId: 'foundation', hp: 100, rotation: 0 };
  raft.blocks['0,1,0'] = { typeId: 'crate', hp: 100, rotation: 0 };
  const feet = { x: -1.5, y: RAFT_DECK_TOP_Y, z: 0 };
  const makeClient = () => ({ ...feet, yaw: 0, vx: 0, vy: 0, vz: 0, swimming: false,
    onRaft: true, leapingOutOfWater: false, posture: 'stand', moving: false, sprinting: false });
  const move = { forward: 0, strafe: 1, jumpHeld: false, crouchActive: false, sprintRequested: false };
  const standing = makeClient();
  for (let i = 0; i < 150; i++) stepPlayerPhysics(standing, move, 1 / 60, raft);
  assert.ok(Math.abs(standing.x + getRaftBlockDimensions('crate').width / 2 + GAME_CONFIG.PLAYER_RADIUS) < .01, 'walking stays blocked by the roof');
  assert.ok(Math.abs(getRaftHeadroom(raft, { ...feet, x: 0 }) - 1) < 1e-8);
  const client = makeClient();
  const server = Object.assign(new PlayerRoomState(), feet);
  let released = false;
  let returned = false;
  const stances = new Set();
  for (let frame = 1; frame <= 270 && client.x < 2; frame++) {
    if (client.x > -.35) released = true;
    stepPlayerPhysics(client, { ...move, crouchActive: !released, jumpHeld: released && client.x < .4 }, 1 / 60, raft);
    stances.add(client.posture);
    if (client.x > -.3 && client.x < .4) {
      assert.equal(client.posture, 'crouch-low', 'low headroom suppresses stand and jump even on release');
      assert.equal(client.y, RAFT_DECK_TOP_Y);
    }
    if (client.x > .64 && client.x < 1.04) assert.equal(client.posture, 'crouch-low', 'exit includes extra clearance');
    if (client.x > 1.14 && client.posture === 'crouch') returned = true;
    if (frame % 3 !== 0) continue;
    applyValidatedMovement(server, { ...client, pitch: 0, seq: frame }, .05, raft);
    assert.ok(Math.abs(server.x - client.x) < .015);
    if (client.x > -.3 && client.x < .4) assert.equal(server.posture, 'crouch-low');
  }
  assert.deepEqual([...stances], ['crouch', 'crouch-low']);
  assert.ok(returned, 'returns to ordinary crouch after leaving the obstruction');
  assert.equal(server.posture, 'crouch');
  const resting = { ...move, strafe: 0, crouchActive: false };
  stepPlayerPhysics(client, { ...resting, crouchActive: true }, 1 / 60, raft);
  stepPlayerPhysics(client, resting, 1 / 60, raft);
  assert.equal(client.posture, 'stand', 'a fresh press and release exits the returned crouch');
  raft.blocks['0,1,0'].typeId = 'foundation';
  const tooLow = makeClient();
  for (let i = 0; i < 160; i++) stepPlayerPhysics(tooLow, { ...move, crouchActive: true }, 1 / 60, raft);
  assert.ok(tooLow.x <= -GAME_CONFIG.BLOCK_SIZE / 2 - GAME_CONFIG.PLAYER_RADIUS + 1e-6, 'the .8 m gap is below minimum even while ducking');
});
