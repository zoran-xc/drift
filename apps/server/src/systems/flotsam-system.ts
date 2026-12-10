import {
  FLOTSAM_DRIFT_BOUND,
  GAME_CONFIG,
  FLOTSAM_SEEDS,
  FLOTSAM_VARIANTS,
  getFlotsamPickupId,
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

type CollectableFlotsam = FloatingBody & FlotsamBody & { respawnAt: number };
const RESPAWN_DELAY_MS = 18_000;

export function retireFlotsam(body: CollectableFlotsam, now: number): void {
  body.active = false;
  body.respawnAt = now + RESPAWN_DELAY_MS;
}

export function findFlotsamForPickup(
  bodies: ArrayLike<CollectableFlotsam | undefined>, pickupId: string, player: { x: number; y: number; z: number }, maxDistance: number,
): CollectableFlotsam | undefined {
  const match = /^flotsam:(\d{1,2}):\d+$/.exec(pickupId);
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
  const blockedX = canFloatAt?.(body.x + dx, body.z) === false || isPositionOverRaft(construct, body.x + dx, body.z, radius);
  if (blockedX) body.vx = 0;
  else body.x += dx;
  const blockedZ = canFloatAt?.(body.x, body.z + dz) === false || isPositionOverRaft(construct, body.x, body.z + dz, radius);
  if (blockedZ) body.vz = 0;
  else body.z += dz;

  if (contact && (blockedX || blockedZ)) {
    slidePinnedBody(body, contact, contactDistance, radius, construct, blockedX, canFloatAt);
  }
}

function slidePinnedBody(
  body: FloatingBody,
  swimmer: Swimmer,
  contactDistance: number,
  radius: number,
  construct: ConstructData | undefined,
  slideAlongZ: boolean,
  canFloatAt?: (x: number, z: number) => boolean,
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
    if (canFloatAt?.(nextX, nextZ) === false || isPositionOverRaft(construct, nextX, nextZ, radius)) continue;
    body.x = nextX;
    body.z = nextZ;
    return;
  }
}

export function placeUpstreamFlotsam(
  body: FloatingBody, index: number, origin: FlotsamPosition, seed: number, construct?: ConstructData, radius = FLOTSAM_VARIANTS[FLOTSAM_SEEDS[index]!.kind].radius,
): boolean {
  const slot = FLOTSAM_SEEDS[index]!;
  const current = sampleOceanCurrent(seed, origin.x, origin.z);
  const speed = Math.hypot(current.x, current.z);
  const fx = current.x / speed;
  const fz = current.z / speed;
  const distance = 5 + Math.abs(slot.x);
  // Stagger entry distances and lanes; rotate alternate lanes to avoid shore and large rafts.
  for (const lane of [slot.z, -slot.z, slot.z * 1.5, -slot.z * 1.5, 0]) {
    const x = origin.x - fx * distance - fz * lane;
    const z = origin.z - fz * distance + fx * lane;
    if (getTerrainHeight(seed, x, z) >= GAME_CONFIG.SEA_LEVEL || isPositionOverRaft(construct, x, z, radius)) continue;
    Object.assign(body, { x, z, vx: fx * speed, vz: fz * speed });
    return true;
  }
  return false;
}

export function recycleFlotsam(
  body: FloatingBody, index: number, origin: FlotsamPosition, seed: number,
  swimmers: readonly Swimmer[], construct?: ConstructData,
): boolean {
  if (Math.hypot(body.x - origin.x, body.z - origin.z) <= FLOTSAM_DRIFT_BOUND
      || swimmers.some((swimmer) => swimmer.posture === 'swim'
        && Math.hypot(body.x - swimmer.x, body.z - swimmer.z) < 5)) return false;
  return placeUpstreamFlotsam(body, index, origin, seed, construct);
}
