import { GAME_CONFIG, getPlayerCollisionHeight, getRaftGroundPosture, isCrouching, isSurvivalWeakened, WEAK_MOVEMENT_FACTOR, isSupportedByRaft, resolveRaftMovement, type ConstructData, type PlayerMovePayload, type PlayerPosture, type Vec3 } from '@drift/shared';
import type { PlayerRoomState } from '../rooms/world-state.js';

const MIN_PITCH = -1.52;
const MAX_PITCH = 1.52;
const MIN_HORIZ_COORD = -1_000_000;
const MAX_HORIZ_COORD = 1_000_000;
const MIN_Y_COORD = -30;
const MAX_Y_COORD = 80;
const STEP_GRACE_METERS = 2.5;

const VALID_POSTURES: ReadonlySet<string> = new Set<PlayerPosture>([
  'stand',
  'crouch',
  'crouch-low',
  'jump',
  'swim',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidPosture(value: unknown): value is PlayerPosture {
  return typeof value === 'string' && VALID_POSTURES.has(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * 严格解析并校验客户端上行的玩家位姿同步消息。
 */
export function parsePlayerMovePayload(raw: unknown): PlayerMovePayload | null {
  if (!isRecord(raw)) {
    return null;
  }

  const { x, y, z, yaw, pitch, posture, moving, sprinting, seq } = raw;

  if (
    !isFiniteNumber(x) ||
    !isFiniteNumber(y) ||
    !isFiniteNumber(z) ||
    !isFiniteNumber(yaw) ||
    !isFiniteNumber(pitch) ||
    !isFiniteNumber(seq) ||
    typeof moving !== 'boolean' ||
    typeof sprinting !== 'boolean' ||
    !isValidPosture(posture)
  ) {
    return null;
  }

  const hit = raw.raftContact;
  const raftContact = isRecord(hit) && isFiniteNumber(hit.x) && isFiniteNumber(hit.y) && isFiniteNumber(hit.z)
    ? { x: clamp(hit.x, -5, 5), y: clamp(hit.y, 0, 5), z: clamp(hit.z, -5, 5) } : undefined;
  const origin = raw.raftOrigin;
  const raftOrigin = isRecord(origin) && isFiniteNumber(origin.x) && isFiniteNumber(origin.z)
    ? { x: origin.x, z: origin.z } : undefined;
  return {
    ...(raftOrigin ? { raftOrigin } : {}),
    x,
    y,
    z,
    yaw,
    pitch,
    posture,
    moving,
    sprinting,
    seq,
    ...(isFiniteNumber(raw.lifeEpoch) && Number.isSafeInteger(raw.lifeEpoch) ? { lifeEpoch: raw.lifeEpoch } : {}),
    ...(raftContact ? { raftContact } : {}),
    ...(isFiniteNumber(raw.fov) ? { fov: clamp(raw.fov, 45, 110) } : {}),
    ...(isFiniteNumber(raw.aspect) ? { aspect: clamp(raw.aspect, .5, 3) } : {}),
    ...(isFiniteNumber(raw.eyeHeight) ? { eyeHeight: clamp(raw.eyeHeight, .35, 2.2) } : {}),
  };
}

/** Estimate launch momentum from accepted positions at the movement-report cadence. */
export function getValidatedMovementVelocity(before: Vec3, after: PlayerRoomState, dtSec: number): Vec3 {
  const dt = Math.max(.05, dtSec);
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  const horizontalScale = Math.min(1 / dt, GAME_CONFIG.SPRINT_SPEED / Math.hypot(dx, dz));
  return {
    x: dx * horizontalScale,
    y: after.posture === 'jump' ? clamp((after.y - before.y) / dt, -GAME_CONFIG.MAX_SPEED_TOLERANCE, GAME_CONFIG.JUMP_VELOCITY) : 0,
    z: dz * horizontalScale,
  };
}

/**
 * 在服务端校验玩家位移与视角，并写入同步状态。
 * 超过允许步长时按比例向目标方向步进，防瞬移同时不硬卡死。
 */
export function applyValidatedMovement(
  player: PlayerRoomState,
  payload: PlayerMovePayload,
  dtSec: number,
  construct: ConstructData | undefined,
): boolean {
  if (
    !isFiniteNumber(payload.x) ||
    !isFiniteNumber(payload.y) ||
    !isFiniteNumber(payload.z) ||
    !isFiniteNumber(payload.yaw) ||
    !isFiniteNumber(payload.pitch)
  ) {
    return false;
  }

  // Offset network lag on deck without changing world-space swim or jump poses.
  const raftOrigin = (payload.posture === 'stand' || isCrouching(payload.posture)) ? payload.raftOrigin : undefined;
  const lagX = construct && raftOrigin ? construct.origin.x - raftOrigin.x : 0;
  const lagZ = construct && raftOrigin ? construct.origin.z - raftOrigin.z : 0;
  const rebase = !!(construct && raftOrigin && Math.hypot(lagX, lagZ) <= 1 &&
    isSupportedByRaft(construct,{x:payload.x+lagX,y:payload.y,z:payload.z+lagZ}));
  const targetX = clamp(payload.x + (rebase ? lagX : 0), MIN_HORIZ_COORD, MAX_HORIZ_COORD);
  const targetY = clamp(payload.y, MIN_Y_COORD, MAX_Y_COORD);
  const targetZ = clamp(payload.z + (rebase ? lagZ : 0), MIN_HORIZ_COORD, MAX_HORIZ_COORD);
  const clampedPitch = clamp(payload.pitch, MIN_PITCH, MAX_PITCH);

  const safeDt = isFiniteNumber(dtSec) ? clamp(dtSec, 0.05, 0.5) : 0.05;
  const maxStep = GAME_CONFIG.MAX_SPEED_TOLERANCE * safeDt + STEP_GRACE_METERS;

  const dx = targetX - player.x;
  const dy = targetY - player.y;
  const dz = targetZ - player.z;
  const horizDist = Math.hypot(dx, dz);
  const dist3d = Math.hypot(dx, dy, dz);

  let nextX = targetX;
  let nextY = targetY;
  let nextZ = targetZ;

  if ((horizDist > maxStep || dist3d > maxStep) && dist3d > 0) {
    const scale = maxStep / dist3d;
    nextX = clamp(player.x + dx * scale, MIN_HORIZ_COORD, MAX_HORIZ_COORD);
    nextY = clamp(player.y + dy * scale, MIN_Y_COORD, MAX_Y_COORD);
    nextZ = clamp(player.z + dz * scale, MIN_HORIZ_COORD, MAX_HORIZ_COORD);
  }

  const onDeck = payload.posture === 'stand' || isCrouching(payload.posture);
  const weakened = isSurvivalWeakened(player.hunger, player.thirst);
  if (weakened) {
    const speed = (payload.posture === 'swim' ? GAME_CONFIG.SWIM_SPEED : GAME_CONFIG.WALK_SPEED) * WEAK_MOVEMENT_FACTOR;
    const distance = Math.hypot(nextX - player.x, nextZ - player.z);
    const allowed = (speed + .25) * clamp(dtSec, .001, .25);
    if (distance > allowed) {
      nextX = player.x + (nextX - player.x) * allowed / distance;
      nextZ = player.z + (nextZ - player.z) * allowed / distance;
    }
  }
  const target = { x: nextX, y: nextY, z: nextZ };
  const stance = onDeck ? getRaftGroundPosture(construct, player, { ...target, y: player.y }, isCrouching(payload.posture), player.posture === 'crouch-low') : payload.posture;
  const next = resolveRaftMovement(construct, player, target, GAME_CONFIG.PLAYER_RADIUS, getPlayerCollisionHeight(stance));
  player.x = next.x;
  player.y = next.y;
  player.z = next.z;
  player.yaw = payload.yaw;
  player.pitch = clampedPitch;
  player.posture = stance;
  player.moving = payload.moving;
  player.sprinting = payload.sprinting && !isCrouching(stance) && !weakened;

  return true;
}
