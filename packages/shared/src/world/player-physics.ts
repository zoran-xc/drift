import { GAME_CONFIG, WORLD_GRAVITY_MPS2 } from '../config/game-config.js';
import { getRaftBuildEntry } from '../registries/raft-build-catalog.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { ConstructData, Vec3 } from '../types/world.js';
import { getBuoyancyRatio } from './buoyancy.js';
import { getRaftConstructionPose } from './raft-construction-geometry.js';

import { WEAK_MOVEMENT_FACTOR } from './survival.js';
import { getConstructGridSize, getPlayerCollisionHeight, getRaftGroundPosture, isCrouching, RAFT_DECK_TOP_Y, resolveRaftMovement } from './raft-collision.js';

/** Player-foot thresholds, not the rendered ocean height. */
export const WATER_SURFACE_Y = GAME_CONFIG.SEA_LEVEL - 0.04;
export const PLAYER_SWIM_SURFACE_Y = GAME_CONFIG.SEA_LEVEL - GAME_CONFIG.PLAYER_HEIGHT * 0.54;
const MIN_SWIM_IMMERSION_Y = GAME_CONFIG.SEA_LEVEL - GAME_CONFIG.PLAYER_HEIGHT * 0.39;
const WATER_MIN_Y = -24;
const PLAYER_DENSITY_KG_M3 = 1000;
const GROUND_ACCELERATION = 13;
const GROUND_BRAKING = 17;
const AIR_STEERING = 3.5;
const SWIM_ACCELERATION = 4.8;
const SWIM_ASCENT_SPEED = 4.4;
const SWIM_KICK_VELOCITY = 2.25;
const SWIM_KICK_COOLDOWN_S = 0.32;
const CLIMB_REACH = 0.65;
const CLIMB_HEADROOM = 0.045;

export interface PlayerPhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  onRaft: boolean;
  airRaftVx?: number;
  airRaftVz?: number;
  swimming: boolean;
  leapingOutOfWater: boolean;
  surfaceTreading?: boolean;
  climbNeedsRelease?: boolean;
  returnToCrouch?: boolean;
  swimSpaceHeld?: boolean;
  swimKickCooldownS?: number;
  raftContact?: Vec3;
  ladderKey?: string;
  posture: PlayerPosture;
  moving: boolean;
  sprinting: boolean;
}

export interface PlayerMoveInput {
  forward: number;
  strafe: number;
  lookPitch?: number;
  jumpHeld: boolean;
  crouchActive: boolean;
  sprintRequested: boolean;
  survivalWeakened?: boolean;
}

function updateSwimVertical(
  state: PlayerPhysicsState, input: PlayerMoveInput, dt: number, aimedVelocityY: number | undefined,
): void {
  const gap = PLAYER_SWIM_SURFACE_Y - state.y;
  const ascend = input.jumpHeld && !input.crouchActive;
  const dive = input.crouchActive;
  state.swimKickCooldownS = Math.max(0, (state.swimKickCooldownS ?? 0) - dt);
  if (ascend && !state.swimSpaceHeld && state.swimKickCooldownS === 0 && gap > 0.15) {
    // A distinct leg stroke on the press; repeats must recover before adding momentum.
    const kickLimit = Math.min(SWIM_ASCENT_SPEED, gap * 4.8);
    if (state.vy < kickLimit) state.vy = Math.min(kickLimit, state.vy + SWIM_KICK_VELOCITY);
    state.swimKickCooldownS = SWIM_KICK_COOLDOWN_S;
  }
  state.swimSpaceHeld = input.jumpHeld;
  const aimingDown = !ascend && (aimedVelocityY ?? 0) < -0.02;
  if (dive || aimingDown || Math.abs(gap) > 0.30) state.surfaceTreading = false;
  else if (Math.abs(gap) < 0.13 && state.vy >= (ascend ? -0.6 : -0.12)) state.surfaceTreading = true;

  const immersion = Math.max(0, Math.min(1, (GAME_CONFIG.SEA_LEVEL - state.y) / GAME_CONFIG.PLAYER_HEIGHT));
  const wetness = Math.min(1, immersion * 3);
  const buoyancy = getBuoyancyRatio(PLAYER_DENSITY_KG_M3, immersion);
  const buoyancyForce = WORLD_GRAVITY_MPS2 * (buoyancy - wetness)
    - GAME_CONFIG.PLAYER_CONTROL_GRAVITY_MPS2 * (1 - wetness);
  const treading = ascend || state.surfaceTreading;
  const active = treading || dive || aimedVelocityY !== undefined;
  const linearDrag = (treading || dive ? 9 : aimedVelocityY !== undefined ? SWIM_ACCELERATION : 5) * wetness;
  const diveSpeed = GAME_CONFIG.SWIM_SPEED * 0.95;
  // Approach the waterline without overshoot; movement aimed down can leave the tread zone.
  const target = dive ? -diveSpeed : ascend
    ? Math.max(-0.85, Math.min(SWIM_ASCENT_SPEED, gap * 4.8))
    : state.surfaceTreading ? Math.max(-0.85, Math.min(diveSpeed, gap * 2))
      : Math.min(aimedVelocityY ?? 0, Math.max(0, gap * 4.8));
  const speedLimit = Math.max(diveSpeed, Math.abs(target));
  const opposingDrag = linearDrag + wetness * 2.2 * Math.max(0, Math.abs(state.vy) - speedLimit);
  // Stroke effort tracks the requested speed, compensating weight as the body becomes immersed.
  const thrust = active ? linearDrag * target - buoyancyForce * wetness : 0;
  const acceleration = buoyancyForce + thrust;
  const dragStep = -Math.expm1(-opposingDrag * dt);
  state.vy = opposingDrag > 0
    ? state.vy * (1 - dragStep) + acceleration * (dragStep / opposingDrag)
    : state.vy + acceleration * dt;
}

function getRaftClimbDeck(
  state: PlayerPhysicsState, construct: ConstructData | null, dx: number, dz: number,
): number | null {
  if (!construct || Math.abs(state.y - PLAYER_SWIM_SURFACE_Y) > 0.20 || state.vy < -0.8) return null;
  const deckY = construct.origin.y + RAFT_DECK_TOP_Y;
  const lift = deckY - state.y;
  if (lift < 0.15 || lift > 1.45) return null;

  const across = { x: state.x + dx * CLIMB_REACH, y: state.y, z: state.z + dz * CLIMB_REACH };
  const side = resolveRaftMovement(construct, state, across);
  if (Math.hypot(side.x - across.x, side.z - across.z) < 0.06) return null;

  const raised = { x: state.x, y: deckY + CLIMB_HEADROOM, z: state.z };
  if (resolveRaftMovement(construct, state, raised).y < raised.y - 0.001) return null;
  const stepOver = { ...across, y: raised.y };
  const clear = resolveRaftMovement(construct, raised, stepOver);
  if (Math.hypot(clear.x - stepOver.x, clear.z - stepOver.z) > 0.01) return null;
  const land = resolveRaftMovement(construct, stepOver, { ...stepOver, y: deckY - CLIMB_HEADROOM });
  return Math.abs(land.y - deckY) < 0.001 ? deckY : null;
}

function stepRaftLadder(
  state: PlayerPhysicsState, input: PlayerMoveInput, dt: number, construct: ConstructData,
): boolean {
  const size = getConstructGridSize(construct);
  const cos = Math.cos(construct.yaw), sin = Math.sin(construct.yaw);
  const dx = state.x - construct.origin.x, dz = state.z - construct.origin.z;
  const x = dx * cos - dz * sin, z = dx * sin + dz * cos;
  const bottomReach = .06;
  const radius = GAME_CONFIG.PLAYER_RADIUS;
  for (const [key, block] of Object.entries(construct.blocks)) {
    const shape = getRaftBuildEntry(block.typeId)?.shape;
    if (shape !== 'ladder' && shape !== 'half-ladder') continue;
    const pose = getRaftConstructionPose(key, block, size);
    if (!pose) continue;
    const rotation = pose.rotation * Math.PI / 2;
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const across = (x - pose.x) * c - (z - pose.z) * s;
    const gap = (x - pose.x) * s + (z - pose.z) * c + .36 * size;
    const bottom = construct.origin.y + pose.y;
    const top = bottom + size * (shape === 'ladder' ? 2 : 1);
    if (Math.abs(across) > .26 * size || state.y < bottom - bottomReach || state.y > top + .06) continue;
    const attached = state.ladderKey === key;
    const toward = Math.cos(state.yaw - construct.yaw - rotation) * input.forward;
    const slideAway = Math.abs(input.strafe) > .1 && Math.abs(input.forward) < .1;
    if (slideAway || (attached && (gap < -.03 || gap > radius + .18))) continue;
    const movingDown = input.crouchActive || toward < -.25;
    const movingUp = !movingDown && (toward > .25 || (attached && input.jumpHeld));
    const close = gap >= radius - .09 && gap <= radius + .11;
    if (!attached && (!close || (!movingUp && !(movingDown && state.y > bottom + .08)))) continue;
    if (movingDown && state.y <= bottom + .001) continue;

    const speed = (input.survivalWeakened ? WEAK_MOVEMENT_FACTOR : 1) * 1.75;
    const horizontalStep = { x: -Math.sin(construct.yaw + rotation), z: -Math.cos(construct.yaw + rotation) };
    const exit = (distance: number) => ({
      x: state.x + horizontalStep.x * distance, y: top + .001, z: state.z + horizontalStep.z * distance,
    });
    const land = (point: Vec3) => resolveRaftMovement(construct, point, { ...point, y: top - .02 }).y > top - .02;
    let target = {
      x: state.x, z: state.z,
      y: Math.max(bottom, Math.min(top, state.y + (movingUp ? speed : movingDown ? -speed : 0) * dt)),
    };
    // Only step off the top if there's a reachable landing behind the rail.
    if (movingUp && state.y >= top - .001 && land(exit(Math.max(.20, gap + .10 * size)))) target = exit(speed * dt);
    const next = resolveRaftMovement(construct, state, target);
    const reachedLanding = next.y >= top && land(next);
    const reachedBottom = movingDown && next.y <= bottom + .001;
    const bottomSupported = reachedBottom &&
      resolveRaftMovement(construct, next, { ...next, y: bottom - .02 }).y > bottom - .02;
    state.ladderKey = reachedLanding || reachedBottom ? undefined : key;
    state.vx = state.vz = state.vy = 0;
    state.moving = Math.hypot(next.x - state.x, next.y - state.y, next.z - state.z) > dt * .08;
    state.x = next.x;
    state.y = next.y;
    state.z = next.z;
    state.raftContact = undefined;
    state.onRaft = reachedLanding || bottomSupported;
    state.leapingOutOfWater = false;
    state.sprinting = false;
    state.posture = state.onRaft ? 'stand' : 'jump';
    return true;
  }
  return false;
}

function tryRaftStairStep(
  construct: ConstructData, state: PlayerPhysicsState, target: Vec3, ordinary: Vec3, height: number,
): Vec3 {
  const blocked = Math.hypot(target.x - ordinary.x, target.z - ordinary.z) >= .001;
  if (!blocked && ordinary.y > target.y) return ordinary;
  const size = getConstructGridSize(construct);
  const cos = Math.cos(construct.yaw), sin = Math.sin(construct.yaw);
  const dx = target.x - construct.origin.x, dz = target.z - construct.origin.z;
  const x = dx * cos - dz * sin, z = dx * sin + dz * cos;
  const radius = GAME_CONFIG.PLAYER_RADIUS;
  const rise = size * .26;
  const reach = radius + Math.hypot(target.x - state.x, target.z - state.z);
  const nearStair = Object.entries(construct.blocks).some(([key, block]) => {
    const shape = getRaftBuildEntry(block.typeId)?.shape;
    if (shape !== 'stairs' && shape !== 'half-stairs') return false;
    const pose = getRaftConstructionPose(key, block, size);
    if (!pose) return false;
    const rotation = pose.rotation * Math.PI / 2;
    const xLocal = (x - pose.x) * Math.cos(rotation) - (z - pose.z) * Math.sin(rotation);
    const zLocal = (x - pose.x) * Math.sin(rotation) + (z - pose.z) * Math.cos(rotation);
    const bottom = construct.origin.y + pose.y;
    const length = shape === 'stairs' ? 2 : 1;
    return Math.abs(xLocal) <= size / 2 + reach && zLocal <= size / 2 + reach
      && zLocal >= (.5 - length) * size - reach && state.y >= bottom - rise && state.y <= bottom + size * length + .002;
  });
  if (!nearStair) return ordinary;
  if (!blocked) {
    const below = { ...target, y: Math.min(target.y, state.y - rise) };
    const landing = resolveRaftMovement(construct, state, below, radius, height);
    return landing.y > below.y ? landing : ordinary;
  }
  // Lift at the current position, cross the riser, and settle onto a solid tread.
  const raised = { x: state.x, y: state.y + rise, z: state.z };
  const lift = resolveRaftMovement(construct, state, raised, radius, height);
  if (lift.y < raised.y - .001) return ordinary;
  const across = resolveRaftMovement(construct, lift, { ...target, y: lift.y }, radius, height);
  if (Math.hypot(across.x - target.x, across.z - target.z) > .001) return ordinary;
  const landing = resolveRaftMovement(construct, across, target, radius, height);
  return landing.y > state.y + .001 ? landing : ordinary;
}

export function stepPlayerPhysics(
  state: PlayerPhysicsState,
  input: PlayerMoveInput,
  dt: number,
  construct: ConstructData | null,
  raftVelocity?: { x: number; z: number },
): void {
  if (construct && !state.swimming && stepRaftLadder(state, input, dt, construct)) return;
  state.ladderKey = undefined;
  const inputLength = Math.hypot(input.forward, input.strafe);
  const hasInput = inputLength > 0.01;
  const grounded = state.onRaft;
  const wasLow = state.posture === 'crouch-low';
  if (!grounded || input.crouchActive) state.returnToCrouch = false;
  else if (wasLow) state.returnToCrouch = true;
  const wantsCrouch = input.crouchActive || state.returnToCrouch === true;
  const initialStance = grounded ? getRaftGroundPosture(construct, state, state, wantsCrouch, wasLow) : 'stand';
  const crouched = grounded && isCrouching(initialStance);
  const sprinting = input.sprintRequested && !input.survivalWeakened && hasInput && !input.crouchActive && !crouched;
  const speed = (state.swimming
    ? GAME_CONFIG.SWIM_SPEED * (sprinting ? 1.25 : 1)
    : crouched
      ? GAME_CONFIG.WALK_SPEED * (initialStance === 'crouch-low' ? .38 : .55)
      : grounded && sprinting ? GAME_CONFIG.SPRINT_SPEED : GAME_CONFIG.WALK_SPEED) *
    (input.survivalWeakened ? WEAK_MOVEMENT_FACTOR : 1);
  const forward = input.forward / Math.max(1, inputLength);
  const strafe = input.strafe / Math.max(1, inputLength);
  // The vertical keys override pitch, but let W/A/S/D continue to steer horizontally.
  const aim = state.swimming && !input.jumpHeld && !input.crouchActive && hasInput;
  const pitch = aim && input.lookPitch !== undefined && Number.isFinite(input.lookPitch) ? input.lookPitch : 0;
  const horizontalForward = forward * Math.cos(pitch);
  const aimedVelocityY = aim ? Math.sin(pitch) * forward * speed : undefined;
  const sin = Math.sin(state.yaw);
  const cos = Math.cos(state.yaw);
  const rate = state.swimming ? SWIM_ACCELERATION
    : grounded ? (hasInput ? GROUND_ACCELERATION : GROUND_BRAKING)
      : hasInput ? AIR_STEERING : 0;
  const steer = 1 - Math.exp(-rate * dt);
  state.vx += ((-sin * horizontalForward + cos * strafe) * speed - state.vx) * steer;
  state.vz += ((-cos * horizontalForward - sin * strafe) * speed - state.vz) * steer;

  if (!input.jumpHeld) state.climbNeedsRelease = false;
  if (state.swimming) {
    const dx = -sin * forward + cos * strafe;
    const dz = -cos * forward - sin * strafe;
    const directionLen = Math.hypot(dx, dz);
    const deckY = input.jumpHeld && !input.crouchActive && !state.climbNeedsRelease && hasInput
      ? getRaftClimbDeck(state, construct, dx / directionLen, dz / directionLen) : null;
    if (deckY !== null) {
      state.swimming = false;
      state.leapingOutOfWater = true;
      state.climbNeedsRelease = true;
      state.vy = Math.sqrt(2 * GAME_CONFIG.PLAYER_CONTROL_GRAVITY_MPS2 * (deckY - state.y + 0.15));
      const push = Math.max(1.4, state.vx * dx + state.vz * dz);
      state.vx = dx / directionLen * push;
      state.vz = dz / directionLen * push;
    } else {
      updateSwimVertical(state, input, dt, aimedVelocityY);
    }
  } else if (grounded && !crouched && input.jumpHeld && !state.climbNeedsRelease) {
    state.vy = GAME_CONFIG.JUMP_VELOCITY;
    if (construct?.kind === 'ship' && raftVelocity) {
      state.airRaftVx = raftVelocity.x;
      state.airRaftVz = raftVelocity.z;
    }
  } else {
    state.vy -= GAME_CONFIG.PLAYER_CONTROL_GRAVITY_MPS2 * dt;
  }

  let targetY = state.y + state.vy * dt;
  if (state.swimming) {
    // A high injected velocity may reach this minimum wet volume, but can never launch from it.
    const controlledAscent = (input.jumpHeld && !input.crouchActive) || (aimedVelocityY ?? 0) > 0 || state.surfaceTreading;
    const swimCeiling = Math.max(state.y, controlledAscent ? PLAYER_SWIM_SURFACE_Y : MIN_SWIM_IMMERSION_Y);
    const boundedY = Math.max(WATER_MIN_Y, Math.min(targetY, swimCeiling));
    if (boundedY !== targetY) state.vy = 0;
    targetY = boundedY;
  }
  // Steer relative to the inherited ship momentum so air input does not brake the ship's drift.
  const carryX = state.airRaftVx ?? 0, carryZ = state.airRaftVz ?? 0;
  const target = { x: state.x + (state.vx + carryX) * dt, y: targetY, z: state.z + (state.vz + carryZ) * dt };
  const stance = grounded ? getRaftGroundPosture(construct, state, { ...target, y: state.y }, wantsCrouch, wasLow) : 'stand';
  const height = getPlayerCollisionHeight(stance);
  const ordinary = resolveRaftMovement(construct, state, target, GAME_CONFIG.PLAYER_RADIUS, height);
  const stair = construct && grounded && hasInput && targetY < state.y
    ? tryRaftStairStep(construct, state, target, ordinary, height) : ordinary;
  const stepped = stair !== ordinary;
  const next = stair;
  const cx = (target.x - next.x) / dt, cy = Math.max(0, (target.y - next.y) / dt), cz = (target.z - next.z) / dt;
  state.raftContact = state.swimming && Math.hypot(cx, cy, cz) > .20 ? { x: cx, y: cy, z: cz } : undefined;
  state.onRaft = (stepped || next.y > targetY) && !state.swimming;
  const hitX = Math.abs(next.x - target.x) > 1e-7, hitZ = Math.abs(next.z - target.z) > 1e-7;
  state.vx = (next.x - state.x) / dt - (hitX ? 0 : carryX);
  state.vz = (next.z - state.z) / dt - (hitZ ? 0 : carryZ);
  if (carryX || carryZ) {
    const drag = Math.exp(-.08 * dt);
    state.airRaftVx = state.onRaft || hitX ? 0 : carryX * drag;
    state.airRaftVz = state.onRaft || hitZ ? 0 : carryZ * drag;
  }
  state.x = next.x;
  state.y = next.y;
  state.z = next.z;

  if (stepped || next.y !== targetY) {
    state.vy = 0;
  }
  if (!state.swimming && !state.onRaft && state.y <= WATER_SURFACE_Y &&
      (!state.leapingOutOfWater || state.vy <= 0)) {
    state.swimming = true;
    state.surfaceTreading = false;
    state.y = Math.max(WATER_MIN_Y, state.y);
  }
  if (state.swimming || state.onRaft) {
    state.leapingOutOfWater = false;
    state.airRaftVx = state.airRaftVz = undefined;
  }
  if (!state.swimming) {
    state.surfaceTreading = false;
    state.swimSpaceHeld = false;
    state.swimKickCooldownS = 0;
  }

  state.moving = Math.hypot(state.vx, state.vz) > 0.08 || (aim && Math.abs(state.vy) > 0.08);
  state.sprinting = sprinting && state.moving;
  state.posture = state.swimming ? 'swim' : !state.onRaft ? 'jump' : stance;
}
