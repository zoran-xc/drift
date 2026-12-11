import { SKIN_SURFACE } from './hand-grip-shapes.js';
import { HookRope } from './hook-rope.js';
import { localWastelandFixture } from './avatar-test-enabled.js';
import type { FullAvatarFixture } from './wasteland-test-fixture.js';
import * as THREE from 'three';
import { DEFAULT_AVATAR_DNA, PLASTIC_HOOK_ID, type AvatarDNA, type AvatarGender } from '@drift/shared';
import { alignGripSocket, FirstPersonGrip, gripAnchorForItem, hasItemGrip } from './first-person-grip.js';
import {
  FEMALE_ANATOMY,
  MALE_ANATOMY,
  type GenderAnatomySpec,
} from './humanoid-anatomy.js';
import {
  buildAnatomicalSkinnedGeometry,
  RIG_METRICS,
} from './humanoid-mesh-builder.js';
import {
  getPlayerAnimDebug,
  updatePlayerIdleAnimation,
  updatePlayerLocomotionAnimation,
  type AnimDebugSnapshot,
  type PlayerAnimRig,
  type PlayerLocomotionParams,
  type PreviewActionId,
  type TerrainTestMode,
} from './player-animation.js';
import {
  buildStylizedBackpack,
  buildStylizedStrawHat,
  createHeldItemVisual,
  type GearResources,
  type HeldItemVisual,
} from './player-gear.js';

export {
  createHeldItemVisual,
  getPlayerAnimDebug,
  updatePlayerIdleAnimation,
  updatePlayerLocomotionAnimation,
  type AnimDebugSnapshot,
  type HeldItemVisual,
  type PlayerLocomotionParams,
  type PreviewActionId,
  type TerrainTestMode,
};

export interface StylizedPlayerOptions {
  username?: string;
  isHost?: boolean;
  gender?: AvatarGender;
  accentColor?: string;
  showHat?: boolean;
  showBackpack?: boolean;
  heldItemId?: string | null;
  avatarDna?: AvatarDNA;
  firstPerson?: boolean;
}

interface HeldItemSlotState {
  itemId: string | null;
  dispose: (() => void) | null;
}

interface HookHands {
  coil: HeldItemVisual;
  rope: HookRope;
  mount: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  active: boolean;
  release: number;
  catchTime: number;
  coilBasis: THREE.Matrix4;
  wristWorld: THREE.Quaternion;
  tangent: THREE.Vector3;
  across: THREE.Vector3;
  exit: THREE.Vector3;
}

interface AvatarRigRefs {
  skinMat: THREE.MeshStandardMaterial;
  armMat?: THREE.MeshStandardMaterial;
  maleMesh: THREE.SkinnedMesh;
  femaleMesh: THREE.SkinnedMesh;
  spineBone: THREE.Bone;
  headPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  handSocket: THREE.Group;
  leftHand: FirstPersonGrip;
  rightHand: FirstPersonGrip;
  hatMount: THREE.Group;
  gender: AvatarGender;
  fixture?: FullAvatarFixture;
  dna?: AvatarDNA;
  hook?: HookHands;
}

const PLAYER_RES_MAP = new WeakMap<THREE.Object3D, GearResources>();
const PLAYER_REFS_MAP = new WeakMap<THREE.Object3D, AvatarRigRefs>();

/** 将全部关节枢轴对齐到指定性别的标准 Bind-Pose 解剖学坐标 */
function syncPivotsToAnatomy(refs: AvatarRigRefs, spec: GenderAnatomySpec, shoulderScale = 1): void {
  refs.headPivot.position.set(0, spec.headPivotY, 0);
  refs.leftArmPivot.position.set(spec.shoulderX * shoulderScale, spec.shoulderY, 0);
  refs.rightArmPivot.position.set(-spec.shoulderX * shoulderScale, spec.shoulderY, 0);
  refs.leftForearmPivot.position.set(0, -spec.upperArmLen, 0);
  refs.rightForearmPivot.position.set(0, -spec.upperArmLen, 0);
  refs.leftLegPivot.position.set(spec.hipX, 0, 0);
  refs.rightLegPivot.position.set(-spec.hipX, 0, 0);
  const wristY = -spec.forearmLen;
  refs.leftHand.group.position.set(0, wristY, 0);
  refs.rightHand.group.position.set(0, wristY, 0);

  // spineBone 为 bodyPivot 的独立叶节点：仅微调胸廓宽度，绝不拉伸手臂或头部
  refs.spineBone.scale.set(1 + (shoulderScale - 1) * 0.55, 1, 1);
}

// The body forearm points downwards; thumb faces avatar front (+Z), palm inward.
function mountAvatarHand(parent: THREE.Bone, left: boolean): FirstPersonGrip {
  const grip = new FirstPersonGrip(left);
  const side = left ? -1 : 1;
  grip.group.name = left ? 'avatar-left-hand' : 'avatar-right-hand';
  grip.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, side),
    new THREE.Vector3(side, 0, 0),
  ));
  parent.add(grip.group);
  return grip;
}

function applyAvatarHandAppearance(refs: AvatarRigRefs, dna: AvatarDNA): void {
  // The avatar root already includes height scaling.
  refs.leftHand.applyDNA(dna);
  refs.rightHand.applyDNA(dna);
}

/**
 * 构建写实 FPS 比例的连续蒙皮基础角色；双手使用独立的共用手部资源：
 * - 100% 自主参数化放样 + 自动跨关节平滑骨骼权重，杜绝关节球断层与衣物穿模
 * - 男性：写实精悍战术体格 + 白色运动平角裤
 * - 女性：写实矫健运动体格 + 白色贴身小背心与白色三角裤
 * - 严格保持现有 PlayerAnimRig 枢轴契约，player-animation.ts 与 foot-ik.ts 零修改直连
 */
export function createStylizedPlayerMesh(options: StylizedPlayerOptions = {}): THREE.Group {
  const {
    isHost = true,
    gender = options.avatarDna?.gender ?? 'male',
    showHat = false,
    showBackpack = false,
    heldItemId = null,
    avatarDna,
    firstPerson = false,
  } = options;

  const root = new THREE.Group();
  root.name = options.username ? `player-${options.username}` : 'stylized-player';

  const res: GearResources = { geometries: [], materials: [] };
  const makeMat = (params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial(params);
    res.materials.push(mat);
    return mat;
  };

  // 4 组写实低反光工作室素体材质（槽位 0=皮肤, 1=纯白内衣, 2=腰头/包边, 3=运动足袜）
  const skinMat = makeMat({
    color: isHost ? 0xeec6aa : 0xe5baa0,
    ...SKIN_SURFACE,
  });
  const underwearMat = makeMat({
    color: 0xf7f8fa,
    roughness: 0.80,
    metalness: 0.01,
  });
  const trimMat = makeMat({
    color: 0xd9e0e8,
    roughness: 0.84,
    metalness: 0.01,
  });
  const footMat = makeMat({
    color: 0xe6eaf0,
    roughness: 0.85,
    metalness: 0.02,
  });
  const torsoMaterials = [skinMat, underwearMat, trimMat, footMat];
  const armMat = firstPerson ? skinMat.clone() : undefined;
  if (armMat) res.materials.push(armMat);
  const bodyMaterials = armMat ? [...torsoMaterials, armMat] : torsoMaterials;

  // 1. 构建完全兼容 PlayerAnimRig 的关节枢轴树（动画系统直接驱动这组 Group）
  const posePivot = new THREE.Group();
  posePivot.position.y = RIG_METRICS.BASE_POSE_Y;
  root.add(posePivot);

  const bodyPivot = new THREE.Group();
  posePivot.add(bodyPivot);

  const headPivot = new THREE.Group();
  bodyPivot.add(headPivot);

  const leftArmPivot = new THREE.Group();
  bodyPivot.add(leftArmPivot);
  const leftForearmPivot = new THREE.Group();
  leftArmPivot.add(leftForearmPivot);

  const rightArmPivot = new THREE.Group();
  bodyPivot.add(rightArmPivot);
  const rightForearmPivot = new THREE.Group();
  rightArmPivot.add(rightForearmPivot);

  const handSocket = new THREE.Group();
  rightForearmPivot.add(handSocket);

  const leftLegPivot = new THREE.Group();
  posePivot.add(leftLegPivot);
  const leftKneePivot = new THREE.Group();
  leftKneePivot.position.set(0, -RIG_METRICS.UPPER_LEG_LEN, 0);
  leftLegPivot.add(leftKneePivot);
  const leftAnklePivot = new THREE.Group();
  leftAnklePivot.position.set(0, -RIG_METRICS.LOWER_LEG_LEN + RIG_METRICS.ANKLE_HEIGHT, 0);
  leftKneePivot.add(leftAnklePivot);

  const rightLegPivot = new THREE.Group();
  posePivot.add(rightLegPivot);
  const rightKneePivot = new THREE.Group();
  rightKneePivot.position.set(0, -RIG_METRICS.UPPER_LEG_LEN, 0);
  rightLegPivot.add(rightKneePivot);
  const rightAnklePivot = new THREE.Group();
  rightAnklePivot.position.set(0, -RIG_METRICS.LOWER_LEG_LEN + RIG_METRICS.ANKLE_HEIGHT, 0);
  rightKneePivot.add(rightAnklePivot);

  // 2. 在每个关节枢轴下挂载零偏移 THREE.Bone，顺序严格匹配 BONE_IDX (0..12)
  const attachBone = (parent: THREE.Object3D, name: string): THREE.Bone => {
    const bone = new THREE.Bone();
    bone.name = name;
    parent.add(bone);
    return bone;
  };

  const pelvisBone = attachBone(posePivot, 'pelvis');
  const spineBone = attachBone(bodyPivot, 'spine');
  const headBone = attachBone(headPivot, 'head');
  const lUpperArmBone = attachBone(leftArmPivot, 'l_upper_arm');
  const lForearmBone = attachBone(leftForearmPivot, 'l_forearm');
  const rUpperArmBone = attachBone(rightArmPivot, 'r_upper_arm');
  const rForearmBone = attachBone(rightForearmPivot, 'r_forearm');
  const lThighBone = attachBone(leftLegPivot, 'l_thigh');
  const lShinBone = attachBone(leftKneePivot, 'l_shin');
  const lFootBone = attachBone(leftAnklePivot, 'l_foot');
  const rThighBone = attachBone(rightLegPivot, 'r_thigh');
  const rShinBone = attachBone(rightKneePivot, 'r_shin');
  const rFootBone = attachBone(rightAnklePivot, 'r_foot');

  const bones: THREE.Bone[] = [
    pelvisBone,
    spineBone,
    headBone,
    lUpperArmBone,
    lForearmBone,
    rUpperArmBone,
    rForearmBone,
    lThighBone,
    lShinBone,
    lFootBone,
    rThighBone,
    rShinBone,
    rFootBone,
  ];

  // 3. 可选装备挂点（默认隐藏，未来扩展战术装备/背包/头盔直接挂载即可）
  const backpackMount = new THREE.Group();
  backpackMount.position.set(0, 0.31, -0.125);
  backpackMount.scale.setScalar(0.76);
  backpackMount.add(buildStylizedBackpack(res));
  backpackMount.visible = showBackpack;
  bodyPivot.add(backpackMount);

  const hatMount = new THREE.Group();
  hatMount.position.set(0, 0.215, -0.008);
  hatMount.rotation.x = -0.06;
  hatMount.scale.setScalar(0.70);
  hatMount.add(buildStylizedStrawHat(res));
  hatMount.visible = showHat;
  headPivot.add(hatMount);

  // 4. 构建男女双套连续蒙皮网格，各自在对应性别的精确 Bind-Pose 下绑定独立 Skeleton
  const maleGeom = buildAnatomicalSkinnedGeometry(MALE_ANATOMY, firstPerson);
  const femaleGeom = buildAnatomicalSkinnedGeometry(FEMALE_ANATOMY, firstPerson);
  res.geometries.push(maleGeom, femaleGeom);

  const maleMesh = new THREE.SkinnedMesh(maleGeom, bodyMaterials);
  maleMesh.name = 'male-skinned-body';
  maleMesh.castShadow = true;
  maleMesh.receiveShadow = true;
  maleMesh.frustumCulled = false;
  root.add(maleMesh);

  const femaleMesh = new THREE.SkinnedMesh(femaleGeom, bodyMaterials);
  femaleMesh.name = 'female-skinned-body';
  femaleMesh.castShadow = true;
  femaleMesh.receiveShadow = true;
  femaleMesh.frustumCulled = false;
  root.add(femaleMesh);

  const leftHand = mountAvatarHand(lForearmBone, true);
  const rightHand = mountAvatarHand(rForearmBone, false);
  rightHand.group.add(handSocket);
  handSocket.name = 'avatar-held-item';
  const refs: AvatarRigRefs = {
    skinMat,
    armMat,
    maleMesh,
    femaleMesh,
    spineBone,
    headPivot,
    leftArmPivot,
    rightArmPivot,
    leftForearmPivot,
    rightForearmPivot,
    leftLegPivot,
    rightLegPivot,
    handSocket,
    leftHand,
    rightHand,
    hatMount,
    gender,
  };

  // 分别在男/女精确 Bind-Pose 下计算各自的 boneInverses，实现 0ms 无缝切换性别且零位移漂移
  syncPivotsToAnatomy(refs, MALE_ANATOMY, 1);
  root.updateMatrixWorld(true);
  maleMesh.bind(new THREE.Skeleton(bones), root.matrixWorld);

  syncPivotsToAnatomy(refs, FEMALE_ANATOMY, 1);
  root.updateMatrixWorld(true);
  femaleMesh.bind(new THREE.Skeleton(bones), root.matrixWorld);

  const animRig: PlayerAnimRig = {
    posePivot,
    bodyPivot,
    headPivot,
    leftArmPivot,
    rightArmPivot,
    leftForearmPivot,
    rightForearmPivot,
    leftLegPivot,
    rightLegPivot,
    leftKneePivot,
    rightKneePivot,
    leftAnklePivot,
    rightAnklePivot,
    hatMount,
    backpackMount,
    handSocket,
    basePoseY: RIG_METRICS.BASE_POSE_Y,
    upperLegLen: RIG_METRICS.UPPER_LEG_LEN,
    lowerLegLen: RIG_METRICS.LOWER_LEG_LEN,
    gender,
  };

  root.userData['playerRig'] = animRig;
  root.userData['heldItemState'] = { itemId: null, dispose: null } satisfies HeldItemSlotState;
  PLAYER_RES_MAP.set(root, res);
  PLAYER_REFS_MAP.set(root, refs);
  applyGenderGeometry(root, gender, 1);
  if (avatarDna) {
    applyAvatarDNA(root, avatarDna);
  } else {
    applyAvatarHandAppearance(refs, {
      ...DEFAULT_AVATAR_DNA,
      gender,
      face: { ...DEFAULT_AVATAR_DNA.face, skinTone: `#${skinMat.color.getHexString()}` },
    });
  }
  if (heldItemId) {
    setPlayerHeldItem(root, heldItemId);
  }

  if (import.meta.env.DEV && localWastelandFixture) {
    void import('./wasteland-test-fixture.js').then(({ installFullAvatar }) => {
      if (!PLAYER_REFS_MAP.has(root)) return;
      const fixture = installFullAvatar(root, animRig, [maleMesh, femaleMesh], [leftHand.group, rightHand.group],
        firstPerson, refs.dna ?? { ...DEFAULT_AVATAR_DNA, gender }, () => (root.userData.heldItemState as HeldItemSlotState).itemId);
      refs.fixture = fixture;
      animRig.syncVisualPose = fixture.sync;
    }).catch(error => console.warn('[TEST] avatar preview could not start', error));
  }
  return root;
}

function applyGenderGeometry(mesh: THREE.Group, gender: AvatarGender, shoulderScale = 1): void {
  const refs = PLAYER_REFS_MAP.get(mesh);
  const rig = mesh.userData['playerRig'] as PlayerAnimRig | undefined;
  if (!refs || !rig) return;

  const isFemale = gender === 'female';
  refs.gender = gender;
  rig.gender = gender;

  refs.maleMesh.visible = !isFemale;
  refs.femaleMesh.visible = isFemale;

  const spec = isFemale ? FEMALE_ANATOMY : MALE_ANATOMY;
  syncPivotsToAnatomy(refs, spec, shoulderScale);
  const state = mesh.userData['heldItemState'] as HeldItemSlotState;
  alignGripSocket(refs.handSocket, state.itemId, spec);
}

/**
 * 实时应用 AvatarDNA（男女连续蒙皮切换、肤色、肩宽与身高比例），0ms 无重建。
 */
export function applyAvatarDNA(mesh: THREE.Group, dna: AvatarDNA): void {
  const refs = PLAYER_REFS_MAP.get(mesh);
  const rig = mesh.userData['playerRig'] as PlayerAnimRig | undefined;
  if (!refs || !rig) return;

  applyGenderGeometry(mesh, dna.gender, dna.proportions.shoulderWidth);
  refs.skinMat.color.set(dna.face.skinTone);
  refs.armMat?.color.copy(refs.skinMat.color);
  applyAvatarHandAppearance(refs, dna);
  refs.hatMount.visible = dna.hair.hat !== 'none';

  mesh.scale.setScalar(dna.proportions.heightScale);
  rig.headPivot.scale.setScalar(dna.proportions.headScale);
  if (import.meta.env.DEV && localWastelandFixture) {
    refs.dna = dna;
    refs.fixture?.apply(dna);
  }
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function orientHeldHook(player: THREE.Group, hook: HookHands, socket: THREE.Group, windup: number): void {
  if (!socket.parent) return;
  // Uphill carry, lip pointing into the play area. A charge leans it back with the wrist.
  hook.end.set(0, 0, 1).transformDirection(player.matrixWorld).setY(0).normalize();
  hook.across.crossVectors(WORLD_UP, hook.end);
  const tilt = THREE.MathUtils.lerp(.18, -.48, windup);
  hook.tangent.copy(hook.across).multiplyScalar(-.12).addScaledVector(hook.end, tilt).setY(1).normalize();
  hook.start.copy(hook.across).multiplyScalar(.83).addScaledVector(hook.end, .56);
  hook.start.addScaledVector(hook.tangent, -hook.start.dot(hook.tangent)).normalize();
  hook.across.crossVectors(hook.start, hook.tangent);
  hook.coilBasis.makeBasis(hook.tangent, hook.across, hook.start);
  socket.parent.getWorldQuaternion(hook.wristWorld).invert();
  socket.quaternion.setFromRotationMatrix(hook.coilBasis).premultiply(hook.wristWorld);
}

function positionLeftCoil(player: THREE.Group, hook: HookHands, spec: GenderAnatomySpec): void {
  const { mount, tangent, across, wristWorld, coilBasis } = hook;
  if (!mount.parent) return;
  mount.parent.getWorldQuaternion(wristWorld);
  // The open loop hangs below the palm while the gripped bundle runs across
  // the fingers. Use the wrist to choose the plane, but gravity to hang it.
  tangent.set(0, 1, 0).applyQuaternion(wristWorld);
  tangent.y = 0;
  if (tangent.lengthSq() < .025) tangent.set(1, 0, 0);
  tangent.normalize();
  // Wind the loose end toward the sea beyond the fist, not toward the eye.
  across.set(0, 0, 1).transformDirection(player.matrixWorld).setY(0).normalize();
  if (tangent.dot(across) < 0) tangent.negate();
  tangent.lerp(across, .62).normalize();
  across.crossVectors(tangent, WORLD_UP);
  coilBasis.makeBasis(WORLD_UP, across, tangent);
  mount.quaternion.setFromRotationMatrix(coilBasis).premultiply(wristWorld.invert());
  const [width, length, depth] = spec.handScale;
  mount.position.set(-.088 * length, -.006 * width, .026 * depth);
}

function clearHookHands(refs: AvatarRigRefs): void {
  const hook = refs.hook;
  if (!hook) return;
  hook.mount.removeFromParent();
  hook.coil.dispose();
  hook.rope.mesh.removeFromParent();
  hook.rope.dispose();
  refs.leftHand.setHeldItem(null);
  refs.fixture?.setHookSwimming(false);
  refs.handSocket.visible = true;
  refs.hook = undefined;
}

export function getPlayerHookRopeOrigin(player: THREE.Group, out: THREE.Vector3, direction?: THREE.Vector3): boolean {
  const hook = PLAYER_REFS_MAP.get(player)?.hook;
  const tail = hook?.mount.visible ? hook.coil.group.getObjectByName('rope-coil-tail') : null;
  if (!tail) return false;
  tail.getWorldPosition(out);
  if (direction) {
    const point = tail.getObjectByName('rope-coil-exit-direction');
    if (point) point.getWorldPosition(direction).sub(out).normalize();
    else direction.set(0, 0, 0);
  }
  return true;
}

export function updatePlayerHookHands(player: THREE.Group, dt: number, charge: number, active: boolean, swimming: boolean, afterPose?: () => void): void {
  const refs = PLAYER_REFS_MAP.get(player);
  const hook = refs?.hook;
  const rig = player.userData.playerRig as PlayerAnimRig | undefined;
  if (!refs || !hook || !rig) { afterPose?.(); return; }
  if (hook.mount.visible === swimming) {
    hook.mount.visible = !swimming;
    refs.leftHand.setHeldItem(swimming ? null : 'rope');
    refs.fixture?.setHookSwimming(swimming);
    if (swimming) alignGripSocket(refs.handSocket, PLASTIC_HOOK_ID, refs.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY);
  }
  if (swimming) {
    // One free arm strokes; the selected hook rests in the opposite hand.
    // Any outstanding cast is cancelled by the server on entering water.
    hook.release = 0;
    hook.catchTime = 0;
    hook.active = active;
    hook.rope.mesh.visible = false;
    refs.handSocket.visible = !active;
    afterPose?.();
    return;
  }
  if (active && !hook.active) hook.release = .34;
  if (!active && hook.active) {
    hook.release = 0;
    hook.catchTime = .30;
  }
  hook.active = active;
  hook.release = Math.max(0, hook.release - dt);
  hook.catchTime = Math.max(0, hook.catchTime - dt);
  refs.handSocket.visible = !active;
  const pose = THREE.MathUtils.smoothstep(charge, 0, .9);
  const catchWeight = Math.sin(Math.PI * hook.catchTime / .30);
  rig.leftArmPivot.rotation.x = active ? -1.38 : -.74;
  rig.leftArmPivot.rotation.z = .25;
  rig.leftForearmPivot.rotation.x = active ? -1.18 : -.94;
  if (hook.release > 0) {
    const follow = Math.sin(Math.PI * hook.release / .34);
    rig.rightArmPivot.rotation.x -= 1.52 * follow;
    rig.rightForearmPivot.rotation.x -= .18 * follow;
  } else if (!active) {
    rig.rightArmPivot.rotation.x = THREE.MathUtils.lerp(-1.31, .04, pose) - .42 * catchWeight;
    rig.rightArmPivot.rotation.z = THREE.MathUtils.lerp(-.17, -.39, pose) + .17 * catchWeight;
    rig.rightForearmPivot.rotation.x = THREE.MathUtils.lerp(-.63, -1.85, pose) - .20 * catchWeight;
  }
  afterPose?.();
  refs.fixture?.sync();
  refs.fixture?.rightHookContact(refs.handSocket.position);
  const left = refs.fixture?.leftGripFrame() ?? refs.leftHand.group;
  if (hook.mount.parent !== left) left.add(hook.mount);
  positionLeftCoil(player, hook, refs.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY);
  refs.fixture?.leftCoilContact(hook.mount.position);
  if (!active) orientHeldHook(player, hook, refs.handSocket, pose);
  hook.rope.mesh.visible = !active;
  if (active) return;
  const tip = refs.handSocket.getObjectByName('hook-rope-tail');
  if (tip && getPlayerHookRopeOrigin(player, hook.start, hook.exit)) {
    hook.exit.add(hook.start);
    player.worldToLocal(hook.start);
    player.worldToLocal(hook.exit).sub(hook.start).normalize();
    player.worldToLocal(tip.getWorldPosition(hook.end));
    hook.rope.update(hook.start, hook.end, .15, hook.exit);
  }
}

export function setPlayerHeldItem(mesh: THREE.Group, itemId: string | null): void {
  const rig = mesh.userData['playerRig'] as PlayerAnimRig | undefined;
  const state = mesh.userData['heldItemState'] as HeldItemSlotState | undefined;
  if (!rig || !state || state.itemId === itemId) return;

  if (state.dispose) {
    rig.handSocket.clear();
    state.dispose();
    state.dispose = null;
  }
  state.itemId = itemId;
  const refs = PLAYER_REFS_MAP.get(mesh);
  if (refs) {
    clearHookHands(refs);
    if (itemId === PLASTIC_HOOK_ID) {
      const coil = createHeldItemVisual('rope', true);
      const rope = new HookRope();
      const mount = new THREE.Group();
      const grip = coil.group.getObjectByName('rope-coil-grip');
      if (grip) coil.group.position.copy(grip.position).negate();
      mount.name = 'hook-rope-coil-mount';
      mount.add(coil.group);
      refs.leftHand.group.add(mount);
      refs.leftHand.setHeldItem('rope');
      mesh.add(rope.mesh);
      refs.hook = { coil, rope, mount, start: new THREE.Vector3(), end: new THREE.Vector3(), active: false, release: 0, catchTime: 0,
        coilBasis: new THREE.Matrix4(), wristWorld: new THREE.Quaternion(),
        tangent: new THREE.Vector3(), across: new THREE.Vector3(), exit: new THREE.Vector3() };
    }
    refs.rightHand.setHeldItem(itemId);
    alignGripSocket(rig.handSocket, itemId, refs.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY);
  }

  if (itemId && hasItemGrip(itemId)) {
    const visual = createHeldItemVisual(itemId, true);
    const [x, y, z] = gripAnchorForItem(itemId);
    visual.group.position.set(-x, -y, -z);
    rig.handSocket.add(visual.group);
    state.dispose = visual.dispose;
  }
}

export function setLocalAvatarTrunkVisible(player: THREE.Group, visible: boolean): void {
  const refs = PLAYER_REFS_MAP.get(player);
  if (!refs?.armMat) return;
  if (import.meta.env.DEV) { refs.fixture?.showTrunk(visible); refs.fixture?.sync(); }
  const [skin, underwear, trim, foot] = refs.maleMesh.material as THREE.Material[];
  skin!.visible = underwear!.visible = trim!.visible = foot!.visible = visible;
}

export function setPlayerEmptyFist(player: THREE.Group, closed: boolean): void {
  const refs = PLAYER_REFS_MAP.get(player);
  refs?.rightHand.setGripShape(closed ? 'fist' : null);
  refs?.fixture?.setEmptyFist(closed);
}

export function setPlayerPickupGrasp(player: THREE.Group, left: boolean, weight: number): void {
  const refs = PLAYER_REFS_MAP.get(player);
  refs?.leftHand.setPickupGrasp(left ? weight : 0);
  refs?.rightHand.setPickupGrasp(left ? 0 : weight);
}

export function getAvatarRightHandFrame(player: THREE.Group): THREE.Group | undefined {
  const refs = PLAYER_REFS_MAP.get(player);
  return refs?.fixture?.gripFrame() ?? refs?.rightHand.group;
}

export function getPlayerHeadPivot(mesh: THREE.Group): THREE.Group {
  return (mesh.userData['playerRig'] as PlayerAnimRig).headPivot;
}

export function setPlayerHatVisible(mesh: THREE.Group, visible: boolean): void {
  const rig = mesh.userData['playerRig'] as PlayerAnimRig | undefined;
  if (rig) rig.hatMount.visible = visible && !PLAYER_REFS_MAP.get(mesh)?.fixture?.gripFrame();
}

export function setPlayerBackpackVisible(mesh: THREE.Group, visible: boolean): void {
  const rig = mesh.userData['playerRig'] as PlayerAnimRig | undefined;
  if (rig) rig.backpackMount.visible = visible;
}

export function createNameplateSprite(username: string, isHost: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#2e1b0c';
    ctx.fillRect(14, 10, 228, 44);
    ctx.fillStyle = '#ebd9b7';
    ctx.fillRect(18, 14, 220, 36);
    ctx.strokeStyle = '#6d4524';
    ctx.lineWidth = 2;
    ctx.strokeRect(19, 15, 218, 34);

    const family = getComputedStyle(document.documentElement).getPropertyValue('--ui-family').trim() || 'system-ui, sans-serif';
    ctx.font = `800 24px ${family}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isHost ? '#8a4a16' : '#2f1b0d';
    const label = isHost ? `★ ${username}` : username;
    ctx.fillText(label.slice(0, 14), 128, 33, 204);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.28, 0.32, 1);
  sprite.position.set(0, 1.98, 0);
  sprite.name = 'player-nameplate';
  return sprite;
}

export function disposePlayerMesh(mesh: THREE.Group): void {
  const held = mesh.userData['heldItemState'] as HeldItemSlotState | undefined;
  if (held?.dispose) {
    held.dispose();
    held.dispose = null;
  }

  const res = PLAYER_RES_MAP.get(mesh);
  if (res) {
    for (const g of res.geometries) g.dispose();
    for (const m of res.materials) m.dispose();
    PLAYER_RES_MAP.delete(mesh);
  }
  const refs = PLAYER_REFS_MAP.get(mesh);
  if (refs) clearHookHands(refs);
  refs?.fixture?.dispose();
  refs?.leftHand.dispose();
  refs?.rightHand.dispose();
  PLAYER_REFS_MAP.delete(mesh);

  mesh.traverse((child) => {
    if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
    }
  });
}
