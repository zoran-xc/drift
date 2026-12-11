import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createInitialWorldSnapshot, createStarterShipConstruct, getFloatingCenterOffset, ITEM_REGISTRY, solidWaterBody,
  getItemWaterBody, getPlayerEyeHeight, getTerrainHeight, getWorldDropBody, migrateWorldSnapshot, RAFT_DECK_TOP_Y, WORLD_DROP_HALF_HEIGHT,
} from '@drift/shared';
import {
  releaseWorldDrop, sampleDropDeckWave, saveWorldDrop, stepWorldDrop,
} from '../dist/systems/world-drop-system.js';
import { parseInventoryDropPayload } from '../dist/systems/inventory-system.js';

// [TEST] This physical specimen exists in this isolated test process only.
ITEM_REGISTRY['test-stone'] = { id: 'test-stone', category: 'debug', maxStack: 64, waterBody: solidWaterBody('stone', .007) };
const seed = 42;
const openSea = { x: -12, y: 2, z: -12, yaw: 0, posture: 'jump' };
const dt = 0.05;
const near = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

test('wood and stone fall from the hand under Earth gravity, then float or sink at the actual contact', () => {
  const wood = releaseWorldDrop('plank', openSea);
  const stone = releaseWorldDrop('test-stone', openSea);
  assert.equal(wood.phase, 'air');
  assert.equal(wood.waterImpactAt, 0);
  assert.ok(wood.y > openSea.y + 1);
  const startY = wood.y;
  const startVy = wood.vy;
  near(wood.x, openSea.x + .26);
  for (let i = 1; i <= 4; i++) {
    stepWorldDrop(wood, undefined, seed, dt, i * 50);
    stepWorldDrop(stone, undefined, seed, dt, i * 50);
  }
  near(wood.y, startY + startVy * .2 - .5 * 9.81 * .2 ** 2);
  near(stone.y, wood.y);
  near(stone.vy, startVy - 9.81 * .2);
  assert.ok(wood.z < openSea.z - 0.5);

  let tick = 4;
  while (wood.phase === 'air' && tick < 80) {
    tick++;
    stepWorldDrop(wood, undefined, seed, dt, tick * 50);
    stepWorldDrop(stone, undefined, seed, dt, tick * 50);
  }
  assert.equal(wood.phase, 'floating');
  assert.equal(stone.phase, 'sinking');
  near(wood.waterImpactAt, (startVy + Math.sqrt(startVy ** 2 + 2 * 9.81 * (startY - WORLD_DROP_HALF_HEIGHT))) / 9.81 * 1000);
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
  const body = releaseWorldDrop('test-stone', { x: 0, y: 3, z: .5, yaw: 0, posture: 'jump' }, raft);
  for (let i = 0; i < 45; i++) stepWorldDrop(body, raft, seed, dt, (i + 1) * 50);
  assert.equal(body.phase, 'raft');
  assert.equal(body.onRaft, true);
  near(body.y, raft.origin.y + RAFT_DECK_TOP_Y + WORLD_DROP_HALF_HEIGHT);
  assert.equal(body.waterImpactAt, 0);
  assert.equal(body.vy, 0);
  // +X in the raft's local grid rotates toward world -Z.
  const localX = body.x * Math.cos(raft.yaw) - body.z * Math.sin(raft.yaw);
  const localZ = body.x * Math.sin(raft.yaw) + body.z * Math.cos(raft.yaw);
  assert.ok(localX > 0 && Math.abs(localZ - .26) < 1e-7);
  const supportedY = body.y;
  raft.blocks = {};
  stepWorldDrop(body, raft, seed, dt, 2300);
  assert.equal(body.phase, 'air');
  assert.equal(body.onRaft, false);
  assert.ok(body.y < supportedY);
});

test('submerged releases start at depth and rise or sink without emitting entry effects', () => {
  const body = releaseWorldDrop('test-stone', { ...openSea, y: -2, posture: 'swim' });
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

test('four toss tiers release from the right shoulder and travel progressively farther', () => {
  assert.deepEqual(parseInventoryDropPayload({ slot: 0 }), { slot: 0 });
  assert.deepEqual(parseInventoryDropPayload({ slot: 0, chargeLevel: 99, count: 2 }), { slot: 0, count: 2, chargeLevel: 4 });
  assert.deepEqual(parseInventoryDropPayload({ slot: 0, chargeLevel: -5 }), { slot: 0, chargeLevel: 1 });
  assert.equal(parseInventoryDropPayload({ slot: 0, chargeLevel: '4' }), null);
  const player = { ...openSea, y: .2, posture: 'stand', pitch: 0 };
  assert.deepEqual(releaseWorldDrop('plank', player, undefined, 1), releaseWorldDrop('plank', player, undefined, 1, 1));
  const distances = [];
  for (const tier of [1, 2, 3, 4]) {
    const body = releaseWorldDrop('plank', player, undefined, 1, tier);
    near(body.x, player.x + .26);
    near(body.y, player.y + getPlayerEyeHeight(player.posture) - .25);
    const fromZ = body.z;
    for (let i = 1; i < 30 && body.phase === 'air'; i++) stepWorldDrop(body, undefined, seed, dt, i * 50);
    assert.equal(body.phase, 'floating');
    distances.push(fromZ - body.z);
  }
  assert.ok(distances.every((x, n) => n === 0 || x > distances[n - 1] + .7), distances.join(', '));
  assert.ok(distances[3] > 4 * distances[0], distances.join(', '));
  const leftTurn = releaseWorldDrop('plank', { ...player, yaw: Math.PI / 2, pitch: .45 }, undefined, 1, 3);
  assert.ok(leftTurn.vx < -5 && leftTurn.vy > 3 && leftTurn.z < player.z);
});

test('a fast toss cannot spawn or travel through a nearby crate', () => {
  const raft = createStarterShipConstruct();
  raft.blocks['0,1,-1'] = { typeId: 'crate', hp: 100, rotation: 0, meta: { deckMounted: true } };
  const body = releaseWorldDrop('plank', { x: .01, y: .11, z: 0, yaw: 0, pitch: -.95, posture: 'crouch' }, raft, 1, 4);
  near(body.x, .27);
  assert.ok(body.z > -.6);
  const cap = -1 + .62 / 2;
  for (let i = 1; i <= 10; i++) {
    stepWorldDrop(body, raft, seed, dt, i * 50);
    assert.ok(body.z >= cap - .02, 'wall was crossed');
  }
});

test('calm keeps cargo in place; storm run-up slides it then gets buoyant wood and stone off the edge', () => {
  const raft = createStarterShipConstruct();
  raft.origin = { x: -12, y: 0, z: -12 };
  raft.blocks = { '0,0,0': { typeId: 'foundation', hp: 100, rotation: 0 } };
  const make = itemId => ({
    itemId, count: 1, phase: 'raft', onRaft: true, vx: 0, vy: 0, vz: 0,
    x: -12, y: RAFT_DECK_TOP_Y + getWorldDropBody(itemId, 1).halfHeight, z: -12,
    waterImpactAt: 0, waterImpactSpeed: 0,
  });
  const wave = (chop, tilt, waterY) => ({ transform: { y: .30, pitch: 0, roll: tilt },
    chop, sampleSeaHeight: () => waterY, hullVx: -.2, hullVz: 0 });
  const quiet = make('plank');
  for (let i = 0; i < 140; i++) stepWorldDrop(quiet, raft, seed, dt, i * 50, wave(.43, .10, .16));
  assert.equal(quiet.x, -12);
  assert.equal(quiet.phase, 'raft');

  for (const itemId of ['plank', 'test-stone']) {
    const body = make(itemId);
    let slidBeforeDeparture = false, leftFromHeight = false, i = 0;
    while (body.phase === 'raft' && i < 160) {
      i++;
      stepWorldDrop(body, raft, seed, dt, i * 50, wave(.96, .28, .7));
      if (body.phase === 'raft' && body.x < -12.03) slidBeforeDeparture = true;
      if (body.phase === 'air') leftFromHeight = body.y > RAFT_DECK_TOP_Y + .12;
    }
    assert.ok(slidBeforeDeparture && leftFromHeight, itemId);
    assert.equal(body.phase, 'air');
    assert.equal(body.onRaft, false);
    assert.ok(body.x < -12.5 && body.vx < -.2);
    while (body.phase === 'air' && i < 180) stepWorldDrop(body, raft, seed, dt, ++i * 50);
    assert.equal(body.phase, itemId === 'plank' ? 'floating' : 'sinking');
    assert.ok(body.waterImpactAt > 0);
  }
  const at = Date.UTC(2026, 0, 1) + 280_000;
  const sample = () => sampleDropDeckWave(raft, seed, at, 0, -.2, .1);
  assert.deepEqual(sample().transform, sample().transform);
  near(sample().sampleSeaHeight(-12, -12), sample().sampleSeaHeight(-12, -12));
});
