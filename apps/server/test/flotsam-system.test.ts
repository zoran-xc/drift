import assert from 'node:assert/strict';
import test from 'node:test';
import { createStarterShipConstruct, createFlotsamSpawnRules, FLOTSAM_SPAWN_CONFIG, FLOATING_SALVAGE, GAME_CONFIG, getFlotsamCellKey,
  createInitialWorldSnapshot, getShipFlagAnchor, getShipFlagLocal, migrateWorldSnapshot, sampleDebrisDrift, isPositionOverRaft, getFlotsamPickupId, type FlotsamObserver, type FlotsamSaveData } from '@drift/shared';
import { parsePlayerMovePayload } from '../src/systems/movement-system.js';
import { createFlotsamSpawnMemory, findFlotsamForPickup, refreshNaturalFlotsam, retireFlotsam, seedStarterFlotsam, stepEmergingFlotsam, stepFloatingBody } from '../src/systems/flotsam-system.js';

test('surface current moves debris, near-surface swimmers shove it aside, and the hull deflects it', () => {
  const current = { x: 0.42, z: 0.16 };
  const body = { x: 5, z: 0, vx: 0, vz: 0 };
  const radius = 0.30;
  stepFloatingBody(body, radius, [], undefined, current, 0.05);
  assert.ok(body.x > 5 && body.z > 0);

  const swimmer = { x: 4.9, y: -0.5, z: 0, posture: 'swim' };
  stepFloatingBody(body, radius, [swimmer], undefined, current, 0.05);
  assert.ok(Math.hypot(body.x - swimmer.x, body.z - swimmer.z) >= radius + GAME_CONFIG.PLAYER_RADIUS - 1e-8);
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
  assert.ok(Math.hypot(pinned.x - pushing.x, pinned.z - pushing.z) >= radius + GAME_CONFIG.PLAYER_RADIUS - 1e-8);
  assert.ok(Math.abs(pinned.z - 0.75) > 0.1);
});

test('a drifting hull pushes aside nearly stationary debris only on contact', () => {
  const raft = createStarterShipConstruct();
  const body = { x: -1.1, z: .75, vx: 0, vz: 0 };
  const radius = .3;
  const still = { x: 0, z: 0 };
  while (!isPositionOverRaft(raft, body.x, body.z, radius) && raft.origin.x > -2) {
    stepFloatingBody(body, radius, [], raft, still, .05);
    assert.equal(body.x, -1.1);
    raft.origin.x -= .03;
  }
  assert.ok(isPositionOverRaft(raft, body.x, body.z, radius));
  stepFloatingBody(body, radius, [], raft, still, .05);
  assert.ok(!isPositionOverRaft(raft, body.x, body.z, radius));
  assert.ok(Math.hypot(body.x + 1.1, body.z - .75) <= .121);
});


import { createFlotsamPassage, passageLongitudinal } from '../src/systems/flotsam-passage.js';
import { RaftReaction } from '../src/systems/raft-reaction-system.js';

const observed = (x = 0, z = 0, y = 0, yaw = 0, pitch = 0): FlotsamObserver => ({ x, z, y, yaw, pitch });
const makeSlot = (x = 0, z = 0, active = false) => ({
  x, z, vx: 0, vz: 0, active, generation: active ? 7 : 0, kind: 'plank' as const, respawnAt: 0,
});

test('spawn union rejects proximity to any hull or player and factors eye height and aim', () => {
  const ship = createStarterShipConstruct();
  assert.deepEqual(getShipFlagLocal(ship), { x: .32, y: .11, z: .32 });
  ship.yaw = Math.PI / 2;
  ship.origin = { x: 10, y: 0, z: 20 };
  assert.deepEqual(getShipFlagAnchor(ship), { x: 10.32, y: .11, z: 19.68 });
  ship.blocks['30,0,0'] = ship.blocks['0,0,0']!;
  const host = observed();
  const guest = observed(330, 0);
  const rules = createFlotsamSpawnRules({ ships: [ship], observers: [host, guest] });
  assert.equal(rules.zone({ x: 11, z: -25 }), 'near', 'safety hugs the real hull edge, not the flag');
  assert.equal(rules.zone({ x: 335, z: 0 }), 'near', 'any observer vetoes');
  assert.equal(rules.zone({ x: 330, z: -38 }), 'visible', 'front visible range suppresses sudden spawns');
  assert.equal(rules.zone({ x: 330, z: 38 }), 'candidate', 'guest gains spawn zone without the raft');
  const nominal = createFlotsamSpawnRules({ ships: [], observers: [observed()] });
  assert.equal(nominal.zone({ x: 220, z: 0 }), 'candidate');
  assert.equal(nominal.zone({ x: 226, z: 0 }), 'outside');
  const high = observed(330, 0, 50, 0, -Math.PI / 2);
  assert.equal(createFlotsamSpawnRules({ ships: [], observers: [high] }).zone({ x: 330, z: -33 }), 'candidate');
  const down = observed(330, 0, 28, 0, -Math.PI / 2);
  assert.equal(createFlotsamSpawnRules({ ships: [], observers: [down] }).zone({ x: 330, z: -18 }), 'visible');
  assert.equal(createFlotsamSpawnRules({ ships: [], observers: [guest], radius: 65 }).zone({ x: 405, z: 0 }), 'outside');
});

test('spawn is gradual, fills independent sides, follows actual currents, and enforces cell/room/spacing caps', () => {
  const bodies = Array.from({ length: 64 }, () => makeSlot());
  const observers = [observed(-250), observed(250)];
  const ctx = { ships: [], observers };
  let prng = 17;
  const random = () => (prng = (Math.imul(prng, 1664525) + 1013904223) >>> 0) / 0x100000000;
  const memory = createFlotsamSpawnMemory(42, 0);
  for (let i = 1; i <= 80; i++) {
    const prev = bodies.filter(b => b.active).length;
    refreshNaturalFlotsam(bodies, ctx, i * 1000, 42, memory, [], true, random);
    assert.ok(bodies.filter(b => b.active).length <= prev + 1);
  }
  const active = bodies.filter(b => b.active);
  assert.ok(active.filter(b => b.x < 0).length >= 15);
  assert.ok(active.filter(b => b.x > 0).length >= 15);
  assert.ok(active.some(b => b.z < -40) && active.some(b => b.z > 40), 'sampling is not constrained upstream or by heading');
  const rules = createFlotsamSpawnRules(ctx);
  const cells = new Map<string, number>();
  for (const [i, body] of active.entries()) {
    assert.equal(rules.zone(body), 'candidate');
    assert.deepEqual({ x: body.vx, z: body.vz }, sampleDebrisDrift(42, body.x, body.z));
    assert.equal(body.generation, 1);
    const cell = getFlotsamCellKey(body);
    cells.set(cell, (cells.get(cell) ?? 0) + 1);
    assert.ok(cells.get(cell)! <= FLOTSAM_SPAWN_CONFIG.cellCap);
    assert.ok(active.slice(0, i).every(b => Math.hypot(b.x - body.x, b.z - body.z) >= 5));
  }
  const untilCapped = Array.from({ length: 64 }, () => makeSlot());
  const manual = Array.from({ length: 64 }, (_, i) => ({ x: 10_000 + 10*i, z: 100 }));
  refreshNaturalFlotsam(untilCapped, ctx, 1000, 42, memory, manual, true, random);
  assert.ok(untilCapped.every(b => !b.active));
  manual.pop();
  const oneAvailable = createFlotsamSpawnMemory(42, 0);
  refreshNaturalFlotsam(untilCapped, ctx, 2000, 42, oneAvailable, manual, true, random);
  assert.ok(untilCapped.every(b => !b.active));
  refreshNaturalFlotsam(untilCapped, ctx, 7000, 42, oneAvailable, manual, true, random);
  assert.equal(untilCapped.filter(b => b.active).length, 1);
  assert.equal(manual.length, 63);
});

test('recycle waits a full uninterrupted out-of-retention period, then retires without teleporting', () => {
  const outside = FLOTSAM_SPAWN_CONFIG.retentionRadius + 60;
  const bodies = [makeSlot(outside, 0, true)];
  const near = { ships: [], observers: [observed(100)] };
  const far = { ships: [], observers: [observed()] };
  const memory = createFlotsamSpawnMemory(42, 0);
  const neverSpawn = (ctx: typeof far, now: number) => refreshNaturalFlotsam(bodies, ctx, now, 42, memory, [], false);
  neverSpawn(far, 1_000);
  neverSpawn(far, 12_999);
  assert.equal(bodies[0]!.active, true);
  neverSpawn(near, 13_000);
  neverSpawn(far, 14_000);
  neverSpawn(far, 25_999);
  assert.equal(bodies[0]!.active, true);
  neverSpawn(far, 26_000);
  assert.equal(bodies[0]!.active, false);
  assert.equal(bodies[0]!.generation, 7);
  assert.equal(bodies[0]!.x, outside);
  assert.ok(bodies[0]!.respawnAt > 26_000);
  let rate = 0;
  const random = () => rate++ % 2 === 0 ? 0 : .5;
  const at = bodies[0]!.respawnAt;
  refreshNaturalFlotsam(bodies, far, at, 42, memory, [], true, random);
  refreshNaturalFlotsam(bodies, far, at + FLOTSAM_SPAWN_CONFIG.normalUnseenMs, 42, memory, [], true, random);
  assert.equal(bodies[0]!.active, true);
  assert.equal(bodies[0]!.generation, 8);
  assert.notEqual(bodies[0]!.x, outside);
});

test('spawn frustum honors bounded camera hints without changing movement position', () => {
  const base = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, posture: 'stand', moving: false, sprinting: false, seq: 1 };
  const narrow = parsePlayerMovePayload({ ...base, fov: 55, aspect: 1.6, eyeHeight: .8 })!;
  const wide = parsePlayerMovePayload({ ...base, fov: 900, aspect: 18, eyeHeight: -5 })!;
  const point = { x: 24, z: -22 };
  assert.equal(createFlotsamSpawnRules({ ships: [], observers: [narrow] }).zone(point), 'candidate');
  assert.equal(createFlotsamSpawnRules({ ships: [], observers: [wide] }).zone(point), 'visible');
  assert.deepEqual([wide.fov, wide.aspect, wide.eyeHeight], [110, 3, .35]);
  assert.deepEqual([wide.x, wide.y, wide.z], [base.x, base.y, base.z]);
  assert.equal(parsePlayerMovePayload({ ...base, fov: NaN })!.fov, undefined);
});

test('starter debris is nearby and immediately collectable, ordinary births reset when either observer turns', () => {
  const pool = Array.from({ length: 64 }, () => makeSlot());
  const ship = createStarterShipConstruct();
  const count = seedStarterFlotsam(pool, ship, 42);
  assert.ok(count >= 4 && count <= 6);
  assert.ok(pool.slice(0, count).every(item => item.active && Math.hypot(item.x, item.z) < 60 && !isPositionOverRaft(ship, item.x, item.z)));
  assert.equal(pool[1]!.kind, 'barrel');
  const first = pool[0]!;
  assert.ok(findFlotsamForPickup(pool, getFlotsamPickupId(0, 1), { x: first.x, y: 0, z: first.z }, 3));
  const dormant = [makeSlot()];
  const memory = createFlotsamSpawnMemory(42, 0);
  memory.probes.push({ x: 0, z: -32, unseenSince: 0 });
  const peaceful = { ships: [], observers: [observed(0, 0, 0, Math.PI), observed(2, 0, 0, Math.PI)] };
  const looking = { ...peaceful, observers: [peaceful.observers[0]!, observed(2, 0)] };
  const noRandom = () => 0;
  refreshNaturalFlotsam(dormant, peaceful, 4_000, 42, memory, [], false, noRandom);
  refreshNaturalFlotsam(dormant, looking, 4_100, 42, memory, [], false, noRandom);
  assert.equal(memory.probes[0]!.unseenSince, null);
  refreshNaturalFlotsam(dormant, peaceful, 4_200, 42, memory, [], false, noRandom);
  refreshNaturalFlotsam(dormant, peaceful, 9_199, 42, memory, [], true, noRandom);
  assert.equal(dormant[0]!.active, false);
  refreshNaturalFlotsam(dormant, peaceful, 9_200, 42, memory, [], true, noRandom);
  assert.equal(dormant[0]!.active, true);
});

test('rare rise can start directly below yellow hull only after its cooldown, then reaches surface outside its edge', () => {
  const pool = [makeSlot(), makeSlot()];
  const ship = createStarterShipConstruct();
  const ctx = { ships: [ship], observers: [observed()] };
  const cfg = FLOTSAM_SPAWN_CONFIG;
  const memory = createFlotsamSpawnMemory(42, 0);
  const forced = () => 0;
  refreshNaturalFlotsam(pool, ctx, cfg.emergenceCooldownMs - 1, 42, memory, [], true, forced, forced);
  assert.ok(pool.every(body => !body.active));
  refreshNaturalFlotsam(pool, ctx, cfg.emergenceCooldownMs, 42, memory, [], true, forced, forced);
  const rising = pool[0]! as ReturnType<typeof makeSlot> & { emerging?: boolean; surfaceOffset?: number };
  assert.ok(rising.active && rising.emerging && rising.surfaceOffset! < -1.7);
  assert.ok(isPositionOverRaft(ship, rising.x, rising.z));
  assert.equal(findFlotsamForPickup(pool, getFlotsamPickupId(0, 1), { x: rising.x, y: 0, z: rising.z }, 5), undefined);
  const at = { x: rising.x, z: rising.z, depth: rising.surfaceOffset! };
  // Stay put for a tick with no horizontal dt across the whole hull; rise is a real offset, not a teleport.
  stepEmergingFlotsam(rising, .39, [ship], 42, .05, 1);
  assert.ok(rising.surfaceOffset! > at.depth && rising.surfaceOffset! < 0);
  memory.nextEmergenceAt = 92_000; // A second trial must wait while the first is still rising.
  refreshNaturalFlotsam(pool, ctx, 92_000, 42, memory, [], true, forced, forced);
  assert.equal(pool[1]!.active, false);
  for (let step = 0; step < 1200 && rising.emerging; step++) {
    stepEmergingFlotsam(rising, .39, [ship], 42, .05, 1);
    if (isPositionOverRaft(ship, rising.x, rising.z, .4)) assert.ok(rising.surfaceOffset! < -1.1);
  }
  assert.equal(rising.surfaceOffset, 0);
  assert.equal(rising.emerging, false);
  assert.ok(!isPositionOverRaft(ship, rising.x, rising.z, .4));
  assert.ok(findFlotsamForPickup(pool, getFlotsamPickupId(0, 1), { x: rising.x, y: 0, z: rising.z }, 5));
});

test('the raft overtakes nearly stationary salvage and new stock keeps appearing ahead', (t) => {
  for (const seed of [1, 42, 128, 2026, 32891]) {
    const ship = createStarterShipConstruct();
    const pool = Array.from({ length: 64 }, () => makeSlot() as ReturnType<typeof makeSlot> & { passingShipId?: string });
    const memory = createFlotsamSpawnMemory(seed, 0);
    assert.equal(seedStarterFlotsam(pool, ship, seed), 6);
    const crossed = new Set<string>();
    const passages: number[] = [];
    let sailDistance = 0;
    const distances: number[] = [];
    const step = .2;
    const physics = new RaftReaction();
    const initial = createFlotsamPassage(ship, seed)!;
    const lanes = pool.slice(0, 6).map(body => passageLongitudinal(initial, body));
    const spacing = lanes.slice(1).map((along, i) => lanes[i]! - along);
    assert.ok(spacing.every(gap => gap >= 5.5 && gap <= 10.5));
    assert.ok(spacing.some(gap => Math.abs(gap - spacing[0]!) > 1));
    for (let frame = 1; frame <= 5 * 60 / step; frame++) {
      const { dx, dz } = physics.step(ship, [], step, seed);
      const hull = { x: dx / step, z: dz / step };
      sailDistance += Math.hypot(dx, dz);
      const lane = createFlotsamPassage(ship, seed)!;
      const at = frame * step;
      const observer = observed(ship.origin.x, ship.origin.z, 0, (at / 13) % (2 * Math.PI));
      pool.forEach((body, slot) => {
        if (!body.active || body.passingShipId !== ship.id) return;
        const id = getFlotsamPickupId(slot, body.generation);
        stepFloatingBody(body, .3, [], ship, sampleDebrisDrift(seed, body.x, body.z), step);
        if (crossed.has(id) || passageLongitudinal(lane, body) < 0) return;
        const relative = Math.hypot(body.vx - hull.x, body.vz - hull.z);
        assert.ok(relative >= .4 && relative <= .75);
        assert.ok(Math.hypot(body.vx, body.vz) < .05);
        assert.ok(Math.hypot(lane.center.x - body.x, lane.center.z - body.z, 1.6) < 4.2, JSON.stringify({ seed, at, body, lane }));
        assert.ok(findFlotsamForPickup(pool, id, observer, 4.8));
        crossed.add(id);
        passages.push(at);
        distances.push(sailDistance);
      });
      if (frame % 5 === 0) refreshNaturalFlotsam(pool, { ships: [ship], observers: [observer] }, at * 1000,
        seed, memory, [], true, () => .9, () => 1, [lane]);
    }
    t.diagnostic(`seed ${seed}: visits ${passages.length}, first ${passages[0]} s, last ${passages.at(-1)} s`);
    assert.ok(passages[0]! < 6);
    const gaps = passages.slice(1).map((at, i) => at - passages[i]!);
    assert.ok(passages.length >= 19 && passages.at(-1)! > 275);
    assert.ok(Math.max(...gaps) < 36);
    const averageMeters = (distances.at(-1)! - distances[0]!) / gaps.length;
    t.diagnostic(`seed ${seed}: mean gap ${averageMeters.toFixed(1)} m`);
    assert.ok(averageMeters >= 7 && averageMeters <= 9);
  }
});

test('passing lane retains save identity and clears a picked-up generation', () => {
  const ship = createStarterShipConstruct();
  const pool = Array.from({ length: 64 }, () => makeSlot()) as (ReturnType<typeof makeSlot> & FlotsamSaveData)[];
  seedStarterFlotsam(pool, ship, 42);
  const snap = createInitialWorldSnapshot({ name: 'flow', worldSeed: 42 });
  const reopened = migrateWorldSnapshot({ ...snap, constructs: [ship], flotsam: pool });
  const first = reopened.flotsam![0]!;
  assert.equal(first.passingShipId, ship.id);
  assert.equal(first.generation, 1);
  const oldId = getFlotsamPickupId(0, pool[0]!.generation);
  retireFlotsam(pool[0]!, 2500);
  assert.equal(pool[0]!.passingShipId, undefined);
  assert.equal(findFlotsamForPickup(pool, oldId, { x: pool[0]!.x, y: 0, z: pool[0]!.z }, 4.8), undefined);
});

test('co-op passage uses the shared room cap and gives separate ships upstream slots', () => {
  const a = createStarterShipConstruct();
  const b = { ...createStarterShipConstruct(), id: 'boat-b', origin: { x: 400, y: 0, z: 0 } };
  const pool = Array.from({ length: 64 }, () => makeSlot() as ReturnType<typeof makeSlot> & { passingShipId?: string });
  const manual = Array.from({ length: 60 }, (_, i) => ({ x: 1000 + i * 10, z: 0 }));
  const memory = createFlotsamSpawnMemory(42, 0);
  const ctx = { ships: [a, b], observers: [observed(), observed(400), observed(180, 20)] };
  const lanes = [createFlotsamPassage(a, 42)!, createFlotsamPassage(b, 42)!];
  for (let seconds = 1; seconds <= 30; seconds++) {
    refreshNaturalFlotsam(pool, ctx, seconds * 1000, 42, memory, manual, true, () => .5, () => 1, lanes);
    assert.ok(pool.filter(body => body.active).length + manual.length <= FLOTSAM_SPAWN_CONFIG.roomCap);
  }
  for (const ship of [a,b]) assert.ok(pool.some(body => body.active && body.passingShipId === ship.id));
});


test('a naturally respawning slot emits every cargo type on the surface', () => {
  const pool = [makeSlot()];
  const seen = new Set<string>();
  let large = 0;
  const context = { ships: [], observers: [observed(0, 0, 0, Math.PI)] };
  const memory = createFlotsamSpawnMemory(42, 0);
  for (let i = 0; i < 300; i++) {
    const now = (i + 1) * 30_000;
    memory.probes = [{ x: 0, z: -32, unseenSince: now - FLOTSAM_SPAWN_CONFIG.normalUnseenMs }];
    refreshNaturalFlotsam(pool, context, now, 42, memory, [], true, () => 0, () => 1);
    assert.ok(pool[0]!.active);
    assert.equal(pool[0]!.generation, i + 1);
    assert.equal(pool[0]!.surfaceOffset, 0);
    if ((FLOATING_SALVAGE as readonly string[]).includes(pool[0]!.kind)) { large++; seen.add(pool[0]!.kind); }
    retireFlotsam(pool[0]!, now);
  }
  assert.deepEqual([...seen].sort(), [...FLOATING_SALVAGE].sort());
  assert(large >= 24 && large <= 36, `large: ${large}/300`);
});


test('four active large debris block more large births without stopping small debris', () => {
  const pool = [makeSlot(), makeSlot(), makeSlot(), makeSlot(), makeSlot()];
  for (let i=0;i<4;i++) Object.assign(pool[i]!, {active:true,kind:FLOATING_SALVAGE[i],x:20+i*14,z:15});
  const context={ships:[],observers:[observed(0,0,0,Math.PI)]};
  const memory=createFlotsamSpawnMemory(42,0);
  for(let i=0;i<45;i++){
    const now=(i+1)*30_000;
    memory.probes=[{x:0,z:-32,unseenSince:now-FLOTSAM_SPAWN_CONFIG.normalUnseenMs}];
    refreshNaturalFlotsam(pool,context,now,42,memory,[],true,()=>0,()=>1);
    assert(pool[4]!.active);
    assert(!(FLOATING_SALVAGE as readonly string[]).includes(pool[4]!.kind));
    retireFlotsam(pool[4]!,now);
  }
});
