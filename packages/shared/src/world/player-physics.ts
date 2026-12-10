import { GAME_CONFIG, WORLD_GRAVITY_MPS2 } from '../config/game-config.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { ConstructData, Vec3 } from '../types/world.js';
import { getBuoyancyRatio } from './buoyancy.js';
import { WEAK_MOVEMENT_FACTOR } from './survival.js';
import { getPlayerCollisionHeight, getRaftGroundPosture, isCrouching, RAFT_DECK_TOP_Y, resolveRaftMovement } from './raft-collision.js';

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
  swimming: boolean;
  leapingOutOfWater: boolean;
  surfaceTreading?: boolean;
  climbNeedsRelease?: boolean;
  returnToCrouch?: boolean;
  swimSpaceHeld?: boolean;
  swimKickCooldownS?: number;
  raftContact?: Vec3;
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

export function stepPlayerPhysics(
  state: PlayerPhysicsState,
  input: PlayerMoveInput,
  dt: number,
  construct: ConstructData | null,
): void {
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
  const target = { x: state.x + state.vx * dt, y: targetY, z: state.z + state.vz * dt };
  const stance = grounded ? getRaftGroundPosture(construct, state, { ...target, y: state.y }, wantsCrouch, wasLow) : 'stand';
  const next = resolveRaftMovement(construct, state, target, GAME_CONFIG.PLAYER_RADIUS, getPlayerCollisionHeight(stance));
  const cx = (target.x - next.x) / dt, cy = Math.max(0, (target.y - next.y) / dt), cz = (target.z - next.z) / dt;
  state.raftContact = state.swimming && Math.hypot(cx, cy, cz) > .20 ? { x: cx, y: cy, z: cz } : undefined;
  state.onRaft = next.y > targetY && !state.swimming;
  state.vx = (next.x - state.x) / dt;
  state.vz = (next.z - state.z) / dt;
  state.x = next.x;
  state.y = next.y;
  state.z = next.z;

  if (next.y !== targetY) {
    state.vy = 0;
  }
  if (!state.swimming && !state.onRaft && state.y <= WATER_SURFACE_Y &&
      (!state.leapingOutOfWater || state.vy <= 0)) {
    state.swimming = true;
    state.surfaceTreading = false;
    state.y = Math.max(WATER_MIN_Y, state.y);
  }
  if (state.swimming || state.onRaft) state.leapingOutOfWater = false;
  if (!state.swimming) {
    state.surfaceTreading = false;
    state.swimSpaceHeld = false;
    state.swimKickCooldownS = 0;
  }

  state.moving = Math.hypot(state.vx, state.vz) > 0.08 || (aim && Math.abs(state.vy) > 0.08);
  state.sprinting = sprinting && state.moving;
  state.posture = state.swimming ? 'swim' : !state.onRaft ? 'jump' : stance;
}
