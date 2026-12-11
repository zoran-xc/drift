import { SKIN_SURFACE } from './hand-grip-shapes.js';
/** Full Quaternius Casual outfit, with the existing Drift rig as pose driver. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { ACCOUNT_CHARACTER_HEIGHT_METERS, PLASTIC_HOOK_ID, type AvatarDNA, type AvatarGender } from '@drift/shared';
import { gripPoseForItem } from './first-person-grip.js';
import type { PlayerAnimRig } from './player-animation.js';

const sourcePaths = {
  male: new URL('./casual-avatar-assets/casual-men.glb', import.meta.url).href,
  female: new URL('./casual-avatar-assets/casual-women.glb', import.meta.url).href,
};
const sources = new Map<AvatarGender, Promise<THREE.Group>>();
function source(gender: AvatarGender) {
  let loading = sources.get(gender);
  if (!loading) {
    loading = new GLTFLoader().loadAsync(sourcePaths[gender]).then(asset => asset.scene);
    sources.set(gender, loading);
  }
  return loading;
}

type Rotation = { bone: THREE.Bone; driver: THREE.Group; bind: THREE.Quaternion };
type Finger = { bone: THREE.Bone; rest: THREE.Quaternion; axis: THREE.Vector3; thumb: boolean; left: boolean };
type Model = {
  visual: THREE.Group; rotations: Rotation[]; head: THREE.Bone; shoulders: THREE.Bone[];
  shoulderX: number[]; trunk: THREE.Object3D[];
  skin: THREE.MeshStandardMaterial[]; hand: THREE.Bone; handBasis: THREE.Quaternion; leftHand: THREE.Bone; leftBasis: THREE.Quaternion; leftMiddle: THREE.Bone; leftThumb: THREE.Bone; rightMiddle: THREE.Bone; rightThumb: THREE.Bone; fingers: Finger[];
};
export interface CasualAvatar {
  apply(dna: AvatarDNA): void;
  sync(): void;
  showTrunk(visible: boolean): void;
  dispose(): void;
  gripFrame(): THREE.Group | undefined;
  leftGripFrame(): THREE.Group | undefined;
  leftCoilContact(out: THREE.Vector3): boolean;
  rightHookContact(out: THREE.Vector3): boolean;
  setEmptyFist(closed: boolean): void;
  setHookSwimming(swimming: boolean): void;
}

// The asset is authored in a T-pose. Lower its arms in the same coordinate
// system as the Drift drivers; keep every source vertex and its skin weights.
const down = new THREE.Vector3(0, -1, 0);
function buildModel(asset: THREE.Group, rig: PlayerAnimRig, gender: AvatarGender, firstPerson: boolean,
  owned: { dispose(): void }[]): Model {
  const visual = new THREE.Group();
  visual.name = `Casual full ${gender}`;
  visual.add(clone(asset));
  visual.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(visual, true);
  const get = (name: string) => {
    const bone = visual.getObjectByName(name);
    if (!(bone instanceof THREE.Bone)) throw new Error(`Casual asset is missing bone ${name}`);
    return bone;
  };
  const rotations: Rotation[] = [];
  const drive = (name: string, driver: THREE.Group, correction?: THREE.Quaternion) => {
    const bone = get(name);
    const bind = bone.getWorldQuaternion(new THREE.Quaternion());
    if (correction) bind.premultiply(correction);
    rotations.push({ bone, driver, bind });
  };
  drive('Root', rig.posePivot);
  drive('Chest', rig.bodyPivot);
  drive('Head', rig.headPivot);
  for (const [suffix, upperArm, lowerArm, thigh, knee, ankle] of [
    ['L', rig.leftArmPivot, rig.leftForearmPivot, rig.leftLegPivot, rig.leftKneePivot, rig.leftAnklePivot],
    ['R', rig.rightArmPivot, rig.rightForearmPivot, rig.rightLegPivot, rig.rightKneePivot, rig.rightAnklePivot],
  ] as const) {
    const armDirection = get('LowerArm' + suffix).getWorldPosition(new THREE.Vector3())
      .sub(get('UpperArm' + suffix).getWorldPosition(new THREE.Vector3())).normalize();
    const corrected = new THREE.Quaternion().setFromUnitVectors(armDirection, down);
    drive('UpperArm' + suffix, upperArm, corrected);
    drive('LowerArm' + suffix, lowerArm, corrected);
    drive('UpperLeg' + suffix, thigh);
    drive('LowerLeg' + suffix, knee);
    drive('Foot' + suffix, ankle);
  }
  const armsOnly: THREE.SkinnedMesh[] = [];
  const trunk: THREE.Object3D[] = [];
  const skin: THREE.MeshStandardMaterial[] = [];
  const at = (name: string) => get(name).getWorldPosition(new THREE.Vector3());
  const palm = (side: string) => {
    const i = gender === 'male' ? '2' : '1';
    const wrist = at('Hand' + side);
    const x = wrist.sub(at('Middle' + i + side)).normalize();
    const y = at('Index' + i + side).sub(at('Pinky' + i + side));
    y.addScaledVector(x, -x.dot(y)).normalize();
    return { x, y, z: new THREE.Vector3().crossVectors(x, y) };
  };
  const hand = get('HandR'), leftHand = get('HandL');
  const leftMiddle = get(gender === 'male' ? 'Middle3L' : 'Middle2L');
  const leftThumb = get(gender === 'male' ? 'Thumb3L' : 'Thumb2L');
  const rightMiddle = get(gender === 'male' ? 'Middle3R' : 'Middle2R');
  const rightThumb = get(gender === 'male' ? 'Thumb3R' : 'Thumb2R');
  const rightPalm = palm('R'), leftPalm = palm('L');
  const basis = (bone: THREE.Bone, axes: ReturnType<typeof palm>) =>
    bone.getWorldQuaternion(new THREE.Quaternion()).invert()
      .multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(axes.x, axes.y, axes.z)));
  const handBasis = basis(hand, rightPalm), leftBasis = basis(leftHand, leftPalm);
  const fingers: Finger[] = [];
  const palmNormals = { L: leftPalm.z.clone().negate(), R: rightPalm.z };
  visual.traverse(node => {
    if (node instanceof THREE.Bone) {
      const finger = /^(Index|Middle|Ring|Pinky|Thumb)[1-4]([LR])$/.exec(node.name);
      const next = node.children.find((child): child is THREE.Bone => child instanceof THREE.Bone);
      if (finger && next) {
        const toward = next.getWorldPosition(new THREE.Vector3()).sub(node.getWorldPosition(new THREE.Vector3())).normalize();
        const axis = toward.cross(palmNormals[finger[2] as 'L' | 'R']).normalize()
          .applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
        fingers.push({ bone: node, rest: node.quaternion.clone(), axis, thumb: finger[1] === 'Thumb', left: finger[2] === 'L' });
      }
      return;
    }
    if (!(node instanceof THREE.SkinnedMesh)) return;
    node.frustumCulled = false;
    node.castShadow = node.receiveShadow = true;
    if (node.name.startsWith('Casual_Head') && firstPerson) {
      node.visible = false;
      return;
    }
    if (node.material instanceof THREE.MeshStandardMaterial && node.material.name === 'Skin') {
      node.material = node.material.clone();
      Object.assign(node.material, SKIN_SURFACE);
      skin.push(node.material);
      owned.push(node.material);
    }
    if (!firstPerson) return;
    if (node.name.startsWith('Casual_Body')) {
      const geometry = node.geometry;
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex()!;
      const torso: number[] = [], arms: number[] = [];
      const v = new THREE.Vector3();
      for (let i = 0; i < index.count; i += 3) {
        const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        const points = tri.map(n => v.fromBufferAttribute(position, n).applyMatrix4(node.matrixWorld).clone());
        const x = points.reduce((sum, p) => sum + Math.abs(p.x), 0) / 3;
        const y = points.reduce((sum, p) => sum + p.y, 0) / 3;
        if (x > .218) arms.push(...tri);
        else if (y < 1.48) torso.push(...tri); // No neck geometry in first person.
      }
      const armsMesh = node.clone();
      armsMesh.geometry = geometry.clone().setIndex(arms);
      node.geometry = geometry.clone().setIndex(torso);
      owned.push(node.geometry, armsMesh.geometry);
      armsOnly.push(armsMesh);
    }
    trunk.push(node);
  });
  for (const node of armsOnly) {
    // Both skins use the same bind transform and source armature.
    const original = visual.getObjectByName(node.name)!;
    original.parent!.add(node);
  }
  const scale = ACCOUNT_CHARACTER_HEIGHT_METERS[gender] / (bounds.max.y - bounds.min.y);
  visual.scale.setScalar(scale);
  visual.position.set(0, -bounds.min.y * scale, -.072 * scale);
  const shoulders = [get('ShoulderL'), get('ShoulderR')];
  return { visual, rotations, head: get('Head'), shoulders, shoulderX: shoulders.map(b => b.position.x),
    skin, hand, handBasis, leftHand, leftBasis, leftMiddle, leftThumb, rightMiddle, rightThumb, trunk, fingers };
}

export function installFullAvatar(root: THREE.Group, rig: PlayerAnimRig, old: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh],
  hands: readonly [THREE.Group, THREE.Group], firstPerson: boolean, initial: AvatarDNA, held: () => string | null): CasualAvatar {
  const offset = new THREE.Group();
  const grip = new THREE.Group(), leftGrip = new THREE.Group();
  const models = new Map<AvatarGender, Model>();
  const owned: { dispose(): void }[] = [];
  const requested = new Set<AvatarGender>();
  const target = new THREE.Quaternion(), inverse = new THREE.Quaternion(), delta = new THREE.Quaternion();
  const point = new THREE.Vector3(), thumbPoint = new THREE.Vector3();
  let dna = initial;
  let active: Model | undefined;
  let disposed = false;
  let trunkVisible = true;
  let emptyFist = false;
  let hookSwimming = false;
  root.add(offset, grip, leftGrip);
  const showTrunk = (visible: boolean) => {
    trunkVisible = visible;
    if (active) for (const mesh of active.trunk) mesh.visible = visible;
  };
  const sync = () => {
    if (!active) return;
    offset.position.copy(rig.posePivot.position);
    offset.position.y -= rig.basePoseY;
    for (const { bone, driver, bind } of active.rotations) {
      driver.getWorldQuaternion(target).multiply(bind);
      bone.parent!.getWorldQuaternion(inverse).invert();
      bone.quaternion.copy(inverse.multiply(target));
    }
    const item = held();
    const pose = gripPoseForItem(item);
    for (const { bone, rest, axis, thumb, left } of active.fingers) {
      const coil = left && item === PLASTIC_HOOK_ID && !hookSwimming;
      const rightHook = !left && item === PLASTIC_HOOK_ID;
      const curl = left && item === PLASTIC_HOOK_ID && hookSwimming ? .09
        : emptyFist && !left && !item ? 1.28 : coil ? 1.02 : rightHook ? 1.08
        : pose === 'power' ? .90 : pose === 'pinch' ? .39 : pose === 'support' ? .30 : .09;
      bone.quaternion.copy(rest).multiply(delta.setFromAxisAngle(axis, thumb ? curl * (coil || rightHook ? .62 : .44) : curl));
    }
    root.worldToLocal(active.hand.getWorldPosition(point));
    grip.position.copy(point);
    active.hand.getWorldQuaternion(target).multiply(active.handBasis);
    grip.quaternion.copy(root.getWorldQuaternion(inverse).invert().multiply(target));
    leftGrip.position.copy(root.worldToLocal(active.leftHand.getWorldPosition(point)));
    active.leftHand.getWorldQuaternion(target).multiply(active.leftBasis);
    leftGrip.quaternion.copy(root.getWorldQuaternion(inverse).invert().multiply(target));
  };
  const apply = (next: AvatarDNA) => {
    dna = next;
    active = models.get(dna.gender);
    for (const model of models.values()) model.visual.visible = model === active;
    hands[0].visible = hands[1].visible = !active;
    if (!active) {
      const { gender } = dna;
      if (!requested.has(gender)) {
        requested.add(gender);
        void source(gender).then(asset => {
          if (disposed) return;
          const model = buildModel(asset, rig, gender, firstPerson, owned);
          models.set(gender, model);
          offset.add(model.visual);
          apply(dna);
        }).catch(error => console.warn('Casual avatar did not load', error));
      }
      old[0].visible = dna.gender === 'male';
      old[1].visible = dna.gender === 'female';
      hands[1].add(rig.handSocket);
      return;
    }
    old[0].visible = old[1].visible = false;
    rig.hatMount.visible = false; // Do not mix assets from the prior avatar.
    grip.add(rig.handSocket);
    active.head.scale.setScalar(dna.proportions.headScale);
    active.shoulders.forEach((bone, index) => { bone.position.x = active!.shoulderX[index]! * dna.proportions.shoulderWidth; });
    for (const material of active.skin) material.color.set(dna.face.skinTone);
    showTrunk(trunkVisible);
    sync();
  };
  apply(initial);
  return { apply, sync, showTrunk, setEmptyFist: closed => { emptyFist = closed; },
    setHookSwimming: swimming => { hookSwimming = swimming; }, gripFrame: () => active ? grip : undefined, leftGripFrame: () => active ? leftGrip : undefined,
    leftCoilContact: out => {
      if (!active) return false;
      active.leftMiddle.getWorldPosition(out).lerp(active.leftThumb.getWorldPosition(thumbPoint), .35);
      leftGrip.worldToLocal(out);
      return true;
    },
    rightHookContact: out => {
      if (!active || rig.handSocket.parent !== grip) return false;
      active.rightMiddle.getWorldPosition(out).lerp(active.rightThumb.getWorldPosition(thumbPoint), .38);
      grip.worldToLocal(out);
      return true;
    },
    dispose: () => {
      disposed = true;
      for (const model of models.values()) {
        const skeletons = new Set<THREE.Skeleton>();
        model.visual.traverse(node => { if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton); });
        for (const skeleton of skeletons) skeleton.dispose();
      }
      for (const resource of owned) resource.dispose();
    } };
}
