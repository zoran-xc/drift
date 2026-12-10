import * as THREE from 'three';
import {
  ANKLE_HEIGHT,
  BASE_POSE_Y,
  BONE_IDX,
  LOWER_LEG_LEN,
  UPPER_LEG_LEN,
  type CrossSectionRing,
  type GenderAnatomySpec,
  type MatSlot,
} from './humanoid-anatomy.js';

/**
 * 浮木 (Drift) — 自研参数化 SkinnedMesh 连续蒙皮构建引擎
 *
 * 将解剖学截面环（躯干+骨盆+颈部、头部、双臂+手掌、双腿+脚掌）自动放样并合并为单个
 * 多材质分组 THREE.SkinnedMesh（单角色 1 Draw Call），并自动分配跨关节平滑骨骼权重：
 * - 零外部第三方模型依赖，零关节球缝隙，零衣物穿模
 * - 完全复用现有 PlayerAnimRig 枢轴与动画系统，无需修改任何动画逻辑
 */

interface SkinnedMeshAccumulator {
  positions: number[];
  skinIndices: number[];
  skinWeights: number[];
  /** 每个材质槽（0=皮肤, 1=内衣白, 2=腰边/描边, 3=脚部/袜底）独立索引数组 */
  indicesByMat: [number[], number[], number[], number[]];
}

function createAccumulator(): SkinnedMeshAccumulator {
  return {
    positions: [],
    skinIndices: [],
    skinWeights: [],
    indicesByMat: [[], [], [], []],
  };
}

function pushVertex(
  acc: SkinnedMeshAccumulator,
  x: number,
  y: number,
  z: number,
  b0: number,
  w0: number,
  b1: number,
  w1: number,
): number {
  const idx = acc.positions.length / 3;
  acc.positions.push(x, y, z);
  const sum = w0 + w1 || 1;
  acc.skinIndices.push(b0, b1, 0, 0);
  acc.skinWeights.push(w0 / sum, w1 / sum, 0, 0);
  return idx;
}

/** 镜像骨骼索引（将左肢体规格映射为右肢体骨骼索引） */
function mirrorBoneIndex(boneIdx: number, isRight: boolean): number {
  if (!isRight) return boneIdx;
  if (boneIdx === BONE_IDX.L_UPPER_ARM) return BONE_IDX.R_UPPER_ARM;
  if (boneIdx === BONE_IDX.L_FOREARM) return BONE_IDX.R_FOREARM;
  if (boneIdx === BONE_IDX.L_THIGH) return BONE_IDX.R_THIGH;
  if (boneIdx === BONE_IDX.L_SHIN) return BONE_IDX.R_SHIN;
  if (boneIdx === BONE_IDX.L_FOOT) return BONE_IDX.R_FOOT;
  return boneIdx;
}

/**
 * 放样一段由若干 CrossSectionRing 组成的连续解剖学曲面，并自动写入跨关节平滑权重。
 * 所有顶点直接写入角色根节点（脚底 y = 0）的 Bind-Pose 世界空间。
 */
function addLoftedPart(
  acc: SkinnedMeshAccumulator,
  rings: readonly CrossSectionRing[],
  radialSegments: number,
  originX: number,
  originY: number,
  originZ: number,
  sideSign: 1 | -1 = 1,
  isRightMirrored = false,
  capStart = true,
  capEnd = true,
): void {
  if (rings.length < 2) return;
  const ascending = rings[rings.length - 1]!.pos > rings[0]!.pos;
  const ringStartIndices: number[] = [];
  /** 若某环开启 seamBreak，则在同一坐标再压入一圈独立顶点用于下一段连面，实现锐利布料边缘法线 */
  const ringExitIndices: number[] = [];

  const emitRingVertices = (ring: CrossSectionRing): number => {
    const startIdx = acc.positions.length / 3;
    const lift = ring.fabricLift ?? 0;
    const rx = ring.rx + lift;
    const rz = ring.rz + lift;
    const cx = originX + (ring.xOffset ?? 0) * sideSign;
    const baseCy = originY + ring.pos;
    const cz = originZ + (ring.zOffset ?? 0);

    const b0 = mirrorBoneIndex(ring.weights[0], isRightMirrored);
    const w0 = ring.weights[1];
    const b1 = mirrorBoneIndex(ring.weights[2], isRightMirrored);
    const w1 = ring.weights[3];

    for (let j = 0; j < radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      let x = cosT * rx;
      let z = sinT * rz;
      let y = baseCy;

      // 衣服剪裁曲线：U 形前领口、工字背挖空、高叉裤脚曲线
      if (ring.frontDip && sinT > 0) {
        const frontCenter = Math.pow(sinT, 1.4) * Math.exp(-Math.pow(cosT / 0.56, 2));
        y -= ring.frontDip * frontCenter;
      }
      if (ring.backDip && sinT < 0) {
        const backCenter = Math.pow(-sinT, 1.4) * Math.exp(-Math.pow(cosT / 0.56, 2));
        y -= ring.backDip * backCenter;
      }
      if (ring.sideLift) {
        const sideMask = Math.pow(Math.abs(cosT), 1.6);
        y += ring.sideLift * sideMask;
      }

      // 1. 男性胸大肌双峰 + 胸骨正中微收
      if (ring.pecShape && sinT > 0.05) {
        const frontMask = Math.pow(sinT, 1.4);
        const sideBell = Math.sin(Math.min(1, Math.abs(cosT) * 1.45) * Math.PI);
        const sternumDip = Math.exp(-Math.pow(cosT / 0.22, 2));
        z += frontMask * ring.pecShape * (0.048 * sideBell - 0.022 * sternumDip);
      }

      // 2. 女性自然胸廓前隆（平滑双峰，包裹在白色小背心内，无突兀球体拼接）
      if (ring.bustAmount && sinT > 0.1) {
        const frontMask = Math.pow(sinT, 1.5);
        const peakDist = Math.abs(Math.abs(cosT) - 0.42);
        const cupBell = Math.exp(-Math.pow(peakDist / 0.34, 2));
        z += frontMask * ring.bustAmount * cupBell;
      }

      // 3. 背部脊柱沟
      if (ring.spineGroove && sinT < -0.25) {
        const backMask = Math.pow(-sinT, 1.6);
        const groove = Math.exp(-Math.pow(cosT / 0.24, 2));
        z += backMask * ring.spineGroove * 0.062 * groove; // 向 +Z 内收
      }

      // 4. 臀部自然弧度与中缝
      if (ring.gluteShape && sinT < -0.1) {
        const backMask = Math.pow(-sinT, 1.3);
        const gluteBell = Math.exp(-Math.pow((Math.abs(cosT) - 0.46) / 0.34, 2));
        const cleft = Math.exp(-Math.pow(cosT / 0.16, 2));
        z -= backMask * ring.gluteShape * (0.062 * gluteBell - 0.036 * cleft);
      }

      // 5. 头部下颌/下巴收尖与下颌角塑形
      if (ring.jawShape && sinT > 0) {
        const chinFront = Math.pow(sinT, 1.8);
        x *= 1 - ring.jawShape * 0.32 * chinFront;
        z += ring.jawShape * 0.022 * Math.exp(-Math.pow(cosT / 0.45, 2)) * chinFront;
      }

      // 6. 眉弓微凸
      if (ring.browRidge && sinT > 0.35) {
        const browMask = Math.pow(sinT, 2.2) * Math.exp(-Math.pow(cosT / 0.72, 2));
        z += ring.browRidge * 0.042 * browMask;
      }

      pushVertex(acc, cx + x, y, cz + z, b0, w0, b1, w1);
    }
    return startIdx;
  };

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r]!;
    const enterStart = emitRingVertices(ring);
    ringStartIndices.push(enterStart);
    // 衣物边缘硬折线：为下一段连面独立分配一圈顶点，防止布料与皮肤法线糊在一起
    if (ring.seamBreak && r > 0 && r < rings.length - 1) {
      ringExitIndices.push(emitRingVertices(ring));
    } else {
      ringExitIndices.push(enterStart);
    }
  }

  // 连面（严格外法线绕序）
  for (let r = 0; r < rings.length - 1; r++) {
    const row0 = ringExitIndices[r]!;
    const row1 = ringStartIndices[r + 1]!;
    const matIdx: MatSlot = rings[r]!.mat;
    const target = acc.indicesByMat[matIdx];

    for (let j = 0; j < radialSegments; j++) {
      const nextJ = (j + 1) % radialSegments;
      const a = row0 + j;
      const b = row0 + nextJ;
      const c = row1 + j;
      const d = row1 + nextJ;
      if (ascending) {
        target.push(a, c, b, b, c, d);
      } else {
        target.push(a, b, c, b, d, c);
      }
    }
  }

  // 首尾封口
  if (capStart) {
    const first = rings[0]!;
    const b0 = mirrorBoneIndex(first.weights[0], isRightMirrored);
    const b1 = mirrorBoneIndex(first.weights[2], isRightMirrored);
    const center = pushVertex(
      acc,
      originX + (first.xOffset ?? 0) * sideSign,
      originY + first.pos,
      originZ + (first.zOffset ?? 0),
      b0,
      first.weights[1],
      b1,
      first.weights[3],
    );
    const row0 = ringStartIndices[0]!;
    const target = acc.indicesByMat[first.mat];
    for (let j = 0; j < radialSegments; j++) {
      const nextJ = (j + 1) % radialSegments;
      if (ascending) {
        target.push(center, row0 + j, row0 + nextJ);
      } else {
        target.push(center, row0 + nextJ, row0 + j);
      }
    }
  }

  if (capEnd) {
    const last = rings[rings.length - 1]!;
    const b0 = mirrorBoneIndex(last.weights[0], isRightMirrored);
    const b1 = mirrorBoneIndex(last.weights[2], isRightMirrored);
    const center = pushVertex(
      acc,
      originX + (last.xOffset ?? 0) * sideSign,
      originY + last.pos,
      originZ + (last.zOffset ?? 0),
      b0,
      last.weights[1],
      b1,
      last.weights[3],
    );
    const rowLast = ringStartIndices[rings.length - 1]!;
    const target = acc.indicesByMat[last.mat];
    for (let j = 0; j < radialSegments; j++) {
      const nextJ = (j + 1) % radialSegments;
      if (ascending) {
        target.push(center, rowLast + nextJ, rowLast + j);
      } else {
        target.push(center, rowLast + j, rowLast + nextJ);
      }
    }
  }
}

/**
 * 将一个标准 THREE.BufferGeometry 静态网格直接烤进 SkinnedMesh（绑定到单一骨骼，0 额外 Draw Call）
 */
function appendRigidPartToSkinned(
  acc: SkinnedMeshAccumulator,
  geom: THREE.BufferGeometry,
  matSlot: MatSlot,
  boneIndex: number,
  tx: number,
  ty: number,
  tz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): void {
  const posAttr = geom.getAttribute('position');
  if (!posAttr) return;

  const mat = new THREE.Matrix4().compose(
    new THREE.Vector3(tx, ty, tz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
  const v = new THREE.Vector3();
  const baseIdx = acc.positions.length / 3;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mat);
    pushVertex(acc, v.x, v.y, v.z, boneIndex, 1, 0, 0);
  }

  const target = acc.indicesByMat[matSlot];
  const index = geom.getIndex();
  if (index) {
    for (let i = 0; i < index.count; i++) {
      target.push(baseIdx + index.getX(i));
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      target.push(baseIdx + i);
    }
  }
  geom.dispose();
}

/**
 * 构建写实轮廓脚部（后跟 + 足弓 + 前掌微收，平底精确贴合 y = 0 便于阶梯 IK 贴地）
 */
function addSculptedFoot(
  acc: SkinnedMeshAccumulator,
  hipX: number,
  sideSign: 1 | -1,
  footSize: readonly [number, number, number],
  boneIndex: number,
): void {
  const [fw, fh, fl] = footSize;
  const cx = sideSign * hipX;

  // 沿前后 Z 轴构建 5 个横截面环：重心垂线校准（踝关节落在足弓后 1/3 处，前掌稳健承重）
  const zStops = [
    { z: -fl * 0.27, hw: fw * 0.38, top: fh * 0.72, bot: 0.004 },
    { z: -fl * 0.02, hw: fw * 0.45, top: fh * 1.02, bot: 0.0 },
    { z: fl * 0.26, hw: fw * 0.49, top: fh * 0.76, bot: 0.0 },
    { z: fl * 0.54, hw: fw * 0.48, top: fh * 0.48, bot: 0.0 },
    { z: fl * 0.72, hw: fw * 0.32, top: fh * 0.28, bot: 0.004 },
  ];

  const profileSegs = 12;
  const rowStarts: number[] = [];

  for (const s of zStops) {
    rowStarts.push(acc.positions.length / 3);
    const midY = (s.top + s.bot) * 0.5;
    const halfH = Math.max(0.004, (s.top - s.bot) * 0.5);
    for (let j = 0; j < profileSegs; j++) {
      const a = (j / profileSegs) * Math.PI * 2;
      const lx = Math.cos(a) * s.hw;
      // 脚底压平确保踩在楼梯踏面时 100% 稳固贴合
      const sinA = Math.sin(a);
      const ly = sinA < 0 ? s.bot + (1 + sinA) * halfH * 0.22 : midY + sinA * halfH;
      pushVertex(acc, cx + lx, ly, s.z, boneIndex, 1, 0, 0);
    }
  }

  const target = acc.indicesByMat[3];
  for (let r = 0; r < zStops.length - 1; r++) {
    const r0 = rowStarts[r]!;
    const r1 = rowStarts[r + 1]!;
    for (let j = 0; j < profileSegs; j++) {
      const nj = (j + 1) % profileSegs;
      // z 递增 (+Z)，外法线检查：dAngle × dZ 指向外
      target.push(r0 + j, r0 + nj, r1 + j, r0 + nj, r1 + nj, r1 + j);
    }
  }

  // 前后封口
  const backCenter = pushVertex(acc, cx, fh * 0.38, zStops[0]!.z - 0.006, boneIndex, 1, 0, 0);
  const frontCenter = pushVertex(acc, cx, fh * 0.16, zStops[zStops.length - 1]!.z + 0.008, boneIndex, 1, 0, 0);
  const rStart = rowStarts[0]!;
  const rEnd = rowStarts[rowStarts.length - 1]!;
  for (let j = 0; j < profileSegs; j++) {
    const nj = (j + 1) % profileSegs;
    target.push(backCenter, rStart + nj, rStart + j);
    target.push(frontCenter, rEnd + j, rEnd + nj);
  }
}

/**
 * 构建写实手掌与大拇指（掌心朝内、拇指朝前 +Z，方便观察手臂六向姿态且告别方盒手）
 */
function addSculptedHand(
  acc: SkinnedMeshAccumulator,
  shoulderX: number,
  wristY: number,
  sideSign: 1 | -1,
  handScale: readonly [number, number, number],
  boneIndex: number,
): void {
  const [sx, sy, sz] = handScale;
  const cx = sideSign * shoulderX;

  // 掌心 + 四指一体化渐收截面（向上多重叠 1.6cm 埋入前臂手腕，彻底消除腕部暗缝）
  const palmRings: CrossSectionRing[] = [
    { pos: 0.016, rx: 0.023 * sx, rz: 0.030 * sz, mat: 0, weights: [boneIndex, 1, 0, 0] },
    { pos: -0.004, rx: 0.022 * sx, rz: 0.032 * sz, mat: 0, weights: [boneIndex, 1, 0, 0] },
    { pos: -0.044 * sy, rx: 0.019 * sx, rz: 0.041 * sz, zOffset: 0.006 * sz, mat: 0, weights: [boneIndex, 1, 0, 0] },
    { pos: -0.088 * sy, rx: 0.016 * sx, rz: 0.039 * sz, zOffset: 0.008 * sz, mat: 0, weights: [boneIndex, 1, 0, 0] },
    // 自然微曲指尖段
    { pos: -0.132 * sy, rx: 0.012 * sx, rz: 0.031 * sz, xOffset: -0.006 * sx, zOffset: 0.009 * sz, mat: 0, weights: [boneIndex, 1, 0, 0] },
    { pos: -0.158 * sy, rx: 0.007 * sx, rz: 0.018 * sz, xOffset: -0.010 * sx, zOffset: 0.007 * sz, mat: 0, weights: [boneIndex, 1, 0, 0] },
  ];
  addLoftedPart(acc, palmRings, 12, cx, wristY, 0, sideSign, false, true, true);

  // 自然朝前微斜的大拇指
  appendRigidPartToSkinned(
    acc,
    new THREE.CapsuleGeometry(0.0095 * sx, 0.036 * sy, 5, 8),
    0,
    boneIndex,
    cx - sideSign * 0.012 * sx,
    wristY - 0.054 * sy,
    0.042 * sz,
    0.46,
    0,
    -sideSign * 0.18,
  );
}

/**
 * 根据解剖学规格构建完整的单 Draw-Call 连续蒙皮角色（SkinnedMesh）
 */
export function buildAnatomicalSkinnedGeometry(spec: GenderAnatomySpec, firstPerson = false): THREE.BufferGeometry {
  const acc = createAccumulator();

  if (firstPerson) {
    const chest = spec.torsoRings.filter((ring) => ring.pos <= 0.42);
    const upper = chest[chest.length - 1]!;
    // Round off the chest below the collarbones so the eye cannot see into the body.
    for (const [pos, width, depth] of [[0.433, 0.78, 0.72], [0.446, 0.42, 0.40]] as const) {
      chest.push({
        pos, rx: upper.rx * width, rz: upper.rz * depth, zOffset: upper.zOffset,
        mat: upper.mat, weights: [BONE_IDX.SPINE, 1, BONE_IDX.PELVIS, 0],
      });
    }
    addLoftedPart(acc, chest, 24, 0, BASE_POSE_Y, 0);
  } else {
    addLoftedPart(acc, spec.torsoRings, 24, 0, BASE_POSE_Y, 0);
  }

  if (!firstPerson) {
    // 2. 解剖学写实头部（颅顶 + 眉弓 + 颧骨 + 下颌线）
    const headBaseY = BASE_POSE_Y + spec.headPivotY;
    addLoftedPart(acc, spec.headRings, 24, 0, headBaseY, 0, 1, false, true, true);

    // 2b. 极简写实鼻梁与双耳轮廓（与头骨同材质，赋予 360° 清晰写实剪影与朝向识别）
    const noseScale = spec.gender === 'female' ? 0.86 : 1.0;
    appendRigidPartToSkinned(
      acc,
      new THREE.ConeGeometry(0.012 * noseScale, 0.034 * noseScale, 6),
      0,
      BONE_IDX.HEAD,
      0,
      headBaseY + 0.098,
      0.094 * noseScale,
      Math.PI * 0.42,
      0,
      0,
      0.85,
      1.0,
      0.72,
    );
    for (const side of [1, -1] as const) {
      appendRigidPartToSkinned(
        acc,
        new THREE.CapsuleGeometry(0.008, 0.026, 4, 8),
        0,
        BONE_IDX.HEAD,
        side * (spec.gender === 'female' ? 0.072 : 0.077),
        headBaseY + 0.104,
        -0.006,
        -0.14,
        0,
        side * 0.12,
        0.55,
        1.0,
        0.85,
      );
    }
  }

  // 2c. 女性白色小背心贴身肩带（从 U 形前领肩峰自然过渡至工字后背，直接烤进 SPINE 骨骼，0 穿模）
  if (!firstPerson && spec.hasTankStraps) {
    for (const side of [1, -1] as const) {
      const strap = new THREE.TorusGeometry(0.068, 0.0095, 8, 20, Math.PI * 1.18);
      strap.rotateZ(-Math.PI * 0.09);
      strap.rotateY(Math.PI * 0.5);
      appendRigidPartToSkinned(
        acc,
        strap,
        1,
        BONE_IDX.SPINE,
        side * 0.079,
        BASE_POSE_Y + 0.412,
        -0.002,
        0,
        0,
        -side * 0.14,
        0.78,
        1.34,
        1.34,
      );
    }
  }

  if (!firstPerson) {
    // 3. 左右双臂连续蒙皮（三角肌融入肩胸 → 肱二头肌 → 肘部三环平滑权重 → 前臂 → 手掌）
    const shoulderWorldY = BASE_POSE_Y + spec.shoulderY;
    const wristWorldY = shoulderWorldY - spec.upperArmLen - spec.forearmLen;
    addLoftedPart(acc, spec.armRings, 16, spec.shoulderX, shoulderWorldY, 0, 1, false, true, true);
    addLoftedPart(acc, spec.armRings, 16, -spec.shoulderX, shoulderWorldY, 0, -1, true, true, true);

    addSculptedHand(acc, spec.shoulderX, wristWorldY, 1, spec.handScale, BONE_IDX.L_FOREARM);
    addSculptedHand(acc, spec.shoulderX, wristWorldY, -1, spec.handScale, BONE_IDX.R_FOREARM);
  }

  // 4. 左右双腿连续蒙皮（髋部融入骨盆 → 股四头肌 → 膝盖三环平滑权重 → 腓肠肌 → 脚踝 → 写实脚掌）
  addLoftedPart(acc, spec.legRings, 18, spec.hipX, BASE_POSE_Y, 0, 1, false, true, true);
  addLoftedPart(acc, spec.legRings, 18, -spec.hipX, BASE_POSE_Y, 0, -1, true, true, true);

  addSculptedFoot(acc, spec.hipX, 1, spec.footSize, BONE_IDX.L_FOOT);
  addSculptedFoot(acc, spec.hipX, -1, spec.footSize, BONE_IDX.R_FOOT);

  // 5. 组装为单一多材质分组 BufferGeometry
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(acc.skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(acc.skinWeights, 4));

  const mergedIndices: number[] = [];
  for (let matIdx = 0; matIdx < 4; matIdx++) {
    const sub = acc.indicesByMat[matIdx]!;
    if (sub.length === 0) continue;
    const start = mergedIndices.length;
    for (let i = 0; i < sub.length; i++) {
      mergedIndices.push(sub[i]!);
    }
    geometry.addGroup(start, sub.length, matIdx);
  }

  geometry.setIndex(mergedIndices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** 校验常量导出，供 player-asset 保持枢轴完全一致 */
export const RIG_METRICS = {
  UPPER_LEG_LEN,
  LOWER_LEG_LEN,
  BASE_POSE_Y,
  ANKLE_HEIGHT,
} as const;
