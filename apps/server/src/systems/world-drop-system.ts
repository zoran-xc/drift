import {
  floatsInSeawater,
  GAME_CONFIG,
  getBodyDensity,
  getPlayerEyeHeight,
  getConstructBuoyancy,
  getConstructGridSize,
  getBuoyancyRatio,
  getFloatingCenterOffset,
  getOceanEnvironment,
  getOceanTimeSec,
  getRaftDeckOffset,
  getRaftWaveTransform,
  getWaveHeight,
  getWorldDropBody,
  isResourceParcel,
  RESOURCE_STACK_LIMIT,
  getSinkingBodyY,
  getSinkingTerminalSpeed,
  getTerrainHeight,
  resolveRaftMovement,
  SINKING_BODY_DRAG,
  smoothStep,
  WAVE_PERIOD_SEC,
  WORLD_GRAVITY_MPS2,
  type ConstructData,
  type DropPhase,
  type DropChargeLevel,
  type PlayerPosture,
  type RaftMotion,
  type RaftWaveTransform,
  type WaterImpactMaterial,
  type Vec3,
  type WorldDropSaveData,
} from '@drift/shared';

export const DROP_INTERACTION_GRACE_MS = 500;

const THROW_SPEED = [2.2, 4.4, 7.3, 10.6] as const;
const THROW_UP_BIAS = [0.09, 0.11, 0.14, 0.18] as const;

export interface DropPhysics extends Vec3 {
  itemId: string;
  count?: number;
  boxed?: boolean;
  vx: number;
  vy: number;
  vz: number;
  phase: DropPhase;
  onRaft: boolean;
  waterImpactAt: number;
  waterImpactSpeed: number;
}

export function releaseWorldDrop(
  itemId: string, player: Vec3 & { yaw: number; pitch?: number; posture: PlayerPosture },
  construct: ConstructData | undefined, count = 1, chargeLevel: DropChargeLevel = 1, boxed?: boolean,
): DropPhysics {
  const { halfHeight, radius } = getWorldDropBody(itemId, count, boxed);
  const shoulder = player.posture === 'swim' ? .63 : getPlayerEyeHeight(player.posture) - .25;
  const yaw = player.yaw;
  const pitch = Math.max(-1.14, Math.min(.94, player.pitch ?? 0));
  const forwardX = -Math.sin(yaw), forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
  const length = .36 * Math.cos(pitch);
  const center = { x: player.x, y: player.y + shoulder - halfHeight, z: player.z };
  // Sweep to the right hand and then its release point instead of spawning through a solid corner.
  const hand = resolveRaftMovement(construct, center, {
    x: center.x + rightX * .26, y: center.y, z: center.z + rightZ * .26,
  }, radius, halfHeight * 2);
  const release = resolveRaftMovement(construct, hand, {
    x: hand.x + forwardX * length, y: hand.y + Math.sin(pitch) * .17, z: hand.z + forwardZ * length,
  }, radius, halfHeight * 2);
  const tier = chargeLevel - 1;
  const speed = THROW_SPEED[tier] ?? THROW_SPEED[0];
  const elevation = pitch + (THROW_UP_BIAS[tier] ?? THROW_UP_BIAS[0]);
  const horizontal = speed * Math.cos(elevation);
  const body: DropPhysics = {
    x: release.x, y: release.y + halfHeight, z: release.z,
    itemId, count, ...(boxed === undefined ? {} : { boxed }), vx: forwardX * horizontal, vy: Math.sin(elevation) * speed, vz: forwardZ * horizontal,
    phase: 'air', onRaft: false, waterImpactAt: 0, waterImpactSpeed: 0,
  };
  if (body.y <= GAME_CONFIG.SEA_LEVEL + halfHeight) enterWater(body);
  return body;
}

function enterWater(body: DropPhysics): void {
  const { waterBody: mass } = getWorldDropBody(body.itemId, body.count ?? 1, body.boxed);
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

const MAX_DECK_SLIDE_SPEED = 1.8;

export interface DeckWaveSample {
  transform: RaftWaveTransform;
  chop: number;
  sampleSeaHeight: (x: number, z: number) => number;
  hullVx: number;
  hullVz: number;
}

export function sampleDropDeckWave(raft: ConstructData, seed: number, worldTimeMs: number,
  riders: number, hullVx: number, hullVz: number, reaction?: RaftMotion): DeckWaveSample {
  const time = getOceanTimeSec(worldTimeMs);
  const waveTime = time % WAVE_PERIOD_SEC;
  const sea = getOceanEnvironment(time, seed).sea;
  const grid = getConstructGridSize(raft);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const key of Object.keys(raft.blocks)) {
    const [gx, , gz] = key.split(',').map(Number);
    if (!Number.isFinite(gx) || !Number.isFinite(gz)) continue;
    minX = Math.min(minX, gx!); maxX = Math.max(maxX, gx!);
    minZ = Math.min(minZ, gz!); maxZ = Math.max(maxZ, gz!);
  }
  const diameter = Number.isFinite(minX) ? Math.hypot(maxX - minX + 1, maxZ - minZ + 1) * grid : grid * 2;
  const span = Math.max(1.25, Math.min(6, diameter * .29));
  const wave = getRaftWaveTransform(raft.origin.x, raft.origin.z, waveTime, span, sea, raft.yaw);
  wave.y += getConstructBuoyancy(raft, riders).visualY + (reaction?.heave ?? 0);
  wave.pitch += reaction?.pitch ?? 0;
  wave.roll += reaction?.roll ?? 0;
  return { transform: wave, chop: sea.chop, hullVx, hullVz,
    sampleSeaHeight: (x, z) => getWaveHeight(x, z, waveTime, sea.waveScale) };
}

function deckSupported(raft: ConstructData | undefined, foot: Vec3, radius: number, height: number): boolean {
  const probe = { ...foot, y: foot.y - .025 };
  return resolveRaftMovement(raft, foot, probe, radius, height).y > probe.y + 1e-6;
}

function limitSlide(body: DropPhysics, limit: number): void {
  const speed = Math.hypot(body.vx, body.vz);
  if (speed > limit) {
    body.vx *= limit / speed;
    body.vz *= limit / speed;
  }
}

/** Velocities of raft-phase items are relative to the hull, not the surrounding water. */
function slideOnDeck(body: DropPhysics, raft: ConstructData, sample: DeckWaveSample, dt: number,
  radius: number, halfHeight: number, material: WaterImpactMaterial): void {
  limitSlide(body, MAX_DECK_SLIDE_SPEED);
  const foot = { x: body.x, y: body.y - halfHeight, z: body.z };
  const { transform, sampleSeaHeight, chop } = sample;
  const { x: ox, y: oy, z: oz } = raft.origin;
  const y = foot.y - oy;
  const elevation = foot.y + getRaftDeckOffset(foot.x, foot.z, ox, oz, raft.yaw, y, transform);
  const wet = smoothStep(.015, .13, sampleSeaHeight(foot.x, foot.z) - elevation);
  const rough = smoothStep(.53, .91, chop);
  const sy = Math.sin(raft.yaw), cy = Math.cos(raft.yaw);
  const normalX = -Math.sin(transform.roll);
  const normalY = Math.cos(transform.pitch) * Math.cos(transform.roll);
  const normalZ = Math.sin(transform.pitch) * Math.cos(transform.roll);
  // Downhill gravity plus local run-up. No global prevailing-wind acceleration.
  const slopeX = (normalX * cy + normalZ * sy) * normalY * WORLD_GRAVITY_MPS2;
  const slopeZ = (-normalX * sy + normalZ * cy) * normalY * WORLD_GRAVITY_MPS2;
  const span = .42;
  const waterX = wet ? (sampleSeaHeight(foot.x - span, foot.z) - sampleSeaHeight(foot.x + span, foot.z)) * 2.9 : 0;
  const waterZ = wet ? (sampleSeaHeight(foot.x, foot.z - span) - sampleSeaHeight(foot.x, foot.z + span)) * 2.9 : 0;
  const ax = rough * (slopeX + waterX * wet);
  const az = rough * (slopeZ + waterZ * wet);
  const friction = (material === 'metal' ? .15 : material === 'stone' ? .23 : .18) * WORLD_GRAVITY_MPS2 * (1 - wet * rough * .54);
  const force = Math.hypot(ax, az);
  const speed = Math.hypot(body.vx, body.vz);
  if (speed < .018 && force <= friction) {
    body.vx = body.vz = 0;
    return;
  }
  const projectedVx = body.vx + ax * dt;
  const projectedVz = body.vz + az * dt;
  const projectedSpeed = Math.hypot(projectedVx, projectedVz);
  const motion = projectedSpeed > 0
    ? Math.max(0, 1 - friction * (speed >= .018 ? .74 : 1) * dt / projectedSpeed) * Math.exp(-.95 * dt) : 0;
  body.vx = projectedVx * motion;
  body.vz = projectedVz * motion;
  limitSlide(body, MAX_DECK_SLIDE_SPEED);
  if (Math.hypot(body.vx, body.vz) < .018) {
    body.vx = body.vz = 0;
    return;
  }

  const target = { x: foot.x + body.vx * dt, y: foot.y, z: foot.z + body.vz * dt };
  const end = resolveRaftMovement(raft, foot, target, radius, halfHeight * 2);
  body.x = end.x;
  body.z = end.z;
  if (Math.abs(end.x - target.x) > 1e-6) body.vx = (end.x - foot.x) / dt;
  if (Math.abs(end.z - target.z) > 1e-6) body.vz = (end.z - foot.z) / dt;
  if (deckSupported(raft, end, Math.min(.035, radius), halfHeight * 2)) return;

  // Once the center passes an open edge, leave from the rendered deck height.
  body.y += getRaftDeckOffset(end.x, end.z, ox, oz, raft.yaw, y, transform);
  body.vx += sample.hullVx;
  body.vz += sample.hullVz;
  limitSlide(body, 2.5);
  body.phase = 'air';
  body.onRaft = false;
}

/** The room drives this only while its clock is running. No renderer or wall time enters motion. */
export function stepWorldDrop(
  body: DropPhysics, construct: ConstructData | undefined, seed: number, dt: number, worldTimeMs: number,
  deckWave?: DeckWaveSample,
): void {
  const { radius, halfHeight, waterBody: mass } = getWorldDropBody(body.itemId, body.count ?? 1, body.boxed);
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
    if (deckSupported(construct, foot, radius, halfHeight * 2)) {
      if (construct?.kind === 'ship' && deckWave && dt > 0) {
        slideOnDeck(body, construct, deckWave, dt, radius, halfHeight, mass.material);
      }
      return;
    }
    body.phase = 'air';
    body.onRaft = false;
  }
  if (body.phase !== 'air') return;

  // Reuse the same sweep in smaller increments for a charged throw near a solid deck.
  // A fast diagonal trajectory can otherwise cross a crate's roof and side in one tick.
  const travel = (Math.hypot(body.vx, body.vy, body.vz) + WORLD_GRAVITY_MPS2 * dt) * dt;
  const parts = construct ? Math.max(1, Math.min(8, Math.ceil(travel / .16))) : 1;
  const slice = dt / parts;
  for (let i = 0; i < parts && body.phase === 'air'; i++) {
    stepAirDrop(body, construct, seed, slice, worldTimeMs - (parts - i - 1) * slice * 1000, radius, halfHeight);
  }
}

function stepAirDrop(body: DropPhysics, construct: ConstructData | undefined, seed: number, dt: number,
  worldTimeMs: number, radius: number, halfHeight: number): void {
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

export function saveWorldDrop(body: DropPhysics & Pick<WorldDropSaveData, 'id' | 'count' | 'createdAt' | 'durability'>): WorldDropSaveData {
  const { id, itemId, count, x, y, z, vx, vy, vz, phase, createdAt, waterImpactAt, waterImpactSpeed, durability, boxed } = body;
  return { id, itemId, count, x, y, z, vx, vy, vz, phase, createdAt, waterImpactAt, waterImpactSpeed, ...(boxed === undefined ? {} : { boxed }), ...(Number.isFinite(durability) ? { durability } : {}) };
}

type ParcelDrop = DropPhysics & { id: string; count: number; createdAt: number };

export function setWorldDropCount(body: ParcelDrop, count: number): void {
  if (body.phase === 'raft' || body.phase === 'settled') {
    body.y += getWorldDropBody(body.itemId, count, body.boxed).halfHeight - getWorldDropBody(body.itemId, body.count, body.boxed).halfHeight;
  }
  body.count = count;
}

export function mergeTouchingParcels(bodies: Iterable<ParcelDrop>, remove: (id: string) => void, worldTimeMs: number): void {
  const candidates = [...bodies].filter(body => body.boxed === undefined && isResourceParcel(body.itemId, body.count)
    && worldTimeMs - body.createdAt >= DROP_INTERACTION_GRACE_MS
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
