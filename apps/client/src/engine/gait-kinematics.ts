import { solveTwoBoneLegIK, type GroundFootSample } from './foot-ik.js';

export type TerrainTestMode = 'flat' | 'stairs' | 'stairs-down' | 'slope' | 'slope-down'
  | 'slope-diagonal-up' | 'slope-diagonal-down';

export const STAIR_STEP_HEIGHT = 0.21;
export const STAIR_STEP_DEPTH = 0.34;
export const SLOPE_RADIANS = (18 * Math.PI) / 180;

export interface GaitProfile {
  /** 接地支撑占比 (0~1)：步行 > 0.5（有双脚同时接地期），奔跑 < 0.5（有双脚腾空期） */
  dutyFactor: number;
  /** 单脚在支撑期内相对骨盆的前后半步幅（米） */
  halfStride: number;
  /** 摆动期离地抬脚高度（米） */
  swingLift: number;
  /** 默认预览前进线速度（米/秒），步态位移严格等于 speed * dt */
  previewSpeedMps: number;
  /** 骨盆基础相对高度偏移（米，如潜行压低、奔跑微压） */
  pelvisBaseOffset: number;
  /** 步态自然上下起伏幅度（米） */
  pelvisBounceAmp: number;
}

export const WALK_GAIT: GaitProfile = {
  dutyFactor: 0.6,
  halfStride: 0.21,
  swingLift: 0.09,
  previewSpeedMps: 0.78,
  pelvisBaseOffset: -0.032,
  pelvisBounceAmp: 0.022,
};

export const JOG_GAIT: GaitProfile = {
  dutyFactor: 0.44,
  halfStride: 0.28,
  swingLift: 0.17,
  previewSpeedMps: 2.05,
  pelvisBaseOffset: -0.045,
  pelvisBounceAmp: 0.035,
};

export const RUN_GAIT: GaitProfile = {
  dutyFactor: 0.29,
  halfStride: 0.36,
  swingLift: 0.29,
  previewSpeedMps: 3.8,
  pelvisBaseOffset: -0.065,
  pelvisBounceAmp: 0.085,
};

export const CROUCH_WALK_GAIT: GaitProfile = {
  dutyFactor: 0.65,
  halfStride: 0.19,
  swingLift: 0.095,
  previewSpeedMps: 0.60,
  pelvisBaseOffset: -0.37,
  pelvisBounceAmp: 0.014,
};

export const LOW_CROUCH_WALK_GAIT: GaitProfile = {
  ...CROUCH_WALK_GAIT,
  dutyFactor: .76,
  halfStride: .14,
  swingLift: .047,
  previewSpeedMps: .42,
  pelvisBaseOffset: -.53,
  pelvisBounceAmp: .009,
};

/**
 * 零打滑步态单周期前进总位移：
 * 在支撑期 u ∈ [0, dutyFactor] 内，脚掌相对骨盆严格匀速后退 2 * halfStride，
 * 因此完整周期前进距离必须严格等于 (2 * halfStride) / dutyFactor，
 * 此时 d(footWorldZ)/d(travelZ) = 1 + d(footLocalZ)/d(travelZ) = 0，彻底消除太空步！
 */
export function getStrideCycleLength(profile: GaitProfile): number {
  return (2 * profile.halfStride) / profile.dutyFactor;
}

export function isStairTerrain(mode: TerrainTestMode): boolean {
  return mode === 'stairs' || mode === 'stairs-down';
}

/** The slope is 18° overall, measured in the direction of steepest ascent. */
export function sampleContinuousTerrain(mode: TerrainTestMode, worldZ: number, x = 0): GroundFootSample {
  if (isStairTerrain(mode)) {
    const sign = mode === 'stairs-down' ? -1 : 1;
    return { height: sign * Math.floor(worldZ / STAIR_STEP_DEPTH) * STAIR_STEP_HEIGHT, slopePitch: 0, slopeRoll: 0 };
  }
  const diagonal = mode === 'slope-diagonal-up' || mode === 'slope-diagonal-down';
  const sign = mode === 'slope-down' || mode === 'slope-diagonal-down' ? -1 : 1;
  const grade = mode === 'flat' ? 0 : Math.tan(SLOPE_RADIANS);
  const forward = sign * grade * (diagonal ? Math.SQRT1_2 : 1);
  const side = diagonal ? grade * Math.SQRT1_2 : 0;
  return { height: worldZ * forward + x * side, slopePitch: Math.atan(forward), slopeRoll: Math.atan(side) };
}

export function getTerrainReferenceElevation(mode: TerrainTestMode, travelZ: number): number {
  if (isStairTerrain(mode)) {
    return (mode === 'stairs-down' ? -1 : 1) * travelZ / STAIR_STEP_DEPTH * STAIR_STEP_HEIGHT;
  }
  return sampleContinuousTerrain(mode, travelZ).height;
}

export interface EvaluatedFootPose {
  /** 脚掌在角色局部系的前后位置 (+Z 为前方) */
  localZ: number;
  /** 脚底相对角色参考基准面的垂直高度 */
  localY: number;
  /** 是否正处于摩擦力接地支撑期 */
  planted: boolean;
  /** 接地脚底相对地形表面的高度（用于监控离地间隙） */
  clearance: number;
  /** 支撑/摆动期附加脚踝俯仰角（脚跟先着地 -> 踩平 -> 脚尖蹬离） */
  anklePitchOffset: number;
  /** 脚底下方地形坡度角 */
  slopePitch: number;
  slopeRoll: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 零滑动物理脚掌轨迹解算器：
 * - 支撑期 (u < dutyFactor)：脚掌世界坐标 pinnedWorldZ 严格锁定不动，相对骨盆严格线性后移；
 * - 摆动期 (u >= dutyFactor)：脚掌平滑前摆（Hermite 缓动）+ 抬脚弧线 + 自动跨越台阶前棱防穿模！
 */
export function evalGroundedFoot(
  travelZ: number,
  footPhaseOffset: number,
  profile: GaitProfile,
  terrainMode: TerrainTestMode,
  lateralX = 0,
): EvaluatedFootPose {
  const cycleLen = getStrideCycleLength(profile);
  const shifted = travelZ / cycleLen + footPhaseOffset;
  const cycleIndex = Math.floor(shifted);
  const u = shifted - cycleIndex; // 严格落在 [0, 1)
  const refElev = getTerrainReferenceElevation(terrainMode, travelZ);

  if (u < profile.dutyFactor) {
    // ===== 支撑期（真实摩擦力钉死在地面！）=====
    const stanceT = u / profile.dutyFactor; // 0 (脚跟着地) -> 1 (脚尖蹬离)
    const localZ = profile.halfStride - stanceT * (2 * profile.halfStride);
    // 支撑期内 worldZ 恒定等于本周期着陆瞬间坐标（误差 0.000mm！）
    const pinnedWorldZ = (cycleIndex - footPhaseOffset) * cycleLen + profile.halfStride;
    const ground = sampleContinuousTerrain(terrainMode, pinnedWorldZ, lateralX);
    const localY = ground.height - refElev;

    // 真实足底滚转：0~14% 脚跟着地微翘 -> 14~76% 全脚掌贴平锁地 -> 76~100% 脚跟抬起脚尖蹬地
    let anklePitchOffset = 0;
    if (stanceT < 0.14) {
      anklePitchOffset = -0.18 * (1 - stanceT / 0.14);
    } else if (stanceT > 0.76) {
      const toeT = (stanceT - 0.76) / 0.24;
      anklePitchOffset = 0.34 * toeT * toeT;
    }

    return {
      localZ,
      localY,
      planted: true,
      clearance: 0,
      anklePitchOffset,
      slopePitch: ground.slopePitch,
      slopeRoll: ground.slopeRoll,
    };
  }

  // ===== 摆动期（抬脚向前跨步，绝不拖地倒滑！）=====
  const swingT = (u - profile.dutyFactor) / (1 - profile.dutyFactor); // 0 -> 1
  // Smoothstep 缓动使离地加速自然、落地前柔和减速
  const smoothS = swingT * swingT * (3 - 2 * swingT);
  const localZ = -profile.halfStride + smoothS * (2 * profile.halfStride);

  const prevPinWorldZ = (cycleIndex - footPhaseOffset) * cycleLen + profile.halfStride;
  const nextPinWorldZ = (cycleIndex + 1 - footPhaseOffset) * cycleLen + profile.halfStride;
  const startGround = sampleContinuousTerrain(terrainMode, prevPinWorldZ, lateralX);
  const endGround = sampleContinuousTerrain(terrainMode, nextPinWorldZ, lateralX);
  const currentGround = sampleContinuousTerrain(terrainMode, travelZ + localZ, lateralX);

  // 基础插值高度 + 正弦抬脚弧线 + 阶梯前棱防碰撞保底高度
  const interpHeight = startGround.height + (endGround.height - startGround.height) * smoothS;
  const arcLift = Math.sin(swingT * Math.PI) * profile.swingLift;
  const riserClearance = currentGround.height + Math.sin(swingT * Math.PI) * 0.075;
  const worldFootY = Math.max(interpHeight + arcLift, riserClearance);
  const localY = worldFootY - refElev;

  // 摆动初期脚尖自然微绷，落脚前预备微勾脚尖迎向踏面
  const anklePitchOffset = 0.24 * (1 - smoothS) - 0.14 * smoothS;

  return {
    localZ,
    localY,
    planted: false,
    clearance: Math.max(0, worldFootY - currentGround.height),
    anklePitchOffset,
    slopePitch: currentGround.slopePitch,
    slopeRoll: currentGround.slopeRoll,
  };
}

export interface GroundedLocomotionSolve {
  pelvisY: number;
  pelvisRoll: number;
  leftHipPitch: number;
  leftKneePitch: number;
  leftAnklePitch: number;
  rightHipPitch: number;
  rightKneePitch: number;
  rightAnklePitch: number;
  leftFoot: EvaluatedFootPose;
  rightFoot: EvaluatedFootPose;
  /** 用于同步摆臂与髋胸反向扭转的归一化步态摆幅（左脚在最前时为 +1，右脚在最前时为 -1） */
  strideSignal: number;
  supportSignal: number;
  /** 归一化左脚相位 [0, 1) */
  cyclePhase: number;
}

/**
 * 完整解算零打滑双腿 2-Bone IK（同时支持平地、连续上行阶梯、18° 上坡与潜行）：
 * - 自动追踪当前支撑脚的最低锚点，避免腿被拉直悬空；
 * - 实时解算两腿髋/膝/踝，保证支撑脚紧钉地面、摆动脚自然屈膝跨过台阶。
 */
export function solveGroundedLocomotionIK(
  travelZ: number,
  profile: GaitProfile,
  terrainMode: TerrainTestMode,
  upperLegLen: number,
  lowerLegLen: number,
  leftX: number,
  rightX: number,
): GroundedLocomotionSolve {
  const fullLeg = upperLegLen + lowerLegLen;
  const leftFoot = evalGroundedFoot(travelZ, 0, profile, terrainMode, leftX);
  const rightFoot = evalGroundedFoot(travelZ, 0.5, profile, terrainMode, rightX);

  const cycleLen = getStrideCycleLength(profile);
  const rawU = travelZ / cycleLen;
  const cyclePhase = rawU - Math.floor(rawU);

  // 每一步双频起伏：步行时中支撑最高、双脚交接最低；奔跑时腾空最高、着地吸收最低
  const doubleFreq = Math.cos((cyclePhase - profile.dutyFactor * 0.5) * Math.PI * 4);
  const bounce = (profile.dutyFactor < 0.5 ? -doubleFreq : doubleFreq) * profile.pelvisBounceAmp;

  // 骨盆锚定在当前支撑脚高度上方（避免支撑腿被扯直），同时允许奔跑双脚腾空时自然起跳离地！
  let supportAnchorY = 0;
  if (leftFoot.planted && rightFoot.planted) {
    supportAnchorY = Math.min(leftFoot.localY, rightFoot.localY);
  } else if (leftFoot.planted) {
    supportAnchorY = leftFoot.localY;
  } else if (rightFoot.planted) {
    supportAnchorY = rightFoot.localY;
  } else {
    // 奔跑双脚腾空期：骨盆随腾空自然略抬
    supportAnchorY = (leftFoot.localY + rightFoot.localY) * 0.5 * 0.35 + 0.03;
  }

  // 根据支撑脚前后伸展距离轻微下沉骨盆，确保全步幅腿长都能舒服够到着地点而不硬拉直
  const plantedReach = Math.max(
    leftFoot.planted ? Math.abs(leftFoot.localZ) : 0,
    rightFoot.planted ? Math.abs(rightFoot.localZ) : 0,
  );
  const reachDrop = Math.max(0, fullLeg - Math.sqrt(Math.max(0.04, fullLeg * fullLeg - plantedReach * plantedReach)));

  const pelvisY = fullLeg + supportAnchorY + profile.pelvisBaseOffset - reachDrop * 0.45 + bounce;

  const leftIK = solveTwoBoneLegIK({
    upperLen: upperLegLen,
    lowerLen: lowerLegLen,
    targetForward: leftFoot.localZ,
    targetUp: leftFoot.localY - pelvisY,
  });
  const rightIK = solveTwoBoneLegIK({
    upperLen: upperLegLen,
    lowerLen: lowerLegLen,
    targetForward: rightFoot.localZ,
    targetUp: rightFoot.localY - pelvisY,
  });

  const leftAnklePitch = clamp(
    -(leftIK.hipPitch + leftIK.kneePitch) - leftFoot.slopePitch + leftFoot.anklePitchOffset,
    -0.88,
    0.88,
  );
  const rightAnklePitch = clamp(
    -(rightIK.hipPitch + rightIK.kneePitch) - rightFoot.slopePitch + rightFoot.anklePitchOffset,
    -0.88,
    0.88,
  );

  // strideSignal: 左脚在前 (+halfStride) 时为 +1，右脚在前时为 -1
  const strideSignal = clamp((leftFoot.localZ - rightFoot.localZ) / (2 * profile.halfStride), -1, 1);

  // Load rises after contact and falls toward toe-off, including during double support.
  const rightPhase = (cyclePhase + 0.5) % 1;
  const leftLoad = leftFoot.planted ? Math.sin(Math.PI * cyclePhase / profile.dutyFactor) : 0;
  const rightLoad = rightFoot.planted ? Math.sin(Math.PI * rightPhase / profile.dutyFactor) : 0;
  const supportSignal = leftLoad - rightLoad;
  const pelvisRoll = supportSignal * 0.045 + clamp((leftFoot.localY - rightFoot.localY) * 0.18, -0.08, 0.08);

  return {
    pelvisY,
    pelvisRoll,
    leftHipPitch: leftIK.hipPitch,
    leftKneePitch: leftIK.kneePitch,
    leftAnklePitch,
    rightHipPitch: rightIK.hipPitch,
    rightKneePitch: rightIK.kneePitch,
    rightAnklePitch,
    leftFoot,
    rightFoot,
    strideSignal,
    supportSignal,
    cyclePhase,
  };
}
