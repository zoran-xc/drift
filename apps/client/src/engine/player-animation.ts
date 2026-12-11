import * as THREE from 'three';
import { isCrouching, PLASTIC_HOOK_ID, type AvatarGender, type PlayerPosture } from '@drift/shared';
import { applyGroundedFootPose } from './grounded-foot-pose.js';
import { solveTerrainFootIK, solveTwoBoneLegIK, type GroundFootSample } from './foot-ik.js';
import {
  CROUCH_WALK_GAIT,
  LOW_CROUCH_WALK_GAIT,
  getTerrainReferenceElevation,
  isStairTerrain,
  JOG_GAIT,
  RUN_GAIT,
  sampleContinuousTerrain,
  SLOPE_RADIANS,
  solveGroundedLocomotionIK,
  STAIR_STEP_DEPTH,
  STAIR_STEP_HEIGHT,
  WALK_GAIT,
  type TerrainTestMode,
  type GroundedLocomotionSolve,
} from './gait-kinematics.js';

export { SLOPE_RADIANS, STAIR_STEP_DEPTH, STAIR_STEP_HEIGHT, type TerrainTestMode };

export type AnimStateId =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'jump_rise'
  | 'jump_fall'
  | 'land'
  | 'crouch_idle'
  | 'crouch_walk'
  | 'swim_idle'
  | 'swim_move';

export type PreviewActionId =
  | 'auto'
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'jump_cycle'
  | 'airborne'
  | 'crouch_idle'
  | 'crouch_walk'
  | 'swim_idle'
  | 'swim_move';

export interface AnimDebugSnapshot {
  state: AnimStateId;
  phase: number;
  airHeight: number;
  landingWeight: number;
  leftFootHeight: number;
  rightFootHeight: number;
  leftPlanted: boolean;
  rightPlanted: boolean;
  travelZ: number;
  forwardLean?: number;
  pelvisTwist?: number;
  shoulderTwist?: number;
  lateralShift?: number;
  grade?: number;
  turnLean?: number;
}

export interface PlayerLocomotionParams {
  timeSec: number;
  phaseOffset: number;
  moving: boolean;
  sprinting: boolean;
  posture: PlayerPosture;
  dtSec?: number;
  /** 真实世界本帧水平位移（米）：传入后步态严格由真实位移驱动，彻底杜绝滑冰太空步 */
  stepDistance?: number;
  moveDeltaX?: number;
  moveDeltaZ?: number;
  /** World yaw of the visible rig; its forward axis is +Z. */
  facingYaw?: number;
  verticalVelocity?: number;
  onRaft?: boolean;
  raftRoll?: number;
  raftPitch?: number;
  previewAction?: PreviewActionId;
  terrainMode?: TerrainTestMode;
}

export interface PlayerAnimRig {
  posePivot: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftAnklePivot: THREE.Group;
  rightAnklePivot: THREE.Group;
  hatMount: THREE.Group;
  backpackMount: THREE.Group;
  handSocket: THREE.Group;
  syncVisualPose?(): void;
  basePoseY: number;
  upperLegLen: number;
  lowerLegLen: number;
  gender: AvatarGender;
}

interface PoseTarget {
  poseX: number;
  poseY: number;
  poseZ: number;
  poseRotX: number;
  poseRotY: number;
  poseRotZ: number;
  bodyY: number;
  bodyRotX: number;
  bodyRotY: number;
  bodyRotZ: number;
  headRotX: number;
  headRotY: number;
  headRotZ: number;
  leftArmRotX: number;
  leftArmRotY: number;
  leftArmRotZ: number;
  rightArmRotX: number;
  rightArmRotY: number;
  rightArmRotZ: number;
  leftForearmRotX: number;
  rightForearmRotX: number;
  leftLegRotX: number;
  leftLegRotZ: number;
  rightLegRotX: number;
  rightLegRotZ: number;
  leftKneeRotX: number;
  rightKneeRotX: number;
  leftAnkleRotX: number;
  rightAnkleRotX: number;
}

interface PlayerAnimState extends PoseTarget {
  initialized: boolean;
  lastTimeSec: number;
  activeState: AnimStateId;
  prevState: AnimStateId;
  stateTimeSec: number;
  wasAirborne: boolean;
  airTimeSec: number;
  landTimerSec: number;
  swimPhase: number;
  travelZ: number;
  groundHeading: number | null;
  groundGrade: number;
  turnLean: number;
  cyclePhase: number;
  previewAirHeight: number;
  leftFootHeight: number;
  rightFootHeight: number;
  leftPlanted: boolean;
  rightPlanted: boolean;
}

const LAND_DURATION_SEC = 0.24;

const SCRATCH_TARGET: PoseTarget = {
  poseX: 0,
  poseY: 0.86,
  poseZ: 0,
  poseRotX: 0,
  poseRotY: 0,
  poseRotZ: 0,
  bodyY: 0,
  bodyRotX: 0,
  bodyRotY: 0,
  bodyRotZ: 0,
  headRotX: 0,
  headRotY: 0,
  headRotZ: 0,
  leftArmRotX: 0,
  leftArmRotY: 0.06,
  leftArmRotZ: 0.1,
  rightArmRotX: 0,
  rightArmRotY: -0.06,
  rightArmRotZ: -0.1,
  leftForearmRotX: -0.14,
  rightForearmRotX: -0.14,
  leftLegRotX: 0,
  leftLegRotZ: 0.02,
  rightLegRotX: 0,
  rightLegRotZ: -0.02,
  leftKneeRotX: 0.04,
  rightKneeRotX: 0.04,
  leftAnkleRotX: -0.04,
  rightAnkleRotX: -0.04,
};

function getRig(mesh: THREE.Object3D): PlayerAnimRig | null {
  const rig: unknown = mesh.userData['playerRig'];
  if (!rig || typeof rig !== 'object') return null;
  if (!('posePivot' in rig) || !('leftAnklePivot' in rig)) return null;
  return rig as PlayerAnimRig;
}

function getAnimState(mesh: THREE.Object3D, basePoseY: number): PlayerAnimState {
  const existing: unknown = mesh.userData['playerAnimState'];
  if (existing && typeof existing === 'object' && 'travelZ' in existing) {
    return existing as PlayerAnimState;
  }
  const created: PlayerAnimState = {
    initialized: false,
    lastTimeSec: 0,
    activeState: 'idle',
    prevState: 'idle',
    stateTimeSec: 0,
    wasAirborne: false,
    airTimeSec: 0,
    landTimerSec: 0,
    swimPhase: 0,
    travelZ: 0,
    groundHeading: null,
    groundGrade: 0,
    turnLean: 0,
    cyclePhase: 0,
    previewAirHeight: 0,
    leftFootHeight: 0,
    rightFootHeight: 0,
    leftPlanted: true,
    rightPlanted: true,
    poseX: 0,
    poseY: basePoseY,
    poseZ: 0,
    poseRotX: 0,
    poseRotY: 0,
    poseRotZ: 0,
    bodyY: 0,
    bodyRotX: 0,
    bodyRotY: 0,
    bodyRotZ: 0,
    headRotX: 0,
    headRotY: 0,
    headRotZ: 0,
    leftArmRotX: 0,
    leftArmRotY: 0.06,
    leftArmRotZ: 0.1,
    rightArmRotX: 0,
    rightArmRotY: -0.06,
    rightArmRotZ: -0.1,
    leftForearmRotX: -0.14,
    rightForearmRotX: -0.14,
    leftLegRotX: 0,
    leftLegRotZ: 0.02,
    rightLegRotX: 0,
    rightLegRotZ: -0.02,
    leftKneeRotX: 0.04,
    rightKneeRotX: 0.04,
    leftAnkleRotX: -0.04,
    rightAnkleRotX: -0.04,
  };
  mesh.userData['playerAnimState'] = created;
  return created;
}

function damp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

function resetTarget(out: PoseTarget, basePoseY: number, hasHeldItem: boolean, isFemale: boolean): void {
  const armRestAbduct = isFemale ? 0.125 : 0.095;
  out.poseX = 0;
  out.poseY = basePoseY;
  out.poseZ = 0;
  out.poseRotX = 0;
  out.poseRotY = 0;
  out.poseRotZ = 0;
  out.bodyY = 0;
  out.bodyRotX = 0;
  out.bodyRotY = 0;
  out.bodyRotZ = 0;
  out.headRotX = 0;
  out.headRotY = 0;
  out.headRotZ = 0;
  out.leftArmRotX = 0;
  out.leftArmRotY = 0.06;
  out.leftArmRotZ = armRestAbduct;
  out.rightArmRotX = 0;
  out.rightArmRotY = -0.06;
  out.rightArmRotZ = -armRestAbduct;
  out.leftForearmRotX = -0.14;
  out.rightForearmRotX = hasHeldItem ? -0.44 : -0.14;
  out.leftLegRotX = 0;
  out.leftLegRotZ = 0.02;
  out.rightLegRotX = 0;
  out.rightLegRotZ = -0.02;
  out.leftKneeRotX = 0.03;
  out.rightKneeRotX = 0.03;
  out.leftAnkleRotX = -0.03;
  out.rightAnkleRotX = -0.03;
}

/** Ground gait advances by actual travel where available, and by the preview belt otherwise. */
export function updatePlayerLocomotionAnimation(
  mesh: THREE.Object3D,
  params: PlayerLocomotionParams,
): void {
  const rig = getRig(mesh);
  if (!rig) return;

  const state = getAnimState(mesh, rig.basePoseY);
  const { timeSec, phaseOffset, moving, sprinting, posture } = params;
  const rawDt =
    params.dtSec ?? (state.initialized ? Math.max(0, timeSec - state.lastTimeSec) : 0.016);
  const dt = Math.min(0.05, Math.max(0, rawDt));
  state.lastTimeSec = timeSec;

  const t = timeSec + phaseOffset;
  const hasHeldItem = rig.handSocket.children.length > 0;
  const isFemale = rig.gender === 'female';
  const preview = params.previewAction ?? 'auto';
  const terrainMode: TerrainTestMode = params.terrainMode ?? 'flat';

  let nextState: AnimStateId = 'idle';
  let previewAirHeight = 0;

  if (preview !== 'auto') {
    if (preview === 'jump_cycle') {
      const period = 1.9;
      const u = ((timeSec % period) + period) % period;
      state.cyclePhase = u / period;
      if (u < 0.34) {
        nextState = 'run';
        state.wasAirborne = false;
        state.airTimeSec = 0;
      } else if (u < 0.68) {
        nextState = 'jump_rise';
        const p = (u - 0.34) / 0.34;
        previewAirHeight = Math.sin(p * Math.PI * 0.5) * 0.88;
        state.wasAirborne = true;
        state.airTimeSec = u - 0.34;
      } else if (u < 1.12) {
        nextState = 'jump_fall';
        const p = (u - 0.68) / 0.44;
        previewAirHeight = Math.cos(p * Math.PI * 0.5) * 0.88;
        state.wasAirborne = true;
        state.airTimeSec = u - 0.34;
      } else if (u < 1.38) {
        nextState = 'land';
        state.landTimerSec = Math.max(0, LAND_DURATION_SEC * (1 - (u - 1.12) / 0.26));
        state.wasAirborne = false;
        state.airTimeSec = 0;
      } else {
        nextState = 'idle';
        state.landTimerSec = 0;
        state.wasAirborne = false;
        state.airTimeSec = 0;
      }
    } else if (preview === 'airborne') {
      nextState = 'jump_fall';
      previewAirHeight = 0.72 + Math.sin(timeSec * 2.2) * 0.08;
      state.airTimeSec += dt;
      state.cyclePhase = (timeSec * 0.5) % 1;
    } else {
      nextState = preview;
      state.wasAirborne = false;
      state.airTimeSec = 0;
      state.landTimerSec = 0;
    }
  } else {
    if (posture === 'swim') {
      nextState = moving ? 'swim_move' : 'swim_idle';
      state.wasAirborne = false;
      state.airTimeSec = 0;
      state.landTimerSec = 0;
    } else if (posture === 'jump') {
      state.airTimeSec += dt;
      state.wasAirborne = true;
      state.landTimerSec = 0;
      const vy = params.verticalVelocity;
      if (vy !== undefined) {
        nextState = vy > 0.35 ? 'jump_rise' : 'jump_fall';
      } else {
        nextState = state.airTimeSec < 0.22 ? 'jump_rise' : 'jump_fall';
      }
    } else {
      if (state.wasAirborne && state.airTimeSec > 0.06) {
        state.landTimerSec = LAND_DURATION_SEC;
      }
      state.wasAirborne = false;
      state.airTimeSec = 0;

      if (state.landTimerSec > 0) {
        state.landTimerSec = Math.max(0, state.landTimerSec - dt);
      }

      if (isCrouching(posture)) {
        nextState = moving ? 'crouch_walk' : 'crouch_idle';
      } else if (state.landTimerSec > LAND_DURATION_SEC * 0.35 && !moving) {
        nextState = 'land';
      } else if (moving) {
        nextState = sprinting ? 'run' : 'walk';
      } else {
        nextState = 'idle';
      }
    }
  }

  if (nextState !== state.activeState) {
    state.prevState = state.activeState;
    state.stateTimeSec = 0;
  } else {
    state.stateTimeSec += dt;
  }

  state.activeState = nextState;
  state.previewAirHeight = previewAirHeight;
  state.leftFootHeight = 0;
  state.rightFootHeight = 0;
  state.leftPlanted = false;
  state.rightPlanted = false;

  const out = SCRATCH_TARGET;
  resetTarget(out, rig.basePoseY, hasHeldItem, isFemale);
  const armBaseAbduct = isFemale ? 0.13 : 0.1;

  // 是否正处于需要零滑动精确锁定脚掌的地面移动态
  const isGroundedLocomotion =
    nextState === 'walk' || nextState === 'jog' || nextState === 'run' || nextState === 'crouch_walk';

  let grounded: GroundedLocomotionSolve | undefined;
  const motionX = params.moveDeltaX ?? 0;
  const motionZ = params.moveDeltaZ ?? 0;
  const motionSpeed = dt > 0 ? Math.hypot(motionX, motionZ) / dt : 0;
  const heading = isGroundedLocomotion && motionSpeed > 0.3 ? Math.atan2(motionX, motionZ) : null;
  let targetTurn = 0;
  if (heading !== null && state.groundHeading !== null && dt > 0) {
    const delta = heading - state.groundHeading;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(angle) < Math.PI / 2) {
      const localForward = Math.cos(heading - (params.facingYaw ?? heading));
      const sideAcceleration = angle / dt * motionSpeed * localForward;
      targetTurn = THREE.MathUtils.clamp(-Math.atan(sideAcceleration / 9.81) * 0.43, -0.25, 0.25);
    }
  }
  state.groundHeading = heading;
  state.turnLean = damp(state.turnLean, targetTurn, 1 - Math.exp(-10 * dt));

  const lowCrouch = posture === 'crouch-low';
  // Re-bend the legs on taller avatars instead of scaling the whole pose into a low ceiling.
  const crouchHeightAdjustment = Math.max(0, (lowCrouch ? .97 : 1.25) * (1 - 1 / mesh.scale.y))
    + Math.max(0, rig.headPivot.scale.y - 1) * .20;
  if (isGroundedLocomotion) {
    const isRun = nextState === 'run';
    const isJog = nextState === 'jog';
    const isCrouch = nextState === 'crouch_walk';
    const baseProfile = isCrouch ? (lowCrouch ? LOW_CROUCH_WALK_GAIT : CROUCH_WALK_GAIT) : isRun ? RUN_GAIT : isJog ? JOG_GAIT : WALK_GAIT;
    const profile = isCrouch && crouchHeightAdjustment > 0
      ? { ...baseProfile, pelvisBaseOffset: baseProfile.pelvisBaseOffset - crouchHeightAdjustment } : baseProfile;
    const activeTerrain: TerrainTestMode = preview === 'jump_cycle' ? 'flat' : terrainMode;

    // 真实世界位移优先驱动；预览室按该步态的自然线速度 1:1 推进 travelZ
    const deltaTravel =
      params.stepDistance !== undefined ? Math.max(0, params.stepDistance) : profile.previewSpeedMps * dt;
    state.travelZ += deltaTravel;

    const solved = grounded = solveGroundedLocomotionIK(
      state.travelZ,
      profile,
      activeTerrain,
      rig.upperLegLen,
      rig.lowerLegLen,
      rig.leftLegPivot.position.x,
      rig.rightLegPivot.position.x,
    );

    if (preview !== 'jump_cycle') {
      state.cyclePhase = solved.cyclePhase;
    }
    state.leftFootHeight = solved.leftFoot.localY;
    state.rightFootHeight = solved.rightFoot.localY;
    state.leftPlanted = solved.leftFoot.planted;
    state.rightPlanted = solved.rightFoot.planted;

    out.poseY = solved.pelvisY;
    out.poseRotZ = solved.pelvisRoll;
    out.leftLegRotX = solved.leftHipPitch;
    out.leftKneeRotX = solved.leftKneePitch;
    out.leftAnkleRotX = solved.leftAnklePitch;
    out.rightLegRotX = solved.rightHipPitch;
    out.rightKneeRotX = solved.rightKneePitch;
    out.rightAnkleRotX = solved.rightAnklePitch;

    const stride = solved.strideSignal; // >0 时左脚 (+X) 在前，右臂 (-X) 向前摆

    const terrainRise = getTerrainReferenceElevation(activeTerrain, state.travelZ + 0.4)
      - getTerrainReferenceElevation(activeTerrain, state.travelZ - 0.4);
    const grade = preview === 'auto' && activeTerrain === 'flat'
      ? (motionSpeed > 0.3 ? Math.atan2(params.verticalVelocity ?? 0, motionSpeed) : 0)
      : Math.atan2(terrainRise, 0.8);
    state.groundGrade = damp(state.groundGrade, THREE.MathUtils.clamp(grade, -0.55, 0.55), 1 - Math.exp(-7 * dt));

    const support = solved.supportSignal;
    out.poseX = support * (isRun ? 0.032 : isCrouch ? 0.024 : 0.029);
    out.poseZ = (isRun ? 0.035 : isJog ? 0.022 : isCrouch ? (lowCrouch ? -.13 : -.044) : 0.012) + state.groundGrade * 0.05;
    const hipTwist = isRun ? 0.15 : isCrouch ? 0.085 : isJog ? 0.125 : 0.105;
    const shoulderTwist = isRun ? 0.17 : isCrouch ? 0.075 : isJog ? 0.138 : 0.105;
    out.poseRotY = -stride * hipTwist;
    out.bodyRotY = stride * (hipTwist + shoulderTwist);
    // Rotation +X tips the upright torso toward the rig's forward axis +Z.
    out.bodyRotX = (isCrouch ? (lowCrouch ? 1.42 : .49) : isRun ? 0.24 : isJog ? 0.15 : 0.09) + state.groundGrade * (state.groundGrade < 0 ? 0.25 : 0.39);
    out.bodyRotZ = state.turnLean - solved.pelvisRoll * 0.65 - support * 0.017;

    // 严格右手系反向摆臂：左腿在前 (stride > 0) -> 左臂后摆 (+rotX)，右臂前摆 (-rotX)
    const armAmp = isRun ? 0.92 : isCrouch ? 0.44 : isJog ? 0.71 : 0.52;
    out.leftArmRotX = (isCrouch ? -0.24 : 0) + stride * armAmp;
    out.rightArmRotX = hasHeldItem
      ? -0.3 - stride * armAmp * 0.45
      : (isCrouch ? -0.24 : 0) - stride * armAmp;
    out.leftArmRotZ = armBaseAbduct + (isRun ? 0.06 : isCrouch ? 0.1 : 0.025);
    out.rightArmRotZ = -(armBaseAbduct + (isRun ? 0.06 : isCrouch ? 0.1 : 0.025));
    out.leftArmRotY = 0.1;
    out.rightArmRotY = -0.1;

    out.leftForearmRotX =
      (isCrouch ? -0.56 : isRun ? -0.88 : isJog ? -0.62 : -0.22) - Math.max(0, -out.leftArmRotX) * (isRun ? 0.44 : 0.34);
    out.rightForearmRotX =
      (hasHeldItem ? -0.58 : isCrouch ? -0.56 : isRun ? -0.88 : isJog ? -0.62 : -0.22) -
      Math.max(0, -out.rightArmRotX) * (isRun ? 0.38 : 0.3);

    out.headRotX = lowCrouch && isCrouch ? -1.00 : -(out.bodyRotX * 0.72);
    out.headRotY = -(out.poseRotY + out.bodyRotY) * 0.72;
    out.headRotZ = -state.turnLean * 0.28;
  } else if (nextState === 'jump_rise') {
    out.poseY = rig.basePoseY + previewAirHeight + 0.04;
    out.poseRotY = -0.1;
    out.bodyRotX = 0.1;
    out.bodyRotY = 0.12;

    out.leftLegRotX = -0.82;
    out.leftKneeRotX = 1.1;
    out.leftAnkleRotX = 0.24;

    out.rightLegRotX = 0.32;
    out.rightKneeRotX = 0.22;
    out.rightAnkleRotX = 0.44;

    out.rightArmRotX = hasHeldItem ? -0.68 : -0.92;
    out.rightArmRotZ = -0.24;
    out.rightForearmRotX = -0.78;

    out.leftArmRotX = 0.28;
    out.leftArmRotZ = 0.32;
    out.leftForearmRotX = -0.52;

    out.headRotX = -0.12;
  } else if (nextState === 'jump_fall') {
    const tread = Math.sin(t * 5.0);
    out.poseY = rig.basePoseY + previewAirHeight;
    out.poseRotX = 0.04;
    out.bodyRotX = 0.13;
    out.bodyRotZ = tread * 0.025;

    out.leftLegRotX = -0.44 + tread * 0.14;
    out.leftKneeRotX = 0.68 - tread * 0.12;
    out.leftAnkleRotX = 0.22;

    out.rightLegRotX = -0.12 - tread * 0.14;
    out.rightKneeRotX = 0.42 + tread * 0.12;
    out.rightAnkleRotX = 0.28;

    out.leftArmRotX = -0.38 - tread * 0.08;
    out.leftArmRotZ = 0.56 + Math.cos(t * 4.2) * 0.06;
    out.leftForearmRotX = -0.52;

    out.rightArmRotX = hasHeldItem ? -0.48 : -0.32 + tread * 0.08;
    out.rightArmRotZ = -0.56 - Math.cos(t * 4.2) * 0.06;
    out.rightForearmRotX = hasHeldItem ? -0.56 : -0.48;

    out.headRotX = 0.08;
  } else if (nextState === 'land') {
    state.leftPlanted = true;
    state.rightPlanted = true;
    const norm = state.landTimerSec / LAND_DURATION_SEC;
    const squash = Math.sin(norm * Math.PI);
    out.poseY = rig.basePoseY - 0.17 * squash;
    out.bodyRotX = 0.22 * squash;

    out.leftLegRotX = -0.52 * squash;
    out.rightLegRotX = -0.48 * squash;
    out.leftKneeRotX = 0.96 * squash;
    out.rightKneeRotX = 0.92 * squash;
    out.leftAnkleRotX = -0.44 * squash;
    out.rightAnkleRotX = -0.44 * squash;

    out.leftArmRotX = 0.16 * squash;
    out.rightArmRotX = hasHeldItem ? -0.38 : 0.16 * squash;
    out.leftArmRotZ = armBaseAbduct + 0.3 * squash;
    out.rightArmRotZ = -(armBaseAbduct + 0.3 * squash);
    out.leftForearmRotX = -0.42 * squash - 0.14;
    out.rightForearmRotX = hasHeldItem ? -0.52 : -0.42 * squash - 0.14;
    out.headRotX = -0.15 * squash;
  } else if (nextState === 'crouch_idle') {
    state.leftPlanted = true;
    state.rightPlanted = true;
    const refElev = getTerrainReferenceElevation(terrainMode, state.travelZ);
    const leftForward = terrainMode === 'flat' ? 0.04 : 0.16;
    const rightForward = terrainMode === 'flat' ? -0.04 : -0.14;
    const lg = sampleContinuousTerrain(terrainMode, state.travelZ + leftForward, rig.leftLegPivot.position.x);
    const rg = sampleContinuousTerrain(terrainMode, state.travelZ + rightForward, rig.rightLegPivot.position.x);

    state.leftFootHeight = lg.height - refElev;
    state.rightFootHeight = rg.height - refElev;
    const drop = lowCrouch ? LOW_CROUCH_WALK_GAIT.pelvisBaseOffset : CROUCH_WALK_GAIT.pelvisBaseOffset;
    const pelvisOffset = Math.min(state.leftFootHeight, state.rightFootHeight) + drop - crouchHeightAdjustment + Math.sin(t * 2) * .006;
    const legLength = rig.upperLegLen + rig.lowerLegLen;
    out.poseY = rig.basePoseY + pelvisOffset;
    out.poseZ = lowCrouch ? -.15 : -.048;
    out.poseRotY = -.025;
    out.bodyRotX = lowCrouch ? 1.42 : .49;
    out.bodyRotY = .05;
    const leg = (forward: number, foot: number) => solveTwoBoneLegIK({
      upperLen: rig.upperLegLen, lowerLen: rig.lowerLegLen,
      targetForward: forward - out.poseZ,
      targetUp: foot - (legLength + pelvisOffset),
    });
    const left = leg(leftForward, state.leftFootHeight);
    const right = leg(rightForward, state.rightFootHeight);
    out.leftLegRotX = left.hipPitch;
    out.rightLegRotX = right.hipPitch;
    out.leftKneeRotX = left.kneePitch;
    out.rightKneeRotX = right.kneePitch;
    out.leftAnkleRotX = -(out.leftLegRotX + out.leftKneeRotX) - lg.slopePitch;
    out.rightAnkleRotX = -(out.rightLegRotX + out.rightKneeRotX) - rg.slopePitch;

    out.leftArmRotX = -0.28;
    out.rightArmRotX = hasHeldItem ? -0.48 : -0.28;
    out.leftArmRotZ = armBaseAbduct + 0.1;
    out.rightArmRotZ = -(armBaseAbduct + 0.1);
    out.leftForearmRotX = -0.56;
    out.rightForearmRotX = hasHeldItem ? -0.64 : -0.56;

    out.headRotX = lowCrouch ? -1.00 : -out.bodyRotX * .72;
    out.headRotY = Math.sin(t * 0.72) * 0.16;
  } else if (nextState === 'swim_idle' || nextState === 'swim_move') {
    const isMoving = nextState === 'swim_move';
    const strokeFreq = isMoving ? (sprinting ? 6.8 : 5.2) : 2.6;
    state.swimPhase = (state.swimPhase + dt * strokeFreq) % (Math.PI * 2);
    state.cyclePhase = state.swimPhase / (Math.PI * 2);

    const pL = state.swimPhase;
    const pR = pL + Math.PI;
    const kick = Math.sin(pL * 2.0);

    if (isMoving) {
      const previewLift = preview !== 'auto' ? 0.34 : 0;
      out.poseY = rig.basePoseY + 0.16 + previewLift + Math.sin(t * 2.4) * 0.03;
      out.poseRotX = 1.28;
      out.poseRotZ = Math.sin(pL) * 0.16;
      out.bodyRotY = Math.sin(pL) * 0.2;

      out.leftLegRotX = 0.12 + kick * 0.3;
      out.rightLegRotX = 0.12 - kick * 0.3;
      out.leftKneeRotX = 0.16 + Math.max(0, -kick) * 0.34;
      out.rightKneeRotX = 0.16 + Math.max(0, kick) * 0.34;
      out.leftAnkleRotX = 0.52;
      out.rightAnkleRotX = 0.52;

      const recL = Math.max(0, Math.sin(pL));
      const recR = Math.max(0, Math.sin(pR));
      out.leftArmRotX = -1.55 - Math.cos(pL) * 1.15;
      out.rightArmRotX = -1.55 - Math.cos(pR) * 1.15;
      out.leftArmRotZ = 0.22 + recL * 0.62;
      out.rightArmRotZ = -(0.22 + recR * 0.62);
      out.leftForearmRotX = -0.32 - recL * 0.85;
      out.rightForearmRotX = -0.32 - recR * 0.85;

      out.headRotX = -0.88;
      out.headRotY = -out.bodyRotY * 0.5;
    } else {
      out.poseY = rig.basePoseY + 0.08 + Math.sin(t * 2.2) * 0.04;
      out.poseRotX = 0.4;
      out.bodyRotZ = Math.sin(pL) * 0.04;

      out.leftLegRotX = -0.14 + Math.sin(pL) * 0.24;
      out.rightLegRotX = -0.14 + Math.sin(pR) * 0.24;
      out.leftKneeRotX = 0.36 + Math.max(0, -Math.cos(pL)) * 0.32;
      out.rightKneeRotX = 0.36 + Math.max(0, -Math.cos(pR)) * 0.32;
      out.leftAnkleRotX = 0.36;
      out.rightAnkleRotX = 0.36;

      out.leftArmRotX = -0.52 + Math.sin(pL) * 0.2;
      out.rightArmRotX = -0.52 + Math.sin(pL) * 0.2;
      out.leftArmRotZ = 0.52 + Math.cos(pL) * 0.22;
      out.rightArmRotZ = -(0.52 + Math.cos(pL) * 0.22);
      out.leftForearmRotX = -0.56;
      out.rightForearmRotX = -0.56;

      out.headRotX = -0.32;
      out.headRotY = Math.sin(t * 0.85) * 0.14;
    }
    if (hasHeldItem) {
      // The occupied hand holds the object close while the free hand swims normally.
      out.rightArmRotX = -0.70;
      out.rightArmRotY = -0.08;
      out.rightArmRotZ = -0.27;
      out.rightForearmRotX = -0.78;
      if (mesh.userData.heldItemState?.itemId === PLASTIC_HOOK_ID) {
        // Keep the bulky teeth outside the ribs instead of under the chest.
        out.rightArmRotX = isMoving ? -1.65 : -.9;
        out.rightArmRotY = .05;
        out.rightArmRotZ = -.48;
        out.rightForearmRotX = -.87;
      }
    }
  } else {
    // IDLE：绝区零式地形自适应 2-Bone Foot IK（支持平地海浪 / 阶梯跨步 / 18° 斜坡贴面）
    state.leftPlanted = true;
    state.rightPlanted = true;
    const breathe = Math.sin(t * 2.0);
    const weightShift = Math.sin(t * 0.88);
    const armSway = Math.sin(t * 1.25) * 0.04;
    const refElev = getTerrainReferenceElevation(terrainMode, state.travelZ);

    let leftForward = 0.03;
    let rightForward = -0.03;
    let leftGround: GroundFootSample;
    let rightGround: GroundFootSample;

    if (terrainMode !== 'flat') {
      leftForward = isStairTerrain(terrainMode) ? 0.16 : 0.14;
      rightForward = -0.14;
      const lg = sampleContinuousTerrain(terrainMode, state.travelZ + leftForward, rig.leftLegPivot.position.x);
      const rg = sampleContinuousTerrain(terrainMode, state.travelZ + rightForward, rig.rightLegPivot.position.x);
      leftGround = { ...lg, height: lg.height - refElev };
      rightGround = { ...rg, height: rg.height - refElev };
    } else {
      const raftRoll = params.onRaft === false ? 0 : (params.raftRoll ?? 0);
      const raftPitch = params.onRaft === false ? 0 : (params.raftPitch ?? 0);
      const rollDiff = 0.095 * Math.sin(raftRoll);
      leftForward = Math.max(-0.08, Math.min(0.08, -Math.sin(raftPitch) * 0.12)) + 0.025;
      rightForward = Math.max(-0.08, Math.min(0.08, -Math.sin(raftPitch) * 0.12)) - 0.025;
      leftGround = { height: rollDiff, slopePitch: raftPitch, slopeRoll: raftRoll };
      rightGround = { height: -rollDiff, slopePitch: raftPitch, slopeRoll: raftRoll };
    }

    state.leftFootHeight = leftGround.height;
    state.rightFootHeight = rightGround.height;

    const ik = solveTerrainFootIK({
      upperLen: rig.upperLegLen,
      lowerLen: rig.lowerLegLen,
      leftForward,
      leftGround,
      rightForward,
      rightGround,
      raftRoll: terrainMode === 'flat' && params.onRaft !== false ? (params.raftRoll ?? 0) : 0,
      raftPitch: terrainMode === 'flat' && params.onRaft !== false ? (params.raftPitch ?? 0) : 0,
    });

    // 站立待机自然重心（Contrapposto）：重心垂线稳落足弓中段，随呼吸在双脚间缓慢微移，阶梯/斜坡自动压向高阶
    out.poseX = weightShift * 0.014;
    out.poseY = rig.basePoseY + ik.pelvisOffsetY;
    out.poseZ = 0.010 + (terrainMode !== 'flat' ? 0.024 : 0);
    out.poseRotX = ik.posePitch;
    out.poseRotZ = ik.poseRoll + weightShift * 0.016;
    out.poseRotY = -0.05;

    out.leftLegRotX = ik.leftHipPitch;
    out.leftKneeRotX = ik.leftKneePitch;
    out.leftAnkleRotX = ik.leftAnklePitch;

    out.rightLegRotX = ik.rightHipPitch;
    out.rightKneeRotX = ik.rightKneePitch;
    out.rightAnkleRotX = ik.rightAnklePitch;

    out.bodyY = breathe * 0.007;
    out.bodyRotX = 0.028 + (terrainMode !== 'flat' ? 0.045 : 0) + breathe * 0.014;
    out.bodyRotY = 0.04;
    out.bodyRotZ = -ik.poseRoll * 0.65 - weightShift * 0.022;

    out.leftArmRotX = armSway;
    out.rightArmRotX = hasHeldItem ? -0.3 - armSway * 0.45 : -armSway;
    out.leftArmRotZ = armBaseAbduct + breathe * 0.016;
    out.rightArmRotZ = -(armBaseAbduct + breathe * 0.016);
    out.leftForearmRotX = -0.18 + Math.sin(t * 1.25) * 0.025;
    out.rightForearmRotX = hasHeldItem ? -0.48 : -0.18 - Math.sin(t * 1.25) * 0.025;

    out.headRotY = Math.sin(t * 0.56) * 0.2;
    out.headRotX = -0.02 + Math.sin(t * 0.88) * 0.026;
    out.headRotZ = Math.sin(t * 0.44) * 0.02;
  }

  if (state.landTimerSec > 0 && nextState !== 'land' && preview === 'auto') {
    const k = Math.sin((state.landTimerSec / LAND_DURATION_SEC) * Math.PI) * 0.65;
    out.poseY -= 0.1 * k;
    out.leftKneeRotX += 0.32 * k;
    out.rightKneeRotX += 0.32 * k;
    out.bodyRotX += 0.12 * k;
  }

  // 关键防滑策略：进入移动步态 0.18s 后，腿部与脚踝采用超高响应跟踪（legAlpha → 1）紧锁地面踏点；
  // 状态切换瞬间仍保留柔和过渡，上身/头部保持自然阻尼！
  const upperDampRate =
    nextState === 'jump_rise' || nextState === 'land'
      ? 18
      : nextState === 'run' || nextState === 'swim_move'
        ? 14
        : 11;
  const upperAlpha = state.initialized ? 1 - Math.exp(-upperDampRate * dt) : 1;
  const legAlpha =
    !state.initialized
      ? 1
      : isGroundedLocomotion && state.stateTimeSec > 0.16
        ? 1 - Math.exp(-42 * dt)
        : upperAlpha;
  state.initialized = true;

  state.poseX = damp(state.poseX, out.poseX, upperAlpha);
  state.poseY = damp(state.poseY, out.poseY, legAlpha);
  state.poseZ = damp(state.poseZ, out.poseZ, upperAlpha);
  state.poseRotX = damp(state.poseRotX, out.poseRotX, upperAlpha);
  state.poseRotY = damp(state.poseRotY, out.poseRotY, upperAlpha);
  state.poseRotZ = damp(state.poseRotZ, out.poseRotZ, upperAlpha);
  state.bodyY = damp(state.bodyY, out.bodyY, upperAlpha);
  state.bodyRotX = damp(state.bodyRotX, out.bodyRotX, upperAlpha);
  state.bodyRotY = damp(state.bodyRotY, out.bodyRotY, upperAlpha);
  state.bodyRotZ = damp(state.bodyRotZ, out.bodyRotZ, upperAlpha);
  state.headRotX = damp(state.headRotX, out.headRotX, upperAlpha);
  state.headRotY = damp(state.headRotY, out.headRotY, upperAlpha);
  state.headRotZ = damp(state.headRotZ, out.headRotZ, upperAlpha);
  state.leftArmRotX = damp(state.leftArmRotX, out.leftArmRotX, upperAlpha);
  state.leftArmRotY = damp(state.leftArmRotY, out.leftArmRotY, upperAlpha);
  state.leftArmRotZ = damp(state.leftArmRotZ, out.leftArmRotZ, upperAlpha);
  state.rightArmRotX = damp(state.rightArmRotX, out.rightArmRotX, upperAlpha);
  state.rightArmRotY = damp(state.rightArmRotY, out.rightArmRotY, upperAlpha);
  state.rightArmRotZ = damp(state.rightArmRotZ, out.rightArmRotZ, upperAlpha);
  state.leftForearmRotX = damp(state.leftForearmRotX, out.leftForearmRotX, upperAlpha);
  state.rightForearmRotX = damp(state.rightForearmRotX, out.rightForearmRotX, upperAlpha);
  state.leftLegRotX = damp(state.leftLegRotX, out.leftLegRotX, legAlpha);
  state.leftLegRotZ = damp(state.leftLegRotZ, out.leftLegRotZ, legAlpha);
  state.rightLegRotX = damp(state.rightLegRotX, out.rightLegRotX, legAlpha);
  state.rightLegRotZ = damp(state.rightLegRotZ, out.rightLegRotZ, legAlpha);
  state.leftKneeRotX = damp(state.leftKneeRotX, out.leftKneeRotX, legAlpha);
  state.rightKneeRotX = damp(state.rightKneeRotX, out.rightKneeRotX, legAlpha);
  state.leftAnkleRotX = damp(state.leftAnkleRotX, out.leftAnkleRotX, legAlpha);
  state.rightAnkleRotX = damp(state.rightAnkleRotX, out.rightAnkleRotX, legAlpha);

  rig.posePivot.position.set(state.poseX, state.poseY, state.poseZ);
  rig.posePivot.rotation.set(state.poseRotX, state.poseRotY, state.poseRotZ);
  rig.bodyPivot.position.y = state.bodyY;
  rig.bodyPivot.rotation.set(state.bodyRotX, state.bodyRotY, state.bodyRotZ);
  rig.headPivot.rotation.set(state.headRotX, state.headRotY, state.headRotZ);
  rig.leftArmPivot.rotation.set(state.leftArmRotX, state.leftArmRotY, state.leftArmRotZ);
  rig.rightArmPivot.rotation.set(state.rightArmRotX, state.rightArmRotY, state.rightArmRotZ);
  rig.leftForearmPivot.rotation.x = state.leftForearmRotX;
  rig.rightForearmPivot.rotation.x = state.rightForearmRotX;
  rig.leftLegPivot.rotation.set(state.leftLegRotX, 0, state.leftLegRotZ, 'XYZ');
  rig.rightLegPivot.rotation.set(state.rightLegRotX, 0, state.rightLegRotZ, 'XYZ');
  rig.leftKneePivot.rotation.x = state.leftKneeRotX;
  rig.rightKneePivot.rotation.x = state.rightKneeRotX;
  rig.leftAnklePivot.rotation.set(state.leftAnkleRotX, 0, 0);
  rig.rightAnklePivot.rotation.set(state.rightAnkleRotX, 0, 0);
  if (grounded && state.stateTimeSec > 0.04) {
    const weight = THREE.MathUtils.smoothstep(state.stateTimeSec, 0.04, 0.16);
    applyGroundedFootPose(rig, grounded.leftFoot, grounded.rightFoot, weight);
  }
  if (!grounded) state.groundGrade = damp(state.groundGrade, 0, 1 - Math.exp(-7 * dt));
  rig.syncVisualPose?.();
}

export function getPlayerAnimDebug(mesh: THREE.Object3D): AnimDebugSnapshot {
  const existing: unknown = mesh.userData['playerAnimState'];
  if (!existing || typeof existing !== 'object' || !('travelZ' in existing)) {
    return {
      state: 'idle',
      phase: 0,
      airHeight: 0,
      landingWeight: 0,
      leftFootHeight: 0,
      rightFootHeight: 0,
      leftPlanted: true,
      rightPlanted: true,
      travelZ: 0,
    };
  }
  const s = existing as PlayerAnimState;
  return {
    state: s.activeState,
    phase: s.cyclePhase,
    airHeight: s.previewAirHeight,
    landingWeight: s.landTimerSec / LAND_DURATION_SEC,
    leftFootHeight: s.leftFootHeight,
    rightFootHeight: s.rightFootHeight,
    leftPlanted: s.leftPlanted,
    rightPlanted: s.rightPlanted,
    travelZ: s.travelZ,
    forwardLean: s.bodyRotX,
    pelvisTwist: s.poseRotY,
    shoulderTwist: s.poseRotY + s.bodyRotY,
    lateralShift: s.poseX,
    grade: s.groundGrade,
    turnLean: s.turnLean,
  };
}

export function updatePlayerIdleAnimation(
  mesh: THREE.Object3D,
  timeSec: number,
  phaseOffset = 0,
  dtSec?: number,
  raftRoll = 0,
  raftPitch = 0,
): void {
  updatePlayerLocomotionAnimation(mesh, {
    timeSec,
    phaseOffset,
    moving: false,
    sprinting: false,
    posture: 'stand',
    dtSec,
    onRaft: true,
    raftRoll,
    raftPitch,
  });
}
