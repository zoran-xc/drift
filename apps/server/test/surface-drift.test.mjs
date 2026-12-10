import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, createStarterShipConstruct, FLOTSAM_SEEDS, FLOTSAM_VARIANTS,
  getItemWaterBody, getRaftSpawnPoint, getTerrainHeight, migrateWorldSnapshot, sampleOceanCurrent,
} from '@drift/shared';
import { RaftReaction } from '../dist/systems/raft-reaction-system.js';
import { floatingResponse, followCurrent, hullResponse } from '../dist/systems/surface-drift-system.js';
import { applyValidatedMovement } from '../dist/systems/movement-system.js';

test('an unsailed raft carries its deck rider while drift and debris survive serialization', () => {
  const raft = createStarterShipConstruct();
  const oldSave = createInitialWorldSnapshot({ name: 'Old save', worldSeed: 42 });
  assert.equal(migrateWorldSnapshot(oldSave).flotsam, undefined);
  const physics = new RaftReaction();
  const player = { ...getRaftSpawnPoint(raft), yaw: 0, pitch: 0, posture: 'stand' };
  const swimmer = { x: 6, y: -1, z: 6, posture: 'swim' };
  const swimmerBefore = { ...swimmer };
  const offset = { x: player.x - raft.origin.x, z: player.z - raft.origin.z };
  const flow = sampleOceanCurrent(42, raft.origin.x, raft.origin.z);
  for (let i = 0; i < 200; i++) {
    const raftOrigin = { ...raft.origin };
    const poseBeforeTick = { ...player };
    const { dx, dz, riders } = physics.step(raft, [player, swimmer], 0.05, 42);
    assert.deepEqual(riders, [player]);
    for (const rider of riders) { rider.x += dx; rider.z += dz; }
    // A grounded network report with an older raft origin may not undo that tick's carry.
    assert.ok(applyValidatedMovement(player, {
      ...poseBeforeTick, raftOrigin, moving: false, sprinting: false, seq: i,
    }, 0.05, raft));
  }
  assert.ok(raft.origin.x * flow.x + raft.origin.z * flow.z > 0.1);
  assert.ok(Math.abs(player.x - raft.origin.x - offset.x) < 1e-6);
  assert.ok(Math.abs(player.z - raft.origin.z - offset.z) < 1e-6);
  assert.deepEqual(swimmer, swimmerBefore);
  const base = createStarterShipConstruct();
  base.kind = 'base';
  assert.equal(new RaftReaction().step(base, [], 0.05, 42).dx, 0);
  const flotsam = FLOTSAM_SEEDS.map(({ x, z }) => ({ x, z, vx: 0.1, vz: -0.2 }));
  const restored = migrateWorldSnapshot(JSON.parse(JSON.stringify({ ...oldSave, constructs: [raft], flotsam })));
  assert.deepEqual(restored.constructs[0].origin, raft.origin);
  assert.deepEqual(restored.constructs[0].driftVelocity, raft.driftVelocity);
  assert.deepEqual(restored.flotsam, flotsam);
  assert.deepEqual(new RaftReaction().step(restored.constructs[0], [], 0.05, 42).motion,
    physics.step(raft, [], 0.05, 42).motion);
});

test('plank, large log, stacked drops and loaded hulls respond differently to the same water velocity', () => {
  const speed = ({ massKg, volumeM3 }, count = 1) => {
    const body = { vx: 0, vz: 0 };
    followCurrent(body, { x: 0.5, z: -0.1 }, floatingResponse(volumeM3 * count, massKg * count), 0.35);
    return Math.hypot(body.vx, body.vz);
  };
  assert.ok(speed(FLOTSAM_VARIANTS.plank.waterBody) > speed(FLOTSAM_VARIANTS['heavy-log'].waterBody));
  const drop = getItemWaterBody('plank');
  assert.ok(speed(drop) > speed(drop, 10));
  assert.ok(hullResponse(60, 168) > hullResponse(135, 168));
});

test('rebuilding a hull refreshes its cached drag without losing its momentum', () => {
  const raft = createStarterShipConstruct();
  const reaction = new RaftReaction();
  reaction.step(raft, [], .05, 42);
  for (let i = 2; i <= 18; i++) raft.blocks[`${i},0,0`] = { typeId: 'foundation', hp: 100, rotation: 0 };
  const copy = structuredClone(raft);
  reaction.invalidateHull();
  const next = reaction.step(raft, [], .05, 42);
  const fresh = new RaftReaction().step(copy, [], .05, 42);
  assert.deepEqual([next.dx, next.dz, raft.driftVelocity], [fresh.dx, fresh.dz, copy.driftVelocity]);
});

test('an unsailed raft slides around the shore instead of sticking or crossing dry land', () => {
  const seed = 501;
  const raft = createStarterShipConstruct();
  const reaction = new RaftReaction();
  for (let i = 0; i < 1500; i++) {
    reaction.step(raft, [], .2, seed);
    assert.ok(getTerrainHeight(seed, raft.origin.x, raft.origin.z) < 0);
  }
  assert.ok(Math.hypot(raft.origin.x, raft.origin.z) > 55);
});
