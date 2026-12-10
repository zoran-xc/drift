import { isCrouching, GAME_CONFIG, getConstructBuoyancy, getTerrainHeight, sampleOceanCurrent, isPositionOverRaft, isRaftFoundation, RAFT_DECK_TOP_Y, RAFT_WEIGHT,
  resolveRaftMovement, type ConstructData, type PlayerMovePayload, type PlayerPosture, type RaftMotion, type Vec3 } from '@drift/shared';

import { followCurrent, hullResponse } from './surface-drift-system.js';

type Pose = Vec3 & { posture: PlayerPosture };
type Kick = { x: number; y: number; z: number; speed: number; kind: 'jump' | 'head' | 'side' };
const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x));

function onDeck(raft: ConstructData, p: Pose): boolean {
  return (p.posture === 'stand' || isCrouching(p.posture)) &&
    Math.abs(p.y - raft.origin.y - RAFT_DECK_TOP_Y) <= .12 && isPositionOverRaft(raft, p.x, p.z, .06);
}

export function detectRaftImpact(raft: ConstructData, before: Pose, after: Pose, requested: PlayerMovePayload, dt: number): Kick | null {
  if (dt <= 0 || raft.kind !== 'ship') return null;
  if (after.posture === 'jump' && onDeck(raft, before) && after.y - before.y > .025) {
    return { x: 0, y: -1, z: 0, speed: Math.min(GAME_CONFIG.JUMP_VELOCITY, (after.y - before.y) / dt), kind: 'jump' };
  }
  if (before.posture !== 'swim' || (after.posture !== 'swim' && after.posture !== 'jump')) return null;
  const rise = Math.max(requested.y - before.y, (requested.raftContact?.y ?? 0) * dt);
  const blockedHead = resolveRaftMovement(raft, before, { x: before.x, y: before.y + .18, z: before.z });
  if (rise > .014 && blockedHead.y < before.y + .16) {
    return { x: 0, y: 1, z: 0, speed: Math.min(3.8, rise / dt), kind: 'head' };
  }
  const dx = requested.raftContact ? requested.raftContact.x * dt : requested.x - before.x;
  const dz = requested.raftContact ? requested.raftContact.z * dt : requested.z - before.z;
  const dist = Math.hypot(dx, dz);
  if (dist < .012) return null;
  const nx = dx / dist, nz = dz / dist;
  const probe = resolveRaftMovement(raft, before, { x: before.x + nx * .16, y: before.y, z: before.z + nz * .16 });
  const bx = nx * .16 - (probe.x - before.x), bz = nz * .16 - (probe.z - before.z);
  const blocked = Math.hypot(bx, bz);
  if (blocked < .025) return null;
  return { x: bx / blocked, y: 0, z: bz / blocked, speed: Math.min(GAME_CONFIG.SWIM_SPEED, dist / dt), kind: 'side' };
}

export class RaftReaction {
  private vx = 0;
  private vz = 0;
  private heave = 0;
  private heaveV = 0;
  private pitch = 0;
  private pitchV = 0;
  private roll = 0;
  private rollV = 0;
  private previous: RaftMotion | null = null;
  private hull: { raft: ConstructData; massKg: number; supportKg: number } | null = null;

  public invalidateHull(): void { this.hull = null; }

  public hit(raft: ConstructData, point: Vec3, force: Kick, riders: number): void {
    const tiles = Object.keys(raft.blocks).filter(key => key.split(',')[1] === '0' &&
      isRaftFoundation(raft.blocks[key]?.typeId ?? '')).length;
    const rigidity = Math.max(0, (14 - tiles) / 13);
    if (!rigidity) return;
    const mass = getConstructBuoyancy(raft, riders).massKg;
    const ratio = RAFT_WEIGHT.riderKg / (mass + RAFT_WEIGHT.riderKg);
    const power = Math.min(force.speed * ratio * rigidity, 2);
    this.vx = clamp(this.vx + force.x * power * .34, .38);
    this.vz = clamp(this.vz + force.z * power * .34, .38);
    const rollArm = -clamp(point.x - raft.origin.x, 1) * .12;
    const pitchArm = clamp(point.z - raft.origin.z, 1) * .12;
    this.heaveV = clamp(this.heaveV + force.y * power * .24, .50);
    this.rollV = clamp(this.rollV + force.y * power * rollArm + force.x * power * .11, .32);
    this.pitchV = clamp(this.pitchV + force.y * power * pitchArm - force.z * power * .11, .32);
  }

  public step<T extends Pose>(raft: ConstructData, players: T[], dt: number, worldSeed?: number, seasonSec = 0): { motion: RaftMotion | null; dx: number; dz: number; riders: T[] } {
    const riders = players.filter(p => onDeck(raft, p));
    let currentX = 0, currentZ = 0;
    if (worldSeed !== undefined && raft.kind === 'ship') {
      if (this.hull?.raft !== raft) {
        const { massKg, supportKg } = getConstructBuoyancy(raft);
        this.hull = { raft, massKg, supportKg };
      }
      const { massKg, supportKg } = this.hull;
      if (supportKg > 0) {
        const v = raft.driftVelocity && typeof raft.driftVelocity === 'object'
          ? raft.driftVelocity : (raft.driftVelocity = { vx: 0, vz: 0 });
        if (!Number.isFinite(v.vx) || Math.abs(v.vx) > 1) v.vx = 0;
        if (!Number.isFinite(v.vz) || Math.abs(v.vz) > 1) v.vz = 0;
        followCurrent(v, sampleOceanCurrent(worldSeed, raft.origin.x, raft.origin.z, seasonSec),
          hullResponse(massKg + riders.length * RAFT_WEIGHT.riderKg, supportKg), dt);
        currentX = v.vx;
        currentZ = v.vz;
      }
    }
    let dx = (this.vx + currentX) * dt, dz = (this.vz + currentZ) * dt;
    if (worldSeed !== undefined && (dx || dz)) {
      const { x, z } = raft.origin;
      const height = (px: number, pz: number) => getTerrainHeight(worldSeed, px, pz);
      if (height(x + dx, z + dz) >= GAME_CONFIG.SEA_LEVEL) {
        // Deflect the current along a shallow bank rather than pinning against both world axes.
        const nx = height(x + .5, z) - height(x - .5, z);
        const nz = height(x, z + .5) - height(x, z - .5);
        const grade = Math.hypot(nx, nz);
        const tx = grade > 1e-6 ? -nz / grade : 0;
        const tz = grade > 1e-6 ? nx / grade : 0;
        const along = tx * dx + tz * dz;
        const speed = Math.max(Math.abs(along), Math.hypot(dx, dz) * .45);
        const side = Math.sign(along) || 1;
        const offshore = grade > 1e-6 ? Math.hypot(dx, dz) * .08 / grade : 0;
        const options = [
          [tx * speed * side - nx * offshore, tz * speed * side - nz * offshore],
          [-tx * speed * side - nx * offshore, -tz * speed * side - nz * offshore],
          [dx, 0], [0, dz],
        ];
        const wet = options.find(([xStep = 0, zStep = 0]) =>
          (xStep || zStep) && height(x + xStep, z + zStep) < GAME_CONFIG.SEA_LEVEL);
        [dx = 0, dz = 0] = wet ?? [];
      }
    }
    const candidate = (dx || dz) ? { ...raft, origin: { ...raft.origin, x: raft.origin.x + dx, z: raft.origin.z + dz } } : raft;
    if ((dx || dz) && players.some(p => !riders.includes(p) &&
      p.y < raft.origin.y + RAFT_DECK_TOP_Y && p.y + GAME_CONFIG.PLAYER_HEIGHT > raft.origin.y - .09 &&
      !isPositionOverRaft(raft, p.x, p.z, GAME_CONFIG.PLAYER_RADIUS) &&
      isPositionOverRaft(candidate, p.x, p.z, GAME_CONFIG.PLAYER_RADIUS))) {
      dx = 0; dz = 0; this.vx = 0; this.vz = 0;
      if (raft.driftVelocity) { raft.driftVelocity.vx = 0; raft.driftVelocity.vz = 0; }
    }
    if (dx || dz) { raft.origin.x += dx; raft.origin.z += dz; }
    const damping = Math.exp(-4.8 * dt);
    this.vx = Math.abs(this.vx) < .005 ? 0 : this.vx * damping;
    this.vz = Math.abs(this.vz) < .005 ? 0 : this.vz * damping;
    this.heaveV = (this.heaveV - this.heave * 31 * dt) * damping;
    this.rollV = (this.rollV - this.roll * 29 * dt) * damping;
    this.pitchV = (this.pitchV - this.pitch * 29 * dt) * damping;
    this.heave = clamp(this.heave + this.heaveV * dt, .07);
    this.roll = clamp(this.roll + this.rollV * dt, .055);
    this.pitch = clamp(this.pitch + this.pitchV * dt, .055);
    const rounded = (n: number) => Math.round(n * 1000) / 1000;
    const motion = { x: rounded(raft.origin.x), z: rounded(raft.origin.z), heave: rounded(this.heave),
      pitch: rounded(this.pitch), roll: rounded(this.roll) };
    const old = this.previous;
    if (old && motion.x === old.x && motion.z === old.z && motion.heave === old.heave &&
        motion.roll === old.roll && motion.pitch === old.pitch) return { motion: null, dx, dz, riders: dx || dz ? riders : [] };
    this.previous = motion;
    return { motion, dx, dz, riders: dx || dz ? riders : [] };
  }

  public sample(raft: ConstructData): RaftMotion {
    return { x: raft.origin.x, z: raft.origin.z, heave: this.heave, pitch: this.pitch, roll: this.roll };
  }
}
