export interface FootIKRig {
  posePivot: {
    position: { y: number };
    rotation: { x: number; z: number };
  };
  leftLegPivot: { rotation: { x: number; z: number } };
  rightLegPivot: { rotation: { x: number; z: number } };
  leftKneePivot: { rotation: { x: number } };
  rightKneePivot: { rotation: { x: number } };
  basePoseY: number;
  upperLegLen?: number;
  lowerLegLen?: number;
}

export interface TwoBoneLegIKParams {
  upperLen: number;
  lowerLen: number;
  targetForward: number;
  targetUp: number;
}

export interface TwoBoneLegIKResult {
  hipPitch: number;
  kneePitch: number;
}

export interface GroundFootSample {
  /** 脚底接触面相对角色原点 (y=0) 的高度差（米），例如高一级台阶 +0.22，低一级 -0.22 */
  height: number;
  /** 脚底接触面沿角色前后方向的坡度角（弧度，上坡为正） */
  slopePitch: number;
  /** 脚底接触面沿角色左右方向的倾斜角（弧度） */
  slopeRoll: number;
}

export interface TerrainFootIKInput {
  upperLen: number;
  lowerLen: number;
  /** 左脚（角色局部 +X）期望前探偏移与地面采样 */
  leftForward: number;
  leftGround: GroundFootSample;
  /** 右脚（角色局部 -X）期望前探偏移与地面采样 */
  rightForward: number;
  rightGround: GroundFootSample;
  /** 可选甲板摇晃补偿（平地海浪时使用） */
  raftRoll?: number;
  raftPitch?: number;
}

export interface TerrainFootIKResult {
  pelvisOffsetY: number;
  poseRoll: number;
  posePitch: number;
  leftHipPitch: number;
  leftKneePitch: number;
  leftAnklePitch: number;
  rightHipPitch: number;
  rightKneePitch: number;
  rightAnklePitch: number;
}

export interface StandingFootIKResult {
  pelvisDrop: number;
  poseRoll: number;
  posePitch: number;
  leftHipPitch: number;
  leftKneePitch: number;
  rightHipPitch: number;
  rightKneePitch: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * 2-Bone 腿部解析解 IK（余弦定理）：
 * 坐标系约定：角色正面朝 +Z，垂直向上 +Y，左侧 +X，右侧 -X。
 * - hipPitch < 0 表示大腿向前抬起 (+Z)
 * - kneePitch >= 0 表示小腿向后自然弯曲 (-Z)
 * 返回的 (hipPitch, kneePitch) 精确使脚踝落到局部目标点 (targetForward, targetUp)。
 */
export function solveTwoBoneLegIK(params: TwoBoneLegIKParams): TwoBoneLegIKResult {
  const upperLen = Math.max(0.05, params.upperLen);
  const lowerLen = Math.max(0.05, params.lowerLen);
  const { targetForward, targetUp } = params;

  const rawDist = Math.hypot(targetForward, targetUp);
  const minReach = Math.max(0.06, Math.abs(upperLen - lowerLen) + 0.02);
  const maxReach = Math.max(minReach + 0.002, upperLen + lowerLen - 0.004);
  const dist = clamp(rawDist, minReach, maxReach);

  // 目标方向向量 (targetForward, targetUp) 相对垂直向下 (0, -1) 的前倾角：
  // targetForward > 0（脚在前方）时 alpha < 0（与 hipPitch < 0 一致）
  const alpha = rawDist > 1e-5 ? Math.atan2(-targetForward, -targetUp) : 0;

  const cosKnee = clamp(
    (dist * dist - upperLen * upperLen - lowerLen * lowerLen) / (2 * upperLen * lowerLen),
    -1,
    1,
  );
  const kneePitch = Math.acos(cosKnee);

  const cosBeta = clamp(
    (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist),
    -1,
    1,
  );
  const beta = Math.acos(cosBeta);

  return {
    hipPitch: alpha - beta,
    kneePitch,
  };
}

/**
 * 绝区零/原神式地形阶梯自适应 2-Bone Foot IK：
 * 1. 自动比较左右脚踩踏高度，将骨盆平滑下沉至「较低脚也能自然微屈够到」的高度，彻底杜绝腿拉断或悬空；
 * 2. 较高脚自动通过解析解 2-Bone IK 向上屈髋屈膝，精准踏在上一级台阶或斜坡高处；
 * 3. 脚踝自动解算 `-(hip + knee) - slopePitch`，保证双脚鞋底紧贴各自台阶平面或斜坡。
 */
export function solveTerrainFootIK(input: TerrainFootIKInput): TerrainFootIKResult {
  const upperLen = Math.max(0.1, input.upperLen);
  const lowerLen = Math.max(0.1, input.lowerLen);
  const fullLeg = upperLen + lowerLen;

  // 允许单腿最大高低差不超过 0.56 * fullLeg（约 48cm，可轻松跨越 2 级台阶）
  const maxStepDiff = fullLeg * 0.54;
  const rawLeftH = input.leftGround.height;
  const rawRightH = input.rightGround.height;
  const minH = Math.min(rawLeftH, rawRightH);
  const leftH = clamp(rawLeftH, minH, minH + maxStepDiff);
  const rightH = clamp(rawRightH, minH, minH + maxStepDiff);

  // 骨盆锚定在较低脚之上（留出 2.2cm 微屈余量避免膝盖死锁拉直）
  const stanceMargin = 0.022 + Math.abs(leftH - rightH) * 0.08;
  const pelvisOffsetY = minH - stanceMargin;
  const pelvisWorldY = fullLeg + pelvisOffsetY;

  const leftIK = solveTwoBoneLegIK({
    upperLen,
    lowerLen,
    targetForward: input.leftForward,
    targetUp: leftH - pelvisWorldY,
  });
  const rightIK = solveTwoBoneLegIK({
    upperLen,
    lowerLen,
    targetForward: input.rightForward,
    targetUp: rightH - pelvisWorldY,
  });

  // 脚踝贴合踏面：在 Three.js +X 轴约定下，上坡 slopePitch > 0 需要脚尖抬起 (ankleRotX < 0)
  const leftAnklePitch = clamp(
    -(leftIK.hipPitch + leftIK.kneePitch) - input.leftGround.slopePitch,
    -0.85,
    0.85,
  );
  const rightAnklePitch = clamp(
    -(rightIK.hipPitch + rightIK.kneePitch) - input.rightGround.slopePitch,
    -0.85,
    0.85,
  );

  // 骨盆轻微随脚高低差微倾以显自然重心，但由躯干反向抵消保持上身稳重
  const stepTilt = clamp((rightH - leftH) * 0.24, -0.1, 0.1);
  const raftRoll = input.raftRoll ?? 0;
  const raftPitch = input.raftPitch ?? 0;

  return {
    pelvisOffsetY,
    poseRoll: -raftRoll * 0.65 + stepTilt,
    posePitch: -raftPitch * 0.45,
    leftHipPitch: leftIK.hipPitch,
    leftKneePitch: leftIK.kneePitch,
    leftAnklePitch,
    rightHipPitch: rightIK.hipPitch,
    rightKneePitch: rightIK.kneePitch,
    rightAnklePitch,
  };
}

/**
 * 兼容旧调用的平地海浪站立 Foot IK（内部统一复用 solveTerrainFootIK）。
 */
export function applyStandingFootIK(
  rig: FootIKRig,
  raftRoll: number,
  raftPitch: number,
  footSpreadX = 0.095,
): StandingFootIKResult {
  const upperLen = rig.upperLegLen ?? 0.43;
  const lowerLen = rig.lowerLegLen ?? 0.43;
  const rollHeightDiff = footSpreadX * Math.sin(raftRoll);
  const pitchShift = Math.sin(raftPitch);
  const targetForward = clamp(-pitchShift * 0.12, -0.08, 0.08);

  const solved = solveTerrainFootIK({
    upperLen,
    lowerLen,
    leftForward: targetForward,
    leftGround: { height: -rollHeightDiff, slopePitch: raftPitch, slopeRoll: raftRoll },
    rightForward: targetForward,
    rightGround: { height: rollHeightDiff, slopePitch: raftPitch, slopeRoll: raftRoll },
    raftRoll,
    raftPitch,
  });

  const pelvisDrop = -solved.pelvisOffsetY;
  rig.posePivot.position.y = rig.basePoseY - pelvisDrop;
  rig.posePivot.rotation.z = solved.poseRoll;
  rig.posePivot.rotation.x = solved.posePitch;
  rig.leftLegPivot.rotation.x = solved.leftHipPitch;
  rig.leftLegPivot.rotation.z = 0;
  rig.leftKneePivot.rotation.x = solved.leftKneePitch;
  rig.rightLegPivot.rotation.x = solved.rightHipPitch;
  rig.rightLegPivot.rotation.z = 0;
  rig.rightKneePivot.rotation.x = solved.rightKneePitch;

  return {
    pelvisDrop,
    poseRoll: solved.poseRoll,
    posePitch: solved.posePitch,
    leftHipPitch: solved.leftHipPitch,
    leftKneePitch: solved.leftKneePitch,
    rightHipPitch: solved.rightHipPitch,
    rightKneePitch: solved.rightKneePitch,
  };
}
