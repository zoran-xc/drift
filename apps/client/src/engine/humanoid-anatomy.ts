import type { AvatarGender } from '@drift/shared';

/**
 * 浮木 (Drift) — 写实 FPS（使命召唤 / 战术人体比例）参数化解剖学规格表
 *
 * 严格右手系坐标约定（与 player-animation.ts / foot-ik.ts 完全一致）：
 * - 角色正面朝 +Z，头顶朝 +Y，脚底精确贴合局部 y = 0
 * - 解剖学左侧 = +X，解剖学右侧 = -X
 * - 基准身高约 1.74m（约 7.65 头身写实运动/军事体格比例）
 * - 骨骼腿长严格维持 UPPER_LEG_LEN = 0.43m, LOWER_LEG_LEN = 0.43m, BASE_POSE_Y = 0.86m，
 *   确保无需修改任何动画与 Foot IK 代码即可无缝对接。
 */

export const UPPER_LEG_LEN = 0.43;
export const LOWER_LEG_LEN = 0.43;
export const BASE_POSE_Y = UPPER_LEG_LEN + LOWER_LEG_LEN; // 0.86m
// Wrist to middle fingertip of the neutral hand, shared by both cameras.
export const HAND_LENGTH_M = .158;
export const ANKLE_HEIGHT = 0.068;

/** 骨骼索引（对应 Skeleton.bones 顺序） */
export const BONE_IDX = {
  PELVIS: 0,
  SPINE: 1,
  HEAD: 2,
  L_UPPER_ARM: 3,
  L_FOREARM: 4,
  R_UPPER_ARM: 5,
  R_FOREARM: 6,
  L_THIGH: 7,
  L_SHIN: 8,
  L_FOOT: 9,
  R_THIGH: 10,
  R_SHIN: 11,
  R_FOOT: 12,
} as const;

export type MatSlot = 0 | 1 | 2 | 3;
// 0 = skin, 1 = white underwear, 2 = underwear waistband/trim, 3 = athletic sock/sole

export interface CrossSectionRing {
  /** 沿主轴的局部位置（躯干/头/腿为 Y，从下到上或从上到下） */
  pos: number;
  /** X 方向半宽 */
  rx: number;
  /** Z 方向半深（前后） */
  rz: number;
  /** 截面中心 Z 偏移（用于脊柱 S 曲线、臀部后凸、小腿肚后凸、下颌前伸） */
  zOffset?: number;
  /** 截面中心 X 偏移（用于肢体自然外倾或肩峰衔接） */
  xOffset?: number;
  /** 前侧胸肌/胸骨塑形（>0 两侧胸肌微隆、正中微收；女性胸部则由 bustAmount 塑形） */
  pecShape?: number;
  /** 后背脊柱沟深度（0~0.18） */
  spineGroove?: number;
  /** 臀部双峰分缝塑形（0~0.25） */
  gluteShape?: number;
  /** 女性自然胸廓前隆量（仅作用于正面 +Z 偏上区域） */
  bustAmount?: number;
  /** 下颌/下巴前收塑形（头部用，>0 在正面 +Z 形成自然下巴与下颌角） */
  jawShape?: number;
  /** 眉弓微凸（头部用） */
  browRidge?: number;
  /** 截面法向微凸（用于衣物边缘 1.5~3mm 厚度过渡，杜绝 Z-fighting 与穿模） */
  fabricLift?: number;
  /** 沿圆周的 Y 向轮廓起伏：正面领口/腰线深 U 形下凹（>0 向下） */
  frontDip?: number;
  /** 背面 U 形/工字背下凹（>0 向下） */
  backDip?: number;
  /** 两侧髋部/腋下高叉上提（>0 向上，用于女性三角裤高叉与背心袖窿曲线） */
  sideLift?: number;
  /** 衣服与皮肤交界处开启法线硬折边（拆分共享顶点，消除光影模糊，呈现真实布料压线厚度） */
  seamBreak?: boolean;
  /** 该环向下一环连面时使用的材质槽 */
  mat: MatSlot;
  /** 蒙皮权重对：[骨骼索引A, 权重A, 骨骼索引B, 权重B] */
  weights: readonly [number, number, number, number];
}

export interface GenderAnatomySpec {
  gender: AvatarGender;
  /** 骨盆中心到肩关节的偏移 */
  shoulderX: number;
  shoulderY: number; // 相对 bodyPivot (posePivot)
  /** 骨盆中心到髋关节的 X 偏移 */
  hipX: number;
  /** 颈根到头枢轴的 Y 偏移（相对 bodyPivot） */
  headPivotY: number;
  /** 上臂与前臂关节长度 */
  upperArmLen: number;
  forearmLen: number;
  /** 躯干+骨盆+颈部一体化连续截面（Y 相对 posePivot，0 = 髋中心） */
  torsoRings: readonly CrossSectionRing[];
  /** 头部解剖学连续截面（Y 相对 headPivot，0 = 颈顶/枕骨底） */
  headRings: readonly CrossSectionRing[];
  /** 单侧手臂连续截面（pos = 相对 shoulderPivot 的 Y，0 = 肩关节，负值向下至腕部） */
  armRings: readonly CrossSectionRing[];
  /** 单侧腿部连续截面（pos = 相对 hipPivot 的 Y，0 = 髋关节，-0.43 = 膝，-0.792 = 踝） */
  legRings: readonly CrossSectionRing[];
  /** 手掌宽度、长度与厚度 */
  handScale: readonly [number, number, number];
  /** 脚部尺寸：宽、高、长 */
  footSize: readonly [number, number, number];
  /** 是否添加女性运动小背心肩带 */
  hasTankStraps: boolean;
}

// Both body forearms terminate at this exact ring, where the articulated
// hand's sleeve starts. The join is fully weighted to the forearm bone.
export const FOREARM_JOIN_DEPTH = .060;
export const FOREARM_JOIN_SIDES = 32;

export function forearmJoinRing(spec: GenderAnatomySpec): CrossSectionRing {
  const pos = -(spec.upperArmLen + spec.forearmLen) + FOREARM_JOIN_DEPTH;
  const a = spec.armRings.at(-3)!;
  const b = spec.armRings.at(-2)!;
  const t = (pos - a.pos) / (b.pos - a.pos);
  return { ...b, pos, rx: a.rx + (b.rx - a.rx) * t, rz: a.rz + (b.rz - a.rz) * t };
}

/**
 * 男性写实 FPS 素体（使命召唤精悍战术体格）：
 * - 总高 1.74m（约 7.65 头身），肩关节 X = ±0.168m（外肩宽 ~0.432m，健硕但不夸张）
 * - 髋关节 X = ±0.082m，大腿围度扎实（rx 0.075, rz 0.083），两腿间距自然紧凑不空旷
 * - 白色运动平角裤直接集成在骨盆+大腿根连续蒙皮网格上，0 穿模
 */
export const MALE_ANATOMY: GenderAnatomySpec = {
  gender: 'male',
  shoulderX: 0.166,
  shoulderY: 0.494,
  hipX: 0.082,
  headPivotY: 0.620,
  upperArmLen: 0.282,
  forearmLen: 0.254,
  handScale: [1.0, 1.0, 1.0],
  footSize: [0.088, 0.068, 0.238],
  hasTankStraps: false,
  torsoRings: [
    // 裆底收敛（白色平角裤）
    { pos: -0.095, rx: 0.042, rz: 0.056, zOffset: -0.006, mat: 1, weights: [BONE_IDX.PELVIS, 1, BONE_IDX.SPINE, 0] },
    { pos: -0.068, rx: 0.128, rz: 0.094, zOffset: -0.010, gluteShape: 0.14, fabricLift: 0.002, mat: 1, weights: [BONE_IDX.PELVIS, 1, BONE_IDX.SPINE, 0] },
    // 骨盆/臀部饱满段
    { pos: -0.018, rx: 0.156, rz: 0.108, zOffset: -0.014, gluteShape: 0.18, fabricLift: 0.002, mat: 1, weights: [BONE_IDX.PELVIS, 0.94, BONE_IDX.SPINE, 0.06] },
    { pos: 0.036, rx: 0.153, rz: 0.105, zOffset: -0.008, gluteShape: 0.08, fabricLift: 0.002, mat: 1, weights: [BONE_IDX.PELVIS, 0.85, BONE_IDX.SPINE, 0.15] },
    // 平角裤松紧腰头（带上下 seamBreak 锐利布料边缘与微凹压线，杜绝「贴图色块」观感）
    { pos: 0.056, rx: 0.151, rz: 0.102, zOffset: -0.004, fabricLift: 0.0025, seamBreak: true, mat: 2, weights: [BONE_IDX.PELVIS, 0.74, BONE_IDX.SPINE, 0.26] },
    { pos: 0.062, rx: 0.150, rz: 0.101, zOffset: -0.002, fabricLift: 0.0048, mat: 2, weights: [BONE_IDX.PELVIS, 0.70, BONE_IDX.SPINE, 0.30] },
    { pos: 0.090, rx: 0.148, rz: 0.100, zOffset: 0.000, fabricLift: 0.0048, seamBreak: true, mat: 2, weights: [BONE_IDX.PELVIS, 0.56, BONE_IDX.SPINE, 0.44] },
    // 下腹与腹外斜肌（皮肤，腰头上方 1.5mm 自然内收压线）
    { pos: 0.092, rx: 0.143, rz: 0.097, zOffset: 0.002, spineGroove: 0.07, seamBreak: true, mat: 0, weights: [BONE_IDX.PELVIS, 0.52, BONE_IDX.SPINE, 0.48] },
    { pos: 0.160, rx: 0.134, rz: 0.095, zOffset: 0.008, spineGroove: 0.11, mat: 0, weights: [BONE_IDX.PELVIS, 0.28, BONE_IDX.SPINE, 0.72] },
    // 肋弓与背阔肌展开（重心前移校准至足弓中段上方）
    { pos: 0.240, rx: 0.150, rz: 0.107, zOffset: 0.011, spineGroove: 0.12, mat: 0, weights: [BONE_IDX.PELVIS, 0.08, BONE_IDX.SPINE, 0.92] },
    // 胸大肌下沿与胸廓最厚处
    { pos: 0.330, rx: 0.169, rz: 0.119, zOffset: 0.013, pecShape: 0.22, spineGroove: 0.13, mat: 0, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    { pos: 0.412, rx: 0.175, rz: 0.116, zOffset: 0.009, pecShape: 0.24, spineGroove: 0.11, mat: 0, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    // 肩峰/锁骨与三角肌衔接带（略收圆润，与三角肌顶盖柔和咬合）
    { pos: 0.482, rx: 0.168, rz: 0.092, zOffset: 0.001, pecShape: 0.06, spineGroove: 0.06, mat: 0, weights: [BONE_IDX.SPINE, 0.96, BONE_IDX.HEAD, 0.04] },
    // 斜方肌自然坡度
    { pos: 0.534, rx: 0.112, rz: 0.070, zOffset: -0.003, spineGroove: 0.04, mat: 0, weights: [BONE_IDX.SPINE, 0.86, BONE_IDX.HEAD, 0.14] },
    // 颈根 → 胸锁乳突肌 → 颈顶（微前倾承托重心垂线）
    { pos: 0.570, rx: 0.058, rz: 0.056, zOffset: -0.002, mat: 0, weights: [BONE_IDX.SPINE, 0.62, BONE_IDX.HEAD, 0.38] },
    { pos: 0.614, rx: 0.051, rz: 0.052, zOffset: 0.001, mat: 0, weights: [BONE_IDX.SPINE, 0.25, BONE_IDX.HEAD, 0.75] },
    { pos: 0.652, rx: 0.050, rz: 0.054, zOffset: 0.003, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
  ],
  headRings: [
    // 颈部平滑嵌入底环（消除下巴下方折痕暗带）
    { pos: -0.012, rx: 0.049, rz: 0.053, zOffset: -0.003, mat: 0, weights: [BONE_IDX.HEAD, 0.82, BONE_IDX.SPINE, 0.18] },
    { pos: 0.008, rx: 0.048, rz: 0.060, zOffset: 0.010, jawShape: 0.16, mat: 0, weights: [BONE_IDX.HEAD, 0.94, BONE_IDX.SPINE, 0.06] },
    // 下颌底/下巴尖（自然前伸 +Z，硬朗写实下颌线）
    { pos: 0.026, rx: 0.052, rz: 0.070, zOffset: 0.019, jawShape: 0.26, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    // 下颌角与口部平面
    { pos: 0.052, rx: 0.064, rz: 0.084, zOffset: 0.014, jawShape: 0.24, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    // 颧骨与鼻底
    { pos: 0.094, rx: 0.074, rz: 0.094, zOffset: 0.006, jawShape: 0.10, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    // 眼眶与眉弓（微前凸形成写实深邃轮廓）
    { pos: 0.132, rx: 0.076, rz: 0.098, zOffset: 0.000, browRidge: 0.12, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    // 额头与后脑枕骨最饱满处（轻微后移）
    { pos: 0.168, rx: 0.077, rz: 0.098, zOffset: -0.008, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    // 颅顶弧面收拢
    { pos: 0.204, rx: 0.064, rz: 0.082, zOffset: -0.010, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.226, rx: 0.036, rz: 0.048, zOffset: -0.008, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.236, rx: 0.006, rz: 0.008, zOffset: -0.006, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
  ],
  armRings: [
    // 三角肌圆润穹顶（向内平滑收进斜方肌与肩峰，彻底消除平顶衣架感！）
    { pos: 0.044, rx: 0.014, rz: 0.018, xOffset: -0.028, mat: 0, weights: [BONE_IDX.SPINE, 0.86, BONE_IDX.L_UPPER_ARM, 0.14] },
    { pos: 0.028, rx: 0.036, rz: 0.041, xOffset: -0.014, mat: 0, weights: [BONE_IDX.SPINE, 0.56, BONE_IDX.L_UPPER_ARM, 0.44] },
    { pos: 0.002, rx: 0.049, rz: 0.053, xOffset: -0.002, mat: 0, weights: [BONE_IDX.SPINE, 0.24, BONE_IDX.L_UPPER_ARM, 0.76] },
    // 三角肌外缘最饱满处
    { pos: -0.042, rx: 0.049, rz: 0.052, xOffset: 0.003, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.94, BONE_IDX.SPINE, 0.06] },
    // 肱二头肌/肱三头肌中段
    { pos: -0.145, rx: 0.044, rz: 0.048, zOffset: -0.002, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 1, BONE_IDX.L_FOREARM, 0] },
    // 肘关节过渡三环（平滑屈肘，零折痕/零球形接缝）
    { pos: -0.244, rx: 0.039, rz: 0.041, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.82, BONE_IDX.L_FOREARM, 0.18] },
    { pos: -0.282, rx: 0.038, rz: 0.040, zOffset: -0.004, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.50, BONE_IDX.L_FOREARM, 0.50] },
    { pos: -0.320, rx: 0.042, rz: 0.044, zOffset: 0.002, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.16, BONE_IDX.L_FOREARM, 0.84] },
    // 前臂肌肉饱满段 → 渐细手腕（与手掌根部重叠 1.2cm，消除手腕暗缝）
    { pos: -0.415, rx: 0.034, rz: 0.037, mat: 0, weights: [BONE_IDX.L_FOREARM, 1, BONE_IDX.L_UPPER_ARM, 0] },
    { pos: -0.524, rx: 0.025, rz: 0.032, mat: 0, weights: [BONE_IDX.L_FOREARM, 1, BONE_IDX.L_UPPER_ARM, 0] },
    { pos: -0.548, rx: 0.023, rz: 0.032, mat: 0, weights: [BONE_IDX.L_FOREARM, 1, BONE_IDX.L_UPPER_ARM, 0] },
  ],
  legRings: [
    // 髋部嵌入骨盆（白色平角裤上段，平滑融合骨盆权重）
    { pos: 0.042, rx: 0.072, rz: 0.080, xOffset: -0.008, fabricLift: 0.002, mat: 1, weights: [BONE_IDX.PELVIS, 0.78, BONE_IDX.L_THIGH, 0.22] },
    { pos: -0.015, rx: 0.076, rz: 0.086, zOffset: -0.006, fabricLift: 0.002, mat: 1, weights: [BONE_IDX.PELVIS, 0.42, BONE_IDX.L_THIGH, 0.58] },
    // 平角裤裤脚卷边下沿（大腿上 1/3，带 seamBreak 锐利布料折边与 3mm 贴肤压线）
    { pos: -0.115, rx: 0.073, rz: 0.081, zOffset: 0.002, fabricLift: 0.0032, mat: 1, weights: [BONE_IDX.L_THIGH, 0.94, BONE_IDX.PELVIS, 0.06] },
    { pos: -0.145, rx: 0.072, rz: 0.079, zOffset: 0.002, fabricLift: 0.0038, seamBreak: true, mat: 2, weights: [BONE_IDX.L_THIGH, 1, BONE_IDX.PELVIS, 0] },
    { pos: -0.153, rx: 0.071, rz: 0.078, zOffset: 0.002, fabricLift: 0.0038, seamBreak: true, mat: 2, weights: [BONE_IDX.L_THIGH, 1, BONE_IDX.PELVIS, 0] },
    // 裤脚收进皮肤（锐利折角，立体衣服厚度质感）
    { pos: -0.155, rx: 0.069, rz: 0.076, zOffset: 0.003, seamBreak: true, mat: 0, weights: [BONE_IDX.L_THIGH, 1, BONE_IDX.L_SHIN, 0] },
    // 股四头肌中下段（有力写实大腿线条）
    { pos: -0.280, rx: 0.062, rz: 0.069, zOffset: 0.004, mat: 0, weights: [BONE_IDX.L_THIGH, 1, BONE_IDX.L_SHIN, 0] },
    // 膝关节三环平滑蒙皮（屈膝 90° 上楼梯圆润不断层）
    { pos: -0.388, rx: 0.054, rz: 0.059, zOffset: 0.004, mat: 0, weights: [BONE_IDX.L_THIGH, 0.84, BONE_IDX.L_SHIN, 0.16] },
    { pos: -0.430, rx: 0.052, rz: 0.058, zOffset: 0.006, mat: 0, weights: [BONE_IDX.L_THIGH, 0.50, BONE_IDX.L_SHIN, 0.50] },
    { pos: -0.474, rx: 0.052, rz: 0.057, zOffset: -0.002, mat: 0, weights: [BONE_IDX.L_THIGH, 0.16, BONE_IDX.L_SHIN, 0.84] },
    // 腓肠肌（小腿肚饱满并略向后偏移 -Z，彻底告别竹竿腿）
    { pos: -0.562, rx: 0.056, rz: 0.063, zOffset: -0.011, mat: 0, weights: [BONE_IDX.L_SHIN, 1, BONE_IDX.L_FOOT, 0] },
    { pos: -0.665, rx: 0.044, rz: 0.050, zOffset: -0.007, mat: 0, weights: [BONE_IDX.L_SHIN, 1, BONE_IDX.L_FOOT, 0] },
    // 跟腱与脚踝（向下平滑深入脚掌内 2.4cm，消除脚踝缝隙与浅色细环）
    { pos: -0.752, rx: 0.036, rz: 0.043, zOffset: -0.004, mat: 0, weights: [BONE_IDX.L_SHIN, 0.82, BONE_IDX.L_FOOT, 0.18] },
    { pos: -0.794, rx: 0.035, rz: 0.042, zOffset: -0.002, mat: 0, weights: [BONE_IDX.L_SHIN, 0.42, BONE_IDX.L_FOOT, 0.58] },
    { pos: -0.818, rx: 0.034, rz: 0.041, zOffset: 0.0, mat: 3, weights: [BONE_IDX.L_FOOT, 1, BONE_IDX.L_SHIN, 0] },
  ],
};

/**
 * 女性写实 FPS 素体（矫健运动比例）：
 * - 窄柔和肩线（SHOULDER_X = ±0.144m），清晰收腰，自然髋臀比例（HIP_X = ±0.084m）
 * - 饱满匀称大腿与小腿线条，两腿间距自然协调
 * - 白色贴身运动小背心 + 白色运动三角裤直接融入蒙皮网格，绝不穿模
 */
export const FEMALE_ANATOMY: GenderAnatomySpec = {
  gender: 'female',
  shoulderX: 0.142,
  shoulderY: 0.478,
  hipX: 0.084,
  headPivotY: 0.602,
  upperArmLen: 0.270,
  forearmLen: 0.242,
  handScale: [0.88, 0.90, 0.88],
  footSize: [0.078, 0.064, 0.218],
  hasTankStraps: true,
  torsoRings: [
    // 白色三角裤底裆与饱满臀髋（带自然高叉弧线 sideLift）
    { pos: -0.092, rx: 0.038, rz: 0.052, zOffset: -0.006, mat: 1, weights: [BONE_IDX.PELVIS, 1, BONE_IDX.SPINE, 0] },
    { pos: -0.060, rx: 0.126, rz: 0.095, zOffset: -0.012, gluteShape: 0.20, sideLift: 0.036, fabricLift: 0.0028, mat: 1, weights: [BONE_IDX.PELVIS, 1, BONE_IDX.SPINE, 0] },
    { pos: -0.006, rx: 0.160, rz: 0.110, zOffset: -0.014, gluteShape: 0.24, sideLift: 0.022, fabricLift: 0.0028, mat: 1, weights: [BONE_IDX.PELVIS, 0.94, BONE_IDX.SPINE, 0.06] },
    { pos: 0.042, rx: 0.150, rz: 0.100, zOffset: -0.006, gluteShape: 0.10, fabricLift: 0.0028, seamBreak: true, mat: 2, weights: [BONE_IDX.PELVIS, 0.84, BONE_IDX.SPINE, 0.16] },
    // 三角裤松紧腰边（锐利布料折边）
    { pos: 0.066, rx: 0.136, rz: 0.093, zOffset: 0.000, fabricLift: 0.0042, seamBreak: true, mat: 2, weights: [BONE_IDX.PELVIS, 0.70, BONE_IDX.SPINE, 0.30] },
    // 露腰皮肤段（清晰收腰曲线，重心垂线微前移）
    { pos: 0.069, rx: 0.132, rz: 0.090, zOffset: 0.002, spineGroove: 0.08, seamBreak: true, mat: 0, weights: [BONE_IDX.PELVIS, 0.64, BONE_IDX.SPINE, 0.36] },
    { pos: 0.136, rx: 0.114, rz: 0.085, zOffset: 0.009, spineGroove: 0.12, mat: 0, weights: [BONE_IDX.PELVIS, 0.30, BONE_IDX.SPINE, 0.70] },
    { pos: 0.184, rx: 0.116, rz: 0.088, zOffset: 0.009, spineGroove: 0.12, seamBreak: true, mat: 0, weights: [BONE_IDX.PELVIS, 0.12, BONE_IDX.SPINE, 0.88] },
    // 白色运动小背心松紧下摆（锐利折边 + 3.5mm 立体织物厚度）
    { pos: 0.187, rx: 0.120, rz: 0.091, zOffset: 0.009, fabricLift: 0.0038, seamBreak: true, mat: 2, weights: [BONE_IDX.PELVIS, 0.10, BONE_IDX.SPINE, 0.90] },
    { pos: 0.214, rx: 0.126, rz: 0.094, zOffset: 0.010, fabricLift: 0.0035, seamBreak: true, mat: 1, weights: [BONE_IDX.SPINE, 0.96, BONE_IDX.PELVIS, 0.04] },
    { pos: 0.252, rx: 0.134, rz: 0.099, zOffset: 0.010, bustAmount: 0.014, spineGroove: 0.11, fabricLift: 0.003, mat: 1, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    // 胸围自然曲线段（白色小背心包裹）
    { pos: 0.316, rx: 0.145, rz: 0.106, zOffset: 0.013, bustAmount: 0.036, spineGroove: 0.11, fabricLift: 0.003, mat: 1, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    // U 形前领口 + 运动工字后背剪裁曲线（告别直筒平切领口，自然衔接双侧肩带！）
    { pos: 0.390, rx: 0.145, rz: 0.101, zOffset: 0.010, bustAmount: 0.016, frontDip: 0.044, backDip: 0.038, spineGroove: 0.10, fabricLift: 0.003, seamBreak: true, mat: 2, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    { pos: 0.404, rx: 0.144, rz: 0.096, zOffset: 0.006, frontDip: 0.044, backDip: 0.038, fabricLift: 0.0035, seamBreak: true, mat: 2, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    // 锁骨与柔和窄肩皮肤段（与 U 形领口精准对齐）
    { pos: 0.407, rx: 0.141, rz: 0.092, zOffset: 0.005, frontDip: 0.042, backDip: 0.036, spineGroove: 0.07, seamBreak: true, mat: 0, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0] },
    { pos: 0.474, rx: 0.144, rz: 0.084, zOffset: 0.001, spineGroove: 0.05, mat: 0, weights: [BONE_IDX.SPINE, 0.96, BONE_IDX.HEAD, 0.04] },
    { pos: 0.522, rx: 0.098, rz: 0.064, zOffset: -0.003, mat: 0, weights: [BONE_IDX.SPINE, 0.84, BONE_IDX.HEAD, 0.16] },
    // 纤细颈部
    { pos: 0.556, rx: 0.048, rz: 0.048, zOffset: -0.002, mat: 0, weights: [BONE_IDX.SPINE, 0.60, BONE_IDX.HEAD, 0.40] },
    { pos: 0.598, rx: 0.042, rz: 0.044, zOffset: 0.001, mat: 0, weights: [BONE_IDX.SPINE, 0.24, BONE_IDX.HEAD, 0.76] },
    { pos: 0.634, rx: 0.042, rz: 0.046, zOffset: 0.003, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
  ],
  headRings: [
    { pos: -0.012, rx: 0.042, rz: 0.046, zOffset: -0.003, mat: 0, weights: [BONE_IDX.HEAD, 0.82, BONE_IDX.SPINE, 0.18] },
    { pos: 0.007, rx: 0.041, rz: 0.053, zOffset: 0.009, jawShape: 0.18, mat: 0, weights: [BONE_IDX.HEAD, 0.94, BONE_IDX.SPINE, 0.06] },
    { pos: 0.024, rx: 0.044, rz: 0.063, zOffset: 0.018, jawShape: 0.30, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.048, rx: 0.057, rz: 0.078, zOffset: 0.013, jawShape: 0.22, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.088, rx: 0.069, rz: 0.088, zOffset: 0.006, jawShape: 0.08, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.126, rx: 0.072, rz: 0.092, zOffset: 0.000, browRidge: 0.05, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.160, rx: 0.073, rz: 0.092, zOffset: -0.007, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.194, rx: 0.060, rz: 0.077, zOffset: -0.009, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.214, rx: 0.034, rz: 0.044, zOffset: -0.007, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
    { pos: 0.224, rx: 0.006, rz: 0.007, zOffset: -0.005, mat: 0, weights: [BONE_IDX.HEAD, 1, BONE_IDX.SPINE, 0] },
  ],
  armRings: [
    { pos: 0.036, rx: 0.012, rz: 0.015, xOffset: -0.024, mat: 0, weights: [BONE_IDX.SPINE, 0.86, BONE_IDX.L_UPPER_ARM, 0.14] },
    { pos: 0.022, rx: 0.029, rz: 0.033, xOffset: -0.012, mat: 0, weights: [BONE_IDX.SPINE, 0.56, BONE_IDX.L_UPPER_ARM, 0.44] },
    { pos: 0.000, rx: 0.039, rz: 0.042, xOffset: -0.002, mat: 0, weights: [BONE_IDX.SPINE, 0.24, BONE_IDX.L_UPPER_ARM, 0.76] },
    { pos: -0.036, rx: 0.039, rz: 0.042, xOffset: 0.002, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.94, BONE_IDX.SPINE, 0.06] },
    { pos: -0.138, rx: 0.035, rz: 0.038, zOffset: -0.002, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 1, BONE_IDX.L_FOREARM, 0] },
    { pos: -0.234, rx: 0.032, rz: 0.034, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.82, BONE_IDX.L_FOREARM, 0.18] },
    { pos: -0.270, rx: 0.031, rz: 0.033, zOffset: -0.003, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.50, BONE_IDX.L_FOREARM, 0.50] },
    { pos: -0.308, rx: 0.033, rz: 0.035, zOffset: 0.001, mat: 0, weights: [BONE_IDX.L_UPPER_ARM, 0.16, BONE_IDX.L_FOREARM, 0.84] },
    { pos: -0.398, rx: 0.028, rz: 0.030, mat: 0, weights: [BONE_IDX.L_FOREARM, 1, BONE_IDX.L_UPPER_ARM, 0] },
    { pos: -0.500, rx: 0.022, rz: 0.027, mat: 0, weights: [BONE_IDX.L_FOREARM, 1, BONE_IDX.L_UPPER_ARM, 0] },
    { pos: -0.522, rx: 0.020, rz: 0.027, mat: 0, weights: [BONE_IDX.L_FOREARM, 1, BONE_IDX.L_UPPER_ARM, 0] },
  ],
  legRings: [
    // 髋部自然嵌入骨盆（女性三角裤在高胯处收口，大腿全裸）
    { pos: 0.042, rx: 0.070, rz: 0.078, xOffset: -0.008, mat: 1, weights: [BONE_IDX.PELVIS, 0.78, BONE_IDX.L_THIGH, 0.22] },
    { pos: -0.006, rx: 0.074, rz: 0.083, zOffset: -0.006, mat: 0, weights: [BONE_IDX.PELVIS, 0.44, BONE_IDX.L_THIGH, 0.56] },
    { pos: -0.105, rx: 0.071, rz: 0.078, zOffset: 0.002, mat: 0, weights: [BONE_IDX.L_THIGH, 0.94, BONE_IDX.PELVIS, 0.06] },
    { pos: -0.265, rx: 0.058, rz: 0.064, zOffset: 0.004, mat: 0, weights: [BONE_IDX.L_THIGH, 1, BONE_IDX.L_SHIN, 0] },
    { pos: -0.388, rx: 0.049, rz: 0.054, zOffset: 0.004, mat: 0, weights: [BONE_IDX.L_THIGH, 0.84, BONE_IDX.L_SHIN, 0.16] },
    { pos: -0.430, rx: 0.047, rz: 0.052, zOffset: 0.005, mat: 0, weights: [BONE_IDX.L_THIGH, 0.50, BONE_IDX.L_SHIN, 0.50] },
    { pos: -0.474, rx: 0.047, rz: 0.052, zOffset: -0.002, mat: 0, weights: [BONE_IDX.L_THIGH, 0.16, BONE_IDX.L_SHIN, 0.84] },
    { pos: -0.562, rx: 0.051, rz: 0.057, zOffset: -0.010, mat: 0, weights: [BONE_IDX.L_SHIN, 1, BONE_IDX.L_FOOT, 0] },
    { pos: -0.668, rx: 0.039, rz: 0.045, zOffset: -0.006, mat: 0, weights: [BONE_IDX.L_SHIN, 1, BONE_IDX.L_FOOT, 0] },
    { pos: -0.752, rx: 0.032, rz: 0.038, zOffset: -0.003, mat: 0, weights: [BONE_IDX.L_SHIN, 0.82, BONE_IDX.L_FOOT, 0.18] },
    { pos: -0.794, rx: 0.031, rz: 0.037, zOffset: -0.002, mat: 0, weights: [BONE_IDX.L_SHIN, 0.42, BONE_IDX.L_FOOT, 0.58] },
    { pos: -0.818, rx: 0.030, rz: 0.036, zOffset: 0.0, mat: 3, weights: [BONE_IDX.L_FOOT, 1, BONE_IDX.L_SHIN, 0] },
  ],
};
