import {
  floatsInSeawater,
  GAME_CONFIG,
  getBodyDensity,
  getBuoyancyRatio,
  getFloatingCenterOffset,
  getWorldDropBody,
  isResourceParcel,
  RESOURCE_STACK_LIMIT,
  getSinkingBodyY,
  getSinkingTerminalSpeed,
  getTerrainHeight,
  resolveRaftMovement,
  SINKING_BODY_DRAG,
  WORLD_GRAVITY_MPS2,
  type ConstructData,
  type DropPhase,
  type PlayerPosture,
  type Vec3,
  type WorldDropSaveData,
} from '@drift/shared';

const THROW_SPEED = 2.2;

export interface DropPhysics extends Vec3 {
  itemId: string;
  count?: number;
  vx: number;
  vy: number;
  vz: number;
  phase: DropPhase;
  onRaft: boolean;
  waterImpactAt: number;
  waterImpactSpeed: number;
}

export function releaseWorldDrop(
  itemId: string, player: Vec3 & { yaw: number; posture: PlayerPosture },
  construct: ConstructData | undefined, count = 1,
): DropPhysics {
  const { halfHeight, radius } = getWorldDropBody(itemId, count);
  const handY = player.y + (player.posture === 'crouch' ? 0.72 : player.posture === 'swim' ? 0.64 : 1.08);
  const vx = -Math.sin(player.yaw) * THROW_SPEED;
  const vz = -Math.cos(player.yaw) * THROW_SPEED;
  const anchor = { x: player.x, y: handY - halfHeight, z: player.z };
  // Sweep the release point as well, so a hand in front of a wall cannot spawn an embedded drop.
  const release = resolveRaftMovement(construct, anchor,
    { x: anchor.x + vx * 0.13, y: anchor.y, z: anchor.z + vz * 0.13 }, radius, halfHeight * 2);
  const body: DropPhysics = {
    x: release.x, y: release.y + halfHeight, z: release.z,
    itemId, count, vx, vy: 0, vz, phase: 'air', onRaft: false, waterImpactAt: 0, waterImpactSpeed: 0,
  };
  if (body.y <= GAME_CONFIG.SEA_LEVEL + halfHeight) enterWater(body);
  return body;
}

function enterWater(body: DropPhysics): void {
  const { waterBody: mass } = getWorldDropBody(body.itemId, body.count ?? 1);
  body.vx *= 0.35;
  body.vz *= 0.35;
  body.vy = Math.max(-8, Math.min(body.vy, 0));
  if (floatsInSeawater(mass)) {
    body.phase = 'floating';
    body.vy = Math.max(-1.25, body.vy * 0.20);
  } else {
    body.phase = 'sinking';
    body.vx = 0;
    body.vz = 0;
  }
}

/** The room drives this only while its clock is running. No renderer or wall time enters motion. */
export function stepWorldDrop(
  body: DropPhysics, construct: ConstructData | undefined, seed: number, dt: number, worldTimeMs: number,
): void {
  const { radius, halfHeight, waterBody: mass } = getWorldDropBody(body.itemId, body.count ?? 1);
  if (body.phase === 'floating') {
    const afloatY = GAME_CONFIG.SEA_LEVEL + getFloatingCenterOffset(mass, halfHeight);
    const lift = getBuoyancyRatio(getBodyDensity(mass), 1) - 1;
    const riseSpeed = Math.min(1.5, 0.2 + 1.2 * Math.sqrt(Math.max(0, lift)));
    const targetVy = Math.max(-1.25, Math.min(riseSpeed, (afloatY - body.y) * 6));
    body.vy += (targetVy - body.vy) * -Math.expm1(-10 * dt);
    body.y += body.vy * dt;
    if (Math.abs(afloatY - body.y) < 0.002 && Math.abs(body.vy) < 0.01) {
      body.y = afloatY;
      body.vy = 0;
    }
    return;
  }
  if (body.phase === 'sinking') {
    const bottom = getTerrainHeight(seed, body.x, body.z) + halfHeight;
    const restingY = Math.min(body.y, bottom);
    body.y = getSinkingBodyY(mass, body.y, restingY, dt, -body.vy);
    const terminal = getSinkingTerminalSpeed(mass);
    body.vy = -terminal + (body.vy + terminal) * Math.exp(-SINKING_BODY_DRAG * dt);
    if (body.y <= restingY) {
      body.phase = 'settled';
      body.vy = 0;
    }
    return;
  }
  if (body.phase === 'raft') {
    const foot = { x: body.x, y: body.y - halfHeight, z: body.z };
    const probe = { ...foot, y: foot.y - 0.02 };
    const support = resolveRaftMovement(construct, foot, probe, radius, halfHeight * 2);
    if (support.y > probe.y + 1e-6) return;
    body.phase = 'air';
    body.onRaft = false;
  }
  if (body.phase !== 'air') return;

  const start = { x: body.x, y: body.y - halfHeight, z: body.z };
  const target = {
    x: start.x + body.vx * dt,
    y: start.y + body.vy * dt - WORLD_GRAVITY_MPS2 * dt * dt * 0.5,
    z: start.z + body.vz * dt,
  };
  const end = resolveRaftMovement(construct, start, target, radius, halfHeight * 2);
  const floor = getTerrainHeight(seed, end.x, end.z);
  const waterFirst = floor < GAME_CONFIG.SEA_LEVEL;
  const surface = Math.max(floor, GAME_CONFIG.SEA_LEVEL);
  const raftContact = end.y > target.y + 1e-6 && target.y < start.y;
  if (raftContact && end.y >= surface - 1e-6) {
    Object.assign(body, { x: end.x, y: end.y + halfHeight, z: end.z, phase: 'raft', onRaft: true, vx: 0, vy: 0, vz: 0 });
    return;
  }

  if (target.y <= surface) {
    // Closed-form descending contact time for the ballistic step.
    const travelY = Math.max(0, start.y - surface);
    const contactDt = Math.min(dt, (body.vy + Math.sqrt(body.vy ** 2 + 2 * WORLD_GRAVITY_MPS2 * travelY)) / WORLD_GRAVITY_MPS2);
    const contact = dt > 0 ? contactDt / dt : 0;
    body.x = start.x + (end.x - start.x) * contact;
    body.z = start.z + (end.z - start.z) * contact;
    body.y = surface + halfHeight;
    body.vy -= WORLD_GRAVITY_MPS2 * contactDt;
    if (waterFirst) {
      if (travelY > 0) {
        body.waterImpactAt = Math.max(1, worldTimeMs - (dt - contactDt) * 1000);
        body.waterImpactSpeed = Math.max(0, -body.vy);
      }
      enterWater(body);
    } else {
      Object.assign(body, { phase: 'settled', vx: 0, vy: 0, vz: 0 });
    }
    return;
  }

  body.x = end.x;
  body.y = end.y + halfHeight;
  body.z = end.z;
  if (Math.abs(end.x - target.x) > 1e-6) body.vx = 0;
  if (Math.abs(end.z - target.z) > 1e-6) body.vz = 0;
  body.vy = Math.abs(end.y - target.y) > 1e-6 ? 0 : body.vy - WORLD_GRAVITY_MPS2 * dt;
}

export function saveWorldDrop(body: DropPhysics & Pick<WorldDropSaveData, 'id' | 'count' | 'createdAt'>): WorldDropSaveData {
  const { id, itemId, count, x, y, z, vx, vy, vz, phase, createdAt, waterImpactAt, waterImpactSpeed } = body;
  return { id, itemId, count, x, y, z, vx, vy, vz, phase, createdAt, waterImpactAt, waterImpactSpeed };
}

type ParcelDrop = DropPhysics & { id: string; count: number };

export function setWorldDropCount(body: ParcelDrop, count: number): void {
  if (body.phase === 'raft' || body.phase === 'settled') {
    body.y += getWorldDropBody(body.itemId, count).halfHeight - getWorldDropBody(body.itemId, body.count).halfHeight;
  }
  body.count = count;
}

export function mergeTouchingParcels(bodies: Iterable<ParcelDrop>, remove: (id: string) => void): void {
  const candidates = [...bodies].filter(body => isResourceParcel(body.itemId, body.count)
    && (body.phase === 'floating' || body.phase === 'raft' || body.phase === 'settled'));
  for (const [i, destination] of candidates.entries()) {
    if (!isResourceParcel(destination.itemId, destination.count) || destination.count >= RESOURCE_STACK_LIMIT) continue;
    const { radius, halfHeight } = getWorldDropBody(destination.itemId, destination.count);
    for (let j = i + 1; j < candidates.length; j++) {
      const source = candidates[j]!;
      if (source.itemId !== destination.itemId || source.phase !== destination.phase || !isResourceParcel(source.itemId, source.count)) continue;
      // No attraction: only physically overlapping cartons on the same surface can consolidate.
      if (Math.abs(destination.y - source.y) > halfHeight * 2
          || Math.hypot(destination.x - source.x, destination.z - source.z) > radius * 2) continue;
      const transfer = Math.min(RESOURCE_STACK_LIMIT - destination.count, source.count);
      const combined = destination.count + transfer;
      destination.vx = (destination.vx * destination.count + source.vx * transfer) / combined;
      destination.vz = (destination.vz * destination.count + source.vz * transfer) / combined;
      setWorldDropCount(destination, combined);
      setWorldDropCount(source, source.count - transfer);
      if (source.count === 0) remove(source.id);
      if (destination.count === RESOURCE_STACK_LIMIT) break;
    }
  }
}
