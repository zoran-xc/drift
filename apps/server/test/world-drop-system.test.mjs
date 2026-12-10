import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, createStarterShipConstruct, getFloatingCenterOffset,
  getItemWaterBody, getTerrainHeight, migrateWorldSnapshot, RAFT_DECK_TOP_Y, WORLD_DROP_HALF_HEIGHT,
} from '@drift/shared';
import {
  releaseWorldDrop, saveWorldDrop, stepWorldDrop,
} from '../dist/systems/world-drop-system.js';

const seed = 42;
const openSea = { x: -12, y: 2, z: -12, yaw: 0, posture: 'jump' };
const dt = 0.05;
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

test('wood and stone fall from the hand under Earth gravity, then float or sink at the actual contact', () => {
  const wood = releaseWorldDrop('plank', openSea);
  const stone = releaseWorldDrop('stone', openSea);
  assert.equal(wood.phase, 'air');
  assert.equal(wood.waterImpactAt, 0);
  assert.ok(wood.y > openSea.y + 1);
  for (let i = 1; i <= 4; i++) {
    stepWorldDrop(wood, undefined, seed, dt, i * 50);
    stepWorldDrop(stone, undefined, seed, dt, i * 50);
  }
  near(wood.y, openSea.y + 1.08 - 0.5 * 9.81 * 0.2 ** 2);
  near(stone.y, wood.y);
  near(stone.vy, -9.81 * 0.2);
  assert.ok(wood.z < openSea.z - 0.5);

  let tick = 4;
  while (wood.phase === 'air' && tick < 80) {
    tick++;
    stepWorldDrop(wood, undefined, seed, dt, tick * 50);
    stepWorldDrop(stone, undefined, seed, dt, tick * 50);
  }
  assert.equal(wood.phase, 'floating');
  assert.equal(stone.phase, 'sinking');
  near(wood.waterImpactAt, Math.sqrt(2 * (openSea.y + 1.08 - WORLD_DROP_HALF_HEIGHT) / 9.81) * 1000);
  near(stone.waterImpactAt, wood.waterImpactAt);
  near(wood.waterImpactSpeed, stone.waterImpactSpeed);
  near(wood.y, WORLD_DROP_HALF_HEIGHT);
  near(stone.y, WORLD_DROP_HALF_HEIGHT);
  const impactAt = stone.waterImpactAt;
  for (let i = 0; i < 160; i++) {
    stepWorldDrop(stone, undefined, seed, dt, tick * 50 + (i + 1) * 50);
    stepWorldDrop(wood, undefined, seed, dt, tick * 50 + (i + 1) * 50);
  }
  near(wood.y, getFloatingCenterOffset(getItemWaterBody('plank'), WORLD_DROP_HALF_HEIGHT));
  assert.equal(stone.phase, 'settled');
  near(stone.y, getTerrainHeight(seed, stone.x, stone.z) + WORLD_DROP_HALF_HEIGHT);
  assert.equal(stone.waterImpactAt, impactAt);
});

test('swept collision stops a dropped item on an elevated rotated raft without a water impact', () => {
  const raft = createStarterShipConstruct();
  raft.origin.y = 1.5;
  raft.yaw = Math.PI / 2;
  const body = releaseWorldDrop('stone', { x: 0, y: 3, z: .5, yaw: 0, posture: 'jump' }, raft);
  for (let i = 0; i < 45; i++) stepWorldDrop(body, raft, seed, dt, (i + 1) * 50);
  assert.equal(body.phase, 'raft');
  assert.equal(body.onRaft, true);
  near(body.y, raft.origin.y + RAFT_DECK_TOP_Y + WORLD_DROP_HALF_HEIGHT);
  assert.equal(body.waterImpactAt, 0);
  assert.equal(body.vy, 0);
  // +X in the raft's local grid rotates toward world -Z.
  const localX = body.x * Math.cos(raft.yaw) - body.z * Math.sin(raft.yaw);
  const localZ = body.x * Math.sin(raft.yaw) + body.z * Math.cos(raft.yaw);
  assert.ok(localX > 0 && Math.abs(localZ) < 1e-7);
  const supportedY = body.y;
  raft.blocks = {};
  stepWorldDrop(body, raft, seed, dt, 2300);
  assert.equal(body.phase, 'air');
  assert.equal(body.onRaft, false);
  assert.ok(body.y < supportedY);
});

test('submerged releases start at depth and rise or sink without emitting entry effects', () => {
  const body = releaseWorldDrop('stone', { ...openSea, y: -2, posture: 'swim' });
  assert.equal(body.phase, 'sinking');
  assert.equal(body.waterImpactAt, 0);
  assert.ok(body.y < -1);
  const savedY = body.y;
  stepWorldDrop(body, undefined, seed, dt, 50);
  assert.ok(body.y < savedY);

  const buoyant = releaseWorldDrop('plank', { ...openSea, y: -2, posture: 'swim' });
  assert.equal(buoyant.phase, 'floating');
  assert.ok(buoyant.y < -1);
  assert.equal(buoyant.waterImpactAt, 0);
  for (let i = 0; i < 100; i++) stepWorldDrop(buoyant, undefined, seed, dt, (i + 1) * 50);
  near(buoyant.y, getFloatingCenterOffset(getItemWaterBody('plank'), WORLD_DROP_HALF_HEIGHT));
});

test('old saves stay readable and current saves resume in-flight velocity and reject bad drop records', () => {
  const initial = createInitialWorldSnapshot({ name: 'drop recovery', worldSeed: seed });
  assert.equal(migrateWorldSnapshot(initial).drops, undefined);
  const body = releaseWorldDrop('plank', openSea);
  stepWorldDrop(body, undefined, seed, dt, 50);
  const saved = saveWorldDrop({ ...body, id: 'dropped-plank', count: 2, createdAt: 0 });
  const migrated = migrateWorldSnapshot({ ...initial, drops: [
    saved, saved, { ...saved, id: 'bad-item', itemId: '__proto__' }, { ...saved, id: 'bad-speed', vy: Infinity },
  ] });
  assert.deepEqual(migrated.drops, [saved]);
  const restored = { ...migrated.drops[0], onRaft: false };
  stepWorldDrop(body, undefined, seed, dt, 100);
  stepWorldDrop(restored, undefined, seed, dt, 100);
  near(restored.y, body.y);
  near(restored.vy, body.vy);
});
