import { GAME_CONFIG } from '../config/game-config.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { ConstructData } from '../types/world.js';
import { getBuoyancyRatio } from './buoyancy.js';
import { isPositionOverRaft, resolveRaftMovement } from './raft-collision.js';

export const WATER_SURFACE_Y = GAME_CONFIG.SEA_LEVEL - 0.65;
const CLIMB_DEPTH = 0.7;
const WATER_MIN_Y = -24;
// Effective body density including normally inflated lungs; the upright collision body
// approximates the immersed volume as a fraction of its height below mean sea level.
const PLAYER_DENSITY_KG_M3 = 1000;
const MAX_PASSIVE_SWIM_SPEED = 0.68;
const GROUND_ACCELERATION = 13;
const GROUND_BRAKING = 17;
const AIR_STEERING = 3.5;
const SWIM_ACCELERATION = 4.8;
const SWIM_VERTICAL_DRAG = 5;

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
  posture: PlayerPosture;
  moving: boolean;
  sprinting: boolean;
}

export interface PlayerMoveInput {
  forward: number;
  strafe: number;
  jumpHeld: boolean;
  crouchActive: boolean;
  sprintRequested: boolean;
}

export function stepPlayerPhysics(
  state: PlayerPhysicsState,
  input: PlayerMoveInput,
  dt: number,
  construct: ConstructData | null,
): void {
  const inputLength = Math.hypot(input.forward, input.strafe);
  const hasInput = inputLength > 0.01;
  const sprinting = input.sprintRequested && hasInput && !input.crouchActive;
  const grounded = state.onRaft;
  const speed = state.swimming
    ? GAME_CONFIG.SWIM_SPEED * (sprinting ? 1.25 : 1)
    : grounded && input.crouchActive
      ? GAME_CONFIG.WALK_SPEED * 0.55
      : grounded && sprinting ? GAME_CONFIG.SPRINT_SPEED : GAME_CONFIG.WALK_SPEED;
  const forward = input.forward / Math.max(1, inputLength);
  const strafe = input.strafe / Math.max(1, inputLength);
  const sin = Math.sin(state.yaw);
  const cos = Math.cos(state.yaw);
  const rate = state.swimming ? SWIM_ACCELERATION
    : grounded ? (hasInput ? GROUND_ACCELERATION : GROUND_BRAKING)
      : hasInput ? AIR_STEERING : 0;
  const steer = 1 - Math.exp(-rate * dt);
  state.vx += ((-sin * forward + cos * strafe) * speed - state.vx) * steer;
  state.vz += ((-cos * forward - sin * strafe) * speed - state.vz) * steer;

  if (state.swimming) {
    const canClimb = state.y > WATER_SURFACE_Y - CLIMB_DEPTH
      && input.jumpHeld && !input.crouchActive
      && isPositionOverRaft(construct, state.x, state.z, GAME_CONFIG.PLAYER_RADIUS + 0.65);
    if (canClimb) {
      state.swimming = false;
      state.leapingOutOfWater = true;
      state.vy = GAME_CONFIG.JUMP_VELOCITY * 0.92;
    } else {
      const verticalInput = Number(input.jumpHeld) - Number(input.crouchActive);
      const submergedFraction = (GAME_CONFIG.SEA_LEVEL - state.y) / GAME_CONFIG.PLAYER_HEIGHT;
      const buoyancy = getBuoyancyRatio(PLAYER_DENSITY_KG_M3, submergedFraction);
      const floatAcceleration = GAME_CONFIG.PLAYER_CONTROL_GRAVITY_MPS2 * (buoyancy - 1);
      // Bound the passive speed without losing changes in buoyancy between nearby depths.
      const passiveSpeed = MAX_PASSIVE_SWIM_SPEED
        * Math.tanh(floatAcceleration / (SWIM_VERTICAL_DRAG * MAX_PASSIVE_SWIM_SPEED));
      const activeSpeed = GAME_CONFIG.SWIM_SPEED * 0.95;
      const targetVy = Math.max(-activeSpeed, Math.min(activeSpeed, passiveSpeed + verticalInput * activeSpeed));
      state.vy += (targetVy - state.vy) * (1 - Math.exp(-SWIM_VERTICAL_DRAG * dt));
    }
  } else if (grounded && input.jumpHeld) {
    state.vy = GAME_CONFIG.JUMP_VELOCITY;
  } else if (!state.leapingOutOfWater || state.y >= WATER_SURFACE_Y) {
    state.vy -= GAME_CONFIG.PLAYER_CONTROL_GRAVITY_MPS2 * dt;
  }

  let targetY = state.y + state.vy * dt;
  if (state.swimming) targetY = Math.max(WATER_MIN_Y, Math.min(targetY, WATER_SURFACE_Y));
  const target = { x: state.x + state.vx * dt, y: targetY, z: state.z + state.vz * dt };
  const next = resolveRaftMovement(construct, state, target);
  state.onRaft = next.y > targetY && !state.swimming;
  state.vx = (next.x - state.x) / dt;
  state.vz = (next.z - state.z) / dt;
  state.x = next.x;
  state.y = next.y;
  state.z = next.z;

  if (next.y !== targetY || (state.swimming && (next.y === WATER_MIN_Y || next.y === WATER_SURFACE_Y))) {
    state.vy = 0;
  }
  if (!state.swimming && !state.onRaft && state.y <= WATER_SURFACE_Y &&
      (!state.leapingOutOfWater || state.vy <= 0)) {
    state.swimming = true;
    state.vy *= 0.35;
    state.y = Math.max(WATER_MIN_Y, state.y);
  }
  if (state.swimming || state.onRaft) state.leapingOutOfWater = false;

  state.moving = Math.hypot(state.vx, state.vz) > 0.08;
  state.sprinting = sprinting && state.moving;
  state.posture = state.swimming ? 'swim' : !state.onRaft ? 'jump' : input.crouchActive ? 'crouch' : 'stand';
}
