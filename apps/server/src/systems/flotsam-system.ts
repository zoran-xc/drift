import {
  createFlotsamSpawnRules,
  FLOTSAM_SPAWN_CONFIG,
  GAME_CONFIG,
  FLOTSAM_SEEDS,
  FLOTSAM_VARIANTS,
  FLOATING_SALVAGE,
  isFloatingSalvage,
  getFlotsamPickupId,
  getFlotsamCellKey,
  type FlotsamSpawnContext,
  type FlotsamBody,
  getTerrainHeight,
  sampleOceanCurrent,
  sampleDebrisDrift,
  isPositionOverRaft,
  type ConstructData,
  type FlotsamPosition,
} from '@drift/shared';

import { createFlotsamPassage, passageLongitudinal, PASSAGE, samplePassagePoint, type FlotsamPassage } from './flotsam-passage.js';
import { followCurrent } from './surface-drift-system.js';

interface FloatingBody extends FlotsamPosition {
  vx: number;
  vz: number;
}

type CollectableFlotsam = FloatingBody & FlotsamBody & { respawnAt: number; outsideSince?: number; passingShipId?: string };
const RESPAWN_DELAY_MS = 18_000;

export function retireFlotsam(body: CollectableFlotsam, now: number): void {
  body.active = false;
  body.emerging = false;
  body.surfaceOffset = 0;
  body.outsideSince = undefined;
  body.passingShipId = undefined;
  body.respawnAt = now + RESPAWN_DELAY_MS;
}

export function findFlotsamForPickup(
  bodies: ArrayLike<CollectableFlotsam | undefined>, pickupId: string, player: { x: number; y: number; z: number }, maxDistance: number,
): CollectableFlotsam | undefined {
  const match = /^flotsam:(\d{1,3}):\d+$/.exec(pickupId);
  if (!match) return undefined;
  const index = Number(match[1]);
  const body = bodies[index];
  if (!body?.active || body.emerging || getFlotsamPickupId(index, body.generation) !== pickupId) return undefined;
  return Math.hypot(player.x - body.x, player.y - GAME_CONFIG.SEA_LEVEL, player.z - body.z) <= maxDistance
    ? body : undefined;
}

export function mergeTouchingLeaves(bodies: ArrayLike<CollectableFlotsam | undefined>, now: number): void {
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    if (!a?.active || a.emerging || (a.kind !== 'leaf' && a.kind !== 'leaf-pair')) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      if (!b?.active || b.emerging || (b.kind !== 'leaf' && b.kind !== 'leaf-pair')) continue;
      const size: number = FLOTSAM_VARIANTS[a.kind].count + FLOTSAM_VARIANTS[b.kind].count;
      if (size > 3 || Math.hypot(a.x - b.x, a.z - b.z) > .43) continue;
      a.kind = size === 2 ? 'leaf-pair' : 'leaf-bundle';
      a.generation++;
      retireFlotsam(b, now);
      if (a.kind === 'leaf-bundle') break;
    }
  }
}

interface Swimmer extends FlotsamPosition {
  y: number;
  posture: string;
}

export function stepFloatingBody(
  body: FloatingBody,
  radius: number,
  swimmers: Iterable<Swimmer>,
  construct: ConstructData | undefined,
  current: FlotsamPosition,
  dt: number,
  response = 3,
  canFloatAt?: (x: number, z: number) => boolean,
  otherHulls: readonly ConstructData[] = [],
): void {
  followCurrent(body, current, response, dt);
  let dx = body.vx * dt;
  let dz = body.vz * dt;
  const contactDistance = GAME_CONFIG.PLAYER_RADIUS + radius;
  let contact: Swimmer | undefined;
  for (const swimmer of swimmers) {
    if (swimmer.posture !== 'swim' ||
        swimmer.y + GAME_CONFIG.PLAYER_HEIGHT < GAME_CONFIG.SEA_LEVEL - radius ||
        swimmer.y > GAME_CONFIG.SEA_LEVEL + radius) continue;
    const offsetX = body.x + dx - swimmer.x;
    const offsetZ = body.z + dz - swimmer.z;
    const distance = Math.hypot(offsetX, offsetZ);
    if (distance >= contactDistance) continue;
    contact = swimmer;

    const normalX = distance > 1e-6 ? offsetX / distance : 1;
    const normalZ = distance > 1e-6 ? offsetZ / distance : 0;
    const separation = contactDistance - distance;
    dx += normalX * separation;
    dz += normalZ * separation;
    const pushSpeed = Math.min(separation / dt, GAME_CONFIG.SWIM_SPEED);
    const normalSpeed = body.vx * normalX + body.vz * normalZ;
    const impulse = Math.max(0, pushSpeed - normalSpeed);
    body.vx += normalX * impulse;
    body.vz += normalZ * impulse;
  }

  // Resolve the axes separately so the current and swimmers can slide debris along the hull.
  const blocked = (x: number, z: number) => canFloatAt?.(x, z) === false
    || isPositionOverRaft(construct, x, z, radius) || otherHulls.some(hull => isPositionOverRaft(hull, x, z, radius));
  const blockedX = blocked(body.x + dx, body.z);
  if (blockedX) body.vx = 0;
  else body.x += dx;
  const blockedZ = blocked(body.x, body.z + dz);
  if (blockedZ) body.vz = 0;
  else body.z += dz;

  if (contact && (blockedX || blockedZ)) {
    slidePinnedBody(body, contact, contactDistance, blockedX, blocked);
  }
  if (isPositionOverRaft(construct, body.x, body.z, radius)
    || otherHulls.some(hull => isPositionOverRaft(hull, body.x, body.z, radius))) {
    for (const clearance of [.06, .12, .24]) {
      for (let edge = 0; edge < 8; edge++) {
        const angle = edge * Math.PI / 4;
        const x = body.x + Math.cos(angle) * clearance;
        const z = body.z + Math.sin(angle) * clearance;
        if (blocked(x, z)) continue;
        body.x = x;
        body.z = z;
        return;
      }
    }
  }
}

function slidePinnedBody(
  body: FloatingBody,
  swimmer: Swimmer,
  contactDistance: number,
  slideAlongZ: boolean,
  blocked: (x: number, z: number) => boolean,
): void {
  const x = body.x - swimmer.x;
  const z = body.z - swimmer.z;
  if (Math.hypot(x, z) >= contactDistance) return;

  const normal = slideAlongZ ? x : z;
  const along = slideAlongZ ? z : x;
  const tangent = Math.sqrt(contactDistance * contactDistance - normal * normal);
  const preferred = Math.sign(along) || 1;
  for (const side of [preferred, -preferred]) {
    const nextX = slideAlongZ ? body.x : swimmer.x + side * tangent;
    const nextZ = slideAlongZ ? swimmer.z + side * tangent : body.z;
    if (blocked(nextX, nextZ)) continue;
    body.x = nextX;
    body.z = nextZ;
    return;
  }
}

interface SpawnProbe extends FlotsamPosition { unseenSince: number | null; blockedSince?: number; passingShipId?: string }

export interface FlotsamSpawnMemory {
  probes: SpawnProbe[];
  nextEmergenceAt: number;
  chanceState: number;
  passingState: number;
}

export function createFlotsamSpawnMemory(seed: number, now: number, nextEmergenceAt?: number): FlotsamSpawnMemory {
  return {
    probes: [],
    nextEmergenceAt: nextEmergenceAt ?? now + FLOTSAM_SPAWN_CONFIG.emergenceCooldownMs,
    passingState: (seed ^ 0x1527a93c) >>> 0,
    chanceState: (seed ^ (now | 0)) >>> 0,
  };
}

function nextChance(memory: FlotsamSpawnMemory): number {
  memory.chanceState = (Math.imul(memory.chanceState, 1664525) + 1013904223) >>> 0;
  return memory.chanceState / 0x100000000;
}

function nextPassing(memory: FlotsamSpawnMemory): number {
  memory.passingState = (Math.imul(memory.passingState, 1664525) + 1013904223) >>> 0;
  return memory.passingState / 0x100000000;
}

type NaturalPool = ArrayLike<CollectableFlotsam | undefined>;
const distance = (a: FlotsamPosition, b: FlotsamPosition) => Math.hypot(a.x - b.x, a.z - b.z);

function activate(
  body: CollectableFlotsam, index: number, at: FlotsamPosition, seed: number, surfaceOffset = 0, lane?: FlotsamPassage, seasonSec = 0, starter = false, allowLarge = true,
): void {
  const generation = body.generation + 1;
  const sequence = index + generation - 1;
  const roll = (Math.imul(seed ^ index * 5471 ^ generation * 27961, 1597334677) >>> 0) / 0x100000000;
  const largeIndex = Math.floor(roll * 50) % FLOATING_SALVAGE.length;
  const kind = starter && index === 1 ? 'barrel'
    : !starter && allowLarge && surfaceOffset === 0 && roll < FLOTSAM_SPAWN_CONFIG.largeSpawnChance ? FLOATING_SALVAGE[largeIndex]!
    : FLOTSAM_SEEDS[sequence % FLOTSAM_SEEDS.length]!.kind;
  const current = (surfaceOffset < 0 ? sampleOceanCurrent : sampleDebrisDrift)(seed, at.x, at.z, seasonSec);
  Object.assign(body, {
    x: at.x, z: at.z, vx: current.x, vz: current.z, active: true, respawnAt: 0,
    kind, generation, passingShipId: lane?.shipId, outsideSince: undefined, surfaceOffset, emerging: surfaceOffset < 0,
  });
}

/** Starter debris is never replenished by this path; the room clears the saved marker at creation. */
export function seedStarterFlotsam(
  bodies: NaturalPool, ship: ConstructData, seed: number, manualFloating: readonly FlotsamPosition[] = [], seasonSec = 0,
): number {
  const lane = createFlotsamPassage(ship, seed, seasonSec);
  if (!lane) return 0;
  const memory = createFlotsamSpawnMemory(seed, 0);
  const random = () => nextPassing(memory);
  const occupied: FlotsamPosition[] = [...manualFloating];
  let count = 0;
  let along = -(.9 + random() * 1.2);
  for (let i = 0; i < FLOTSAM_SPAWN_CONFIG.starterCount; i++) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const point = samplePassagePoint(lane, along, random);
      if (occupied.length >= FLOTSAM_SPAWN_CONFIG.roomCap
          || occupied.filter(item => getFlotsamCellKey(item) === getFlotsamCellKey(point)).length >= FLOTSAM_SPAWN_CONFIG.cellCap
          || occupied.some(item => distance(item, point) < FLOTSAM_SPAWN_CONFIG.minSpawnSpacing)
          || getTerrainHeight(seed, point.x, point.z) >= GAME_CONFIG.SEA_LEVEL
          || isPositionOverRaft(ship, point.x, point.z, .70)) continue;
      const body = bodies[count];
      if (!body || body.active) break;
      activate(body, count, point, seed, 0, lane, seasonSec, true);
      occupied.push(point);
      count++;
      break;
    }
    along -= 5.5 + random() * 5;
  }
  return count;
}

/** Keep rising debris below submerged supports; only cross the surface once clear of all hulls. */
export function stepEmergingFlotsam(
  body: CollectableFlotsam, radius: number, ships: readonly ConstructData[], seed: number, dt: number, response: number, seasonSec = 0,
): void {
  let offset = body.surfaceOffset ?? 0;
  const hullClearance = 1.05 + radius;
  const nearHull = () => ships.some(ship => isPositionOverRaft(ship, body.x, body.z, radius + .65));
  const underHull = () => ships.some(ship => isPositionOverRaft(ship, body.x, body.z, radius + .28));
  const canFloatAt = (x: number, z: number) => getTerrainHeight(seed, x, z) < GAME_CONFIG.SEA_LEVEL + offset - radius;
  const current = sampleOceanCurrent(seed, body.x, body.z, seasonSec);
  // Deep bodies freely cross beneath the wood; shallow bodies slide along it, never crossing it.
  const blockers = offset > -hullClearance ? ships : [];
  stepFloatingBody(body, radius + .28, [], blockers[0], current, dt, response, canFloatAt, blockers.slice(1));
  if (underHull() && offset > -hullClearance) offset = Math.max(-hullClearance, offset - dt);
  else if (!nearHull() || offset <= -hullClearance) {
    const ceiling = nearHull() ? -hullClearance : 0;
    offset = Math.min(ceiling, offset + dt * .52);
  }
  body.surfaceOffset = offset;
  if (offset >= 0) {
    body.emerging = false;
    const drift = sampleDebrisDrift(seed, body.x, body.z, seasonSec);
    body.vx = drift.x;
    body.vz = drift.z;
  }
}

/** Every observation of an exact candidate resets the continuous unseen timer. */
export function refreshNaturalFlotsam(
  bodies: NaturalPool, context: FlotsamSpawnContext, now: number, seed: number, memory: FlotsamSpawnMemory,
  manualFloating: readonly FlotsamPosition[] = [], spawnAllowed = true, random = Math.random,
  emergenceRandom = () => nextChance(memory), lanes: readonly FlotsamPassage[] = [], seasonSec = 0,
): void {
  const cfg = FLOTSAM_SPAWN_CONFIG;
  const rules = createFlotsamSpawnRules(context);
  memory.probes = memory.probes.filter(probe => {
    const zone = rules.zone(probe);
    if (zone === 'outside' || zone === 'near') return false;
    if (zone === 'visible') {
      probe.unseenSince = null;
      probe.blockedSince ??= now;
      return now - probe.blockedSince < cfg.normalUnseenMs;
    }
    probe.blockedSince = undefined;
    probe.unseenSince ??= now;
    return true;
  });
  const active: CollectableFlotsam[] = [];
  let slot: CollectableFlotsam | undefined;
  let slotIndex = -1;
  for (let index = 0; index < bodies.length; index++) {
    const body = bodies[index];
    if (!body) continue;
    if (body.active) {
      const lane = body.passingShipId ? lanes.find(l => l.shipId === body.passingShipId) : undefined;
      const passed = lane && passageLongitudinal(lane, body) > PASSAGE.downstreamLimit
        && !rules.canSee(body) && !context.observers.some(observer => distance(observer, body) < cfg.visibleRadius);
      if (!passed && rules.canRetain(body)) body.outsideSince = undefined;
      else {
        body.outsideSince ??= now;
        if (now - body.outsideSince >= cfg.unseenMs) retireFlotsam(body, now);
      }
    }
    if (!body.active) {
      if (spawnAllowed && !slot && body.respawnAt <= now) {
        slot = body;
        slotIndex = index;
      }
      continue;
    }
    if (spawnAllowed) active.push(body);
  }
  if (!slot || active.length + manualFloating.length >= cfg.roomCap) return;
  const allowLarge = active.filter(body => isFloatingSalvage(body.kind)).length < cfg.largeRoomCap;
  const occupied = [...active, ...manualFloating];
  const density = new Map<string, number>();
  for (const body of occupied) {
    const key = getFlotsamCellKey(body);
    density.set(key, (density.get(key) ?? 0) + 1);
  }
  const available = (point: FlotsamPosition) => (density.get(getFlotsamCellKey(point)) ?? 0) < cfg.cellCap
    && !occupied.some(body => distance(body, point) < cfg.minSpawnSpacing)
    && getTerrainHeight(seed, point.x, point.z) < GAME_CONFIG.SEA_LEVEL;
  const radius = context.radius ?? cfg.spawnRadius;
  const anchors: FlotsamPosition[] = [];
  for (const anchor of rules.anchors) {
    if (!anchors.some(a => distance(a, anchor) < radius / 3)) anchors.push(anchor);
  }

  // Rare births consume the same one-object budget and the same caps. Unlike ordinary births, a
  // body can originate anywhere in range, including beneath the raft. No surface pop in yellow.
  if (anchors.length && now >= memory.nextEmergenceAt && !active.some(body => body.emerging)) {
    memory.nextEmergenceAt = now + cfg.emergenceRetryMs;
    if (emergenceRandom() < cfg.emergenceChance) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const anchor = anchors[Math.floor(emergenceRandom() * anchors.length)] ?? anchors[0]!;
        const angle = emergenceRandom() * Math.PI * 2;
        const range = attempt === 0 && emergenceRandom() < .35 ? 0
          : Math.sqrt(emergenceRandom()) * radius * (attempt < 6 ? .12 : 1);
        const point = { x: anchor.x + Math.cos(angle) * range, z: anchor.z + Math.sin(angle) * range };
        if (!rules.inRange(point) || !available(point)) continue;
        const offset = Math.max(-18, getTerrainHeight(seed, point.x, point.z) - GAME_CONFIG.SEA_LEVEL + 1.0);
        if (offset >= -1.7) continue;
        activate(slot, slotIndex, point, seed, offset, undefined, seasonSec);
        memory.nextEmergenceAt = now + cfg.emergenceCooldownMs;
        return;
      }
    }
  }

  if (refreshPassingLane(lanes, memory, active, available, rules, now, slot, slotIndex, seed, seasonSec, allowLarge)) return;
  // Distant co-op observers can fill the ambient pool before an unseen entry matures.
  const passingReserve = Math.max(0, Math.min(12, lanes.length * 6) - active.filter(body => body.passingShipId).length);
  if (occupied.length + passingReserve >= cfg.roomCap) return;

  const candidates = anchors.map(anchor => ({
    anchor, count: active.filter(body => !body.passingShipId && distance(body, anchor) <= radius).length,
  })).filter(a => a.count < cfg.nearbyTarget).sort((a, b) => a.count - b.count);
  memory.probes = memory.probes.filter(probe => probe.passingShipId
    || (available(probe) && candidates.some(a => distance(a.anchor, probe) <= radius)));

  for (const { anchor } of candidates) {
    const ready = memory.probes.findIndex(probe => !probe.passingShipId && probe.unseenSince !== null
      && now - probe.unseenSince >= cfg.normalUnseenMs && distance(anchor, probe) <= radius);
    if (ready >= 0) {
      activate(slot, slotIndex, memory.probes[ready]!, seed, 0, undefined, seasonSec, false, allowLarge);
      memory.probes.splice(ready, 1);
      return;
    }
  }

  // Small rotating exact-point probe pool per anchor. No blind per-cell approximations and no
  // unbounded map as players move: anywhere visible continuously, a probe never matures.
  for (const { anchor } of candidates) {
    let count = memory.probes.filter(probe => !probe.passingShipId && probe.unseenSince !== null && distance(anchor, probe) <= radius).length;
    for (let attempt = 0; attempt < 12 && count < 4; attempt++) {
      const angle = random() * Math.PI * 2;
      const reach = radius * (attempt < 6 ? .62 : 1);
      if (reach <= cfg.playerSafeRadius) continue;
      const range = Math.sqrt(cfg.playerSafeRadius ** 2 + random() * (reach ** 2 - cfg.playerSafeRadius ** 2));
      const point = { x: anchor.x + Math.cos(angle) * range, z: anchor.z + Math.sin(angle) * range };
      if (rules.zone(point) !== 'candidate' || !available(point)
          || memory.probes.some(probe => distance(probe, point) < cfg.minSpawnSpacing)) continue;
      memory.probes.push({ ...point, unseenSince: now });
      count++;
    }
  }
}

function refreshPassingLane(
  lanes: readonly FlotsamPassage[], memory: FlotsamSpawnMemory, active: readonly CollectableFlotsam[],
  available: (point: FlotsamPosition) => boolean, rules: ReturnType<typeof createFlotsamSpawnRules>,
  now: number, slot: CollectableFlotsam, index: number, seed: number, seasonSec: number, allowLarge: boolean,
): boolean {
  const routes = lanes.map(lane => ({
    lane, occupied: active.filter(body => body.passingShipId === lane.shipId).map(body => passageLongitudinal(lane, body)),
  })).sort((a, b) => a.occupied.length - b.occupied.length);
  memory.probes = memory.probes.filter(probe => {
    if (!probe.passingShipId) return true;
    const route = routes.find(({ lane }) => lane.shipId === probe.passingShipId);
    return route && route.occupied.length < PASSAGE.maxPerShip
      && passageLongitudinal(route.lane, probe) < -PASSAGE.entryNear + 5;
  });
  const random = () => nextPassing(memory);
  for (const { lane, occupied } of routes) {
    if (occupied.length >= PASSAGE.maxPerShip) continue;
    const pending = memory.probes.find(probe => probe.passingShipId === lane.shipId);
    if (pending) {
      if (pending.unseenSince !== null && now - pending.unseenSince >= FLOTSAM_SPAWN_CONFIG.normalUnseenMs) {
        memory.probes.splice(memory.probes.indexOf(pending), 1);
        const along = passageLongitudinal(lane, pending);
        if (available(pending) && occupied.every(d => Math.abs(d - along) >= PASSAGE.minLongitudinalSpacing)) {
          activate(slot, index, pending, seed, 0, lane, seasonSec, false, allowLarge);
          return true;
        }
      }
      continue;
    }
    const upstream = occupied.filter(along => along < -25);
    const farthest = Math.min(-PASSAGE.entryNear + 6, ...upstream);
    const reach = farthest - (6.6 + random() * 4.8);
    if (reach < -PASSAGE.entryFar) continue;
    for (let attempt = 0; attempt < 8; attempt++) {
      const along = Math.min(-PASSAGE.entryNear, reach - attempt * .85);
      if (along < -PASSAGE.entryFar) break;
      const point = samplePassagePoint(lane, along, random);
      if (rules.zone(point) !== 'candidate' || !available(point)) continue;
      memory.probes.push({ ...point, unseenSince: now, passingShipId: lane.shipId });
      break;
    }
  }
  return false;
}
