import {
  createFlotsamSpawnRules,
  FLOTSAM_SPAWN_CONFIG,
  GAME_CONFIG,
  FLOTSAM_SEEDS,
  FLOTSAM_VARIANTS,
  getFlotsamPickupId,
  getFlotsamCellKey,
  type FlotsamSpawnContext,
  type FlotsamBody,
  getTerrainHeight,
  sampleOceanCurrent,
  isPositionOverRaft,
  type ConstructData,
  type FlotsamPosition,
} from '@drift/shared';

import { followCurrent } from './surface-drift-system.js';

interface FloatingBody extends FlotsamPosition {
  vx: number;
  vz: number;
}

type CollectableFlotsam = FloatingBody & FlotsamBody & { respawnAt: number; outsideSince?: number };
const RESPAWN_DELAY_MS = 18_000;

export function retireFlotsam(body: CollectableFlotsam, now: number): void {
  body.active = false;
  body.outsideSince = undefined;
  body.respawnAt = now + RESPAWN_DELAY_MS;
}

export function findFlotsamForPickup(
  bodies: ArrayLike<CollectableFlotsam | undefined>, pickupId: string, player: { x: number; y: number; z: number }, maxDistance: number,
): CollectableFlotsam | undefined {
  const match = /^flotsam:(\d{1,3}):\d+$/.exec(pickupId);
  if (!match) return undefined;
  const index = Number(match[1]);
  const body = bodies[index];
  if (!body?.active || getFlotsamPickupId(index, body.generation) !== pickupId) return undefined;
  return Math.hypot(player.x - body.x, player.y - GAME_CONFIG.SEA_LEVEL, player.z - body.z) <= maxDistance
    ? body : undefined;
}

export function mergeTouchingLeaves(bodies: ArrayLike<CollectableFlotsam | undefined>, now: number): void {
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    if (!a?.active || (a.kind !== 'leaf' && a.kind !== 'leaf-pair')) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      if (!b?.active || (b.kind !== 'leaf' && b.kind !== 'leaf-pair')) continue;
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

/** Slot identity persists; leaving the retention zone starts a timer, never moves a live body. */
export function refreshNaturalFlotsam(
  bodies: ArrayLike<CollectableFlotsam | undefined>, context: FlotsamSpawnContext, now: number, seed: number,
  manualFloating: readonly FlotsamPosition[] = [], spawnAllowed = true, random = Math.random,
): void {
  const cfg = FLOTSAM_SPAWN_CONFIG;
  const rules = createFlotsamSpawnRules(context);
  const active: CollectableFlotsam[] = [];
  const density = new Map<string, number>();
  let slot: CollectableFlotsam | undefined;
  let slotIndex = -1;
  for (let index = 0; index < bodies.length; index++) {
    const body = bodies[index];
    if (!body) continue;
    if (body.active) {
      if (rules.canRetain(body)) body.outsideSince = undefined;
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
  const occupied = [...active, ...manualFloating];
  for (const body of occupied) {
    const key = getFlotsamCellKey(body);
    density.set(key, (density.get(key) ?? 0) + 1);
  }

  const radius = context.radius ?? cfg.spawnRadius;
  // Give disconnected groups independent opportunities, but don't multiply a raft's density
  // merely because several players are standing together on the same deck. Most depleted first.
  const anchors: FlotsamPosition[] = [];
  const distance = (a: FlotsamPosition, b: FlotsamPosition) => Math.hypot(a.x - b.x, a.z - b.z);
  for (const anchor of rules.anchors) {
    if (!anchors.some(a => distance(a, anchor) < radius / 3)) anchors.push(anchor);
  }
  const candidates = anchors.map(anchor => ({
    anchor, count: active.filter(body => distance(body, anchor) <= radius).length,
  })).filter(a => a.count < cfg.nearbyTarget).sort((a, b) => a.count - b.count);

  for (const { anchor } of candidates) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const angle = random() * Math.PI * 2;
      const reach = radius * (attempt < 6 ? .62 : 1);
      if (reach <= cfg.playerSafeRadius) continue;
      const range = Math.sqrt(cfg.playerSafeRadius ** 2 + random() * (reach ** 2 - cfg.playerSafeRadius ** 2));
      const point = { x: anchor.x + Math.cos(angle) * range, z: anchor.z + Math.sin(angle) * range };
      if (rules.zone(point) !== 'candidate' || (density.get(getFlotsamCellKey(point)) ?? 0) >= cfg.cellCap
          || occupied.some(body => distance(body, point) < cfg.minSpawnSpacing)
          || getTerrainHeight(seed, point.x, point.z) >= GAME_CONFIG.SEA_LEVEL) continue;

      const nextGeneration = slot.generation + 1;
      const kind = FLOTSAM_SEEDS[(slotIndex + nextGeneration - 1) % FLOTSAM_SEEDS.length]!.kind;
      const current = sampleOceanCurrent(seed, point.x, point.z);
      Object.assign(slot, {
        ...point, vx: current.x, vz: current.z, active: true, respawnAt: 0, outsideSince: undefined,
        kind, generation: nextGeneration,
      });
      return;
    }
  }
}
