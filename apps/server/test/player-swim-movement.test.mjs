import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createStarterShipConstruct, PLAYER_SWIM_SURFACE_Y, RAFT_DECK_TOP_Y, stepPlayerPhysics,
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
