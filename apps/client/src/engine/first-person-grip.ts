import * as THREE from 'three';
import type { AvatarDNA } from '@drift/shared';
import handUrl from '../assets/first-person-right-hand.glb?url';
import { XR_HAND_POSES } from '../assets/hand-poses/godot-xr.js';
import { createWristSleeve, readWristProfile, updateWristSleeve, type WristProfile } from './wrist-sleeve.js';
import { FEMALE_ANATOMY, MALE_ANATOMY, HAND_LENGTH_M, type GenderAnatomySpec } from './humanoid-anatomy.js';

export type StudioGripAngle = 'palm' | 'thumb' | 'back' | 'fingers';
export type FirstPersonGripPose = 'relaxed' | 'power' | 'pinch' | 'support';

type XYZ = readonly [number, number, number];
type Thumb = readonly [number, number, number, number];
type GripProfile = {
  pose: Exclude<FirstPersonGripPose, 'relaxed'>;
  modelContact: XYZ;
  handContact: XYZ;
  modelToHand: THREE.Quaternion;
  viewRoll: number;
  fingers?: readonly XYZ[];
  thumb?: Thumb;
};

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const axisRotation = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
const modelBasis = (x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) =>
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
const cradle = axisRotation(X_AXIS, Math.PI / 2);

// Preserve the existing bevelled hammer grip and its original view angle.
const HAMMER_MODEL_ROTATION = new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, -.28, -.14));
const HAMMER_MODEL_CENTER = new THREE.Vector3(.004, 0, -.017).applyQuaternion(HAMMER_MODEL_ROTATION)
  .add(new THREE.Vector3(.012, -.010, -.056)).toArray();
const HAMMER_MODEL_AXIS = Y_AXIS.clone().applyQuaternion(HAMMER_MODEL_ROTATION);
const HAMMER_GRIP_AXIS = new THREE.Vector3(-.314, 1, -.009).normalize();
const HAMMER_GRIP_ROTATION = new THREE.Quaternion().setFromUnitVectors(HAMMER_MODEL_AXIS, HAMMER_GRIP_AXIS)
  .premultiply(axisRotation(HAMMER_GRIP_AXIS, -.225));

const PROFILES: Readonly<Record<string, GripProfile>> = {
  tool_hammer: {
    pose: 'power', viewRoll: -.12,
    modelContact: HAMMER_MODEL_CENTER, handContact: [-.0812, .002, .0468], modelToHand: HAMMER_GRIP_ROTATION,
    fingers: [[5, 32, 27], [12, 34, 28], [11.5, 31, 27], [4, 25, 24]],
    thumb: [2, -30, 68, 20],
  },
  deck_lantern_item: {
    pose: 'power', viewRoll: -.08,
    modelContact: [0, .232, 0], handContact: [-.082, .005, .037],
    modelToHand: modelBasis(Y_AXIS, X_AXIS, Z_AXIS.clone().negate()),
    fingers: [[15, 36, 26], [16, 38, 26], [15, 36, 25], [13, 30, 23]],
    thumb: [7, -24, 58, 19],
  },
  tool_compass: {
    pose: 'support', viewRoll: .02,
    modelContact: [0, -.045, -.012], handContact: [-.083, .008, .026],
    modelToHand: new THREE.Quaternion(),
    fingers: [[7, 12, 13], [4, 13, 13], [6, 15, 15], [2, 17, 16]],
    thumb: [9, -20, 52, 16],
  },
  plank: {
    pose: 'support', viewRoll: .79,
    modelContact: [.053, -.022, .154], handContact: [-.090, .021, .024],
    modelToHand: modelBasis(Y_AXIS, Z_AXIS, X_AXIS),
    fingers: [[-8, -4, -2], [-10, -6, 0], [-6, -6, 1], [-2, -4, 3]],
    thumb: [12, -9, 12, 0],
  },
  plastic: {
    pose: 'support', viewRoll: .94,
    modelContact: [.017, -.016, -.005], handContact: [-.083, .002, .023],
    modelToHand: cradle,
    fingers: [[9, 13, 14], [5, 11, 13], [4, 16, 16], [4, 20, 20]],
    thumb: [10, -25, 57, 17],
  },
  palm_leaf: {
    pose: 'pinch', viewRoll: .52,
    // The visible first row of the existing leaf is the pinched, thin stem.
    modelContact: [.077, -.014, -.169], handContact: [-.100, .025, .048],
    modelToHand: modelBasis(Z_AXIS, X_AXIS, Y_AXIS).multiply(axisRotation(Y_AXIS, .41)),
    fingers: [[35, 40, 26], [17, 30, 27], [17, 32, 31], [23, 33, 30]],
    thumb: [22, -19, 34, 18],
  },
  stone: {
    pose: 'support', viewRoll: .79,
    modelContact: [0, -.036, 0], handContact: [-.085, -.003, .018],
    modelToHand: cradle,
    fingers: [[11, 21, 17], [10, 22, 22], [9, 24, 22], [8, 25, 25]],
    thumb: [10, -24, 59, 26],
  },
  scrap_metal: {
    pose: 'support', viewRoll: .69,
    modelContact: [0, -.025, -.006], handContact: [-.083, .005, .021],
    modelToHand: cradle,
    fingers: [[15, 22, 20], [10, 25, 20], [10, 27, 23], [9, 27, 24]],
    thumb: [6, -24, 56, 21],
  },
  debug_wand: {
    pose: 'power', viewRoll: -.02,
    modelContact: [0, -.107, 0], handContact: [-.086, .002, .0346],
    modelToHand: new THREE.Quaternion().setFromUnitVectors(Y_AXIS, HAMMER_GRIP_AXIS),
    fingers: [[16, 40, 27], [15, 40, 26], [13, 39, 26], [14, 32, 26]],
    thumb: [4, -26, 61, 22],
  },
};

export function hasItemGrip(itemId: string | null): boolean {
  return itemId !== null && Object.hasOwn(PROFILES, itemId);
}

function gripProfile(itemId: string | null): GripProfile | undefined {
  return itemId && Object.hasOwn(PROFILES, itemId) ? PROFILES[itemId] : undefined;
}

export function gripAnchorForItem(itemId: string): XYZ {
  return gripProfile(itemId)?.modelContact ?? [0, 0, 0];
}

export function gripPoseForItem(itemId: string | null): FirstPersonGripPose {
  return gripProfile(itemId)?.pose ?? 'relaxed';
}

export const VIEW_WRIST_OFFSET = [.091, 0, .029] as const;
const WRIST = new THREE.Vector3(...VIEW_WRIST_OFFSET);
function overlayRollForItem(itemId: string | null): number {
  return gripProfile(itemId)?.viewRoll ?? -.20;
}

// Both cameras use the same hand-local contact and item orientation. Only the
// perspective view adds its own arm framing and roll.
export function alignGripSocket(socket: THREE.Group, itemId: string | null, spec: GenderAnatomySpec,
  overlayScale?: number): void {
  const profile = gripProfile(itemId);
  if (!profile) {
    socket.position.set(0, 0, 0);
    socket.quaternion.identity();
    return;
  }
  const [width, length, depth] = spec.handScale;
  const [x, y, z] = profile.handContact;
  const h = overlayScale ?? 1;
  socket.position.set(x * length * h, y * width * h, z * depth * h);
  socket.quaternion.copy(profile.modelToHand);
  if (overlayScale !== undefined) {
    const roll = axisRotation(X_AXIS, profile.viewRoll);
    socket.position.applyQuaternion(roll).add(WRIST);
    socket.quaternion.premultiply(roll);
  }
}

const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;
const THUMB = 'thumb';
const JOINTS = [1, 2, 3] as const;
type AuthoredPose = ReadonlyMap<string, THREE.Quaternion>;
type AuthoredPoses = Readonly<Record<FirstPersonGripPose, AuthoredPose>>;
const SOURCE_POSE_WEIGHT = { relaxed: .28, power: .82, pinch: .82, support: .72 } as const;
const deg = THREE.MathUtils.degToRad;

interface HandAsset {
  scene: THREE.Group;
  clone: typeof import('three/addons/utils/SkeletonUtils.js').clone;
  alignment: THREE.Matrix4;
  wristProfile: WristProfile;
  authoredPoses: AuthoredPoses;
}

let source: Promise<HandAsset> | undefined;

function findBone(root: THREE.Object3D, name: string): THREE.Bone {
  const bone = root.getObjectByName(name);
  if (!(bone instanceof THREE.Bone)) throw new Error(`Right hand asset lacks ${name}`);
  return bone;
}

function retargetAuthoredPoses(root: THREE.Object3D, alignment: THREE.Matrix4): AuthoredPoses {
  const result = { relaxed: new Map(), power: new Map(), pinch: new Map(), support: new Map() } as
    Record<FirstPersonGripPose, Map<string, THREE.Quaternion>>;
  const basis = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  const mapped = new THREE.Matrix4();
  const delta = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  for (const name of Object.keys(XR_HAND_POSES.relaxed) as (keyof typeof XR_HAND_POSES.relaxed)[]) {
    const bone = findBone(root, name);
    basis.extractRotation(mapped.multiplyMatrices(alignment, bone.matrixWorld));
    inverse.copy(basis).invert();
    for (const pose of Object.keys(result) as FirstPersonGripPose[]) {
      const [x, y, z, w] = XR_HAND_POSES[pose][name];
      delta.set(x, y, z, w).normalize();
      // Both rigs use radians but their finger axes differ. Conjugate the
      // rotation matrices (not quaternions) so reflected import bases also work.
      mapped.makeRotationFromQuaternion(delta).multiply(basis).premultiply(inverse);
      result[pose].set(name, identity.clone().slerp(delta.setFromRotationMatrix(mapped).normalize(), SOURCE_POSE_WEIGHT[pose]).normalize());
    }
  }
  return result;
}

function loadHand(): Promise<HandAsset> {
  return source ??= Promise.all([
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/utils/SkeletonUtils.js'),
  ]).then(async ([{ GLTFLoader }, { clone }]) => {
    const { scene } = await new GLTFLoader().loadAsync(handUrl);
    scene.updateMatrixWorld(true);
    const at = (name: string) => findBone(scene, name).getWorldPosition(new THREE.Vector3());
    const wrist = at('hand_r');
    const x = wrist.clone().sub(at('middle_01_r')).normalize();
    const y = at('index_01_r').sub(at('pinky_01_r'));
    y.addScaledVector(x, -x.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    const alignment = new THREE.Matrix4().makeBasis(x, y, z).setPosition(wrist).invert();
    // The original node has negative parity. Resolve the actual palm via the direction
    // of the curled middle finger, not the name of the node in the file.
    const palmSide = Math.sign(at('middle_03_r').sub(at('middle_01_r')).dot(z)) || 1;
    const worldVertex = new THREE.Vector3();
    let length = 0;
    scene.traverse(node => {
      if (!(node instanceof THREE.SkinnedMesh)) return;
      const count = node.geometry.getAttribute('position').count;
      for (let i = 0; i < count; i++) {
        node.getVertexPosition(i, worldVertex).applyMatrix4(node.matrixWorld).applyMatrix4(alignment);
        length = Math.max(length, -worldVertex.x);
      }
    });
    if (!(length > .05)) throw new Error('Right hand asset has invalid proportions');
    const scale = HAND_LENGTH_M / length;
    // Canonical actual RIGHT hand: fingers -X, thumb +Y; the palm is +Z.
    alignment.premultiply(new THREE.Matrix4().makeScale(scale, scale, scale * palmSide));
    let wristProfile: WristProfile | undefined;
    scene.traverse(node => {
      if (node instanceof THREE.SkinnedMesh) wristProfile = readWristProfile(node, alignment);
    });
    if (!wristProfile) throw new Error('Right hand asset has no wrist section');
    return { scene, clone, alignment, wristProfile, authoredPoses: retargetAuthoredPoses(scene, alignment) };
  }).catch((error: unknown) => {
    source = undefined;
    throw error;
  });
}

export class FirstPersonGrip {
  public readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardMaterial({ color: 0xeec6aa, roughness: .68 });
  private readonly forearmBone = new THREE.Bone();
  private readonly wristMount = new THREE.Bone();
  private skinSleeve?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private wristProfile?: WristProfile;
  private authoredPoses?: AuthoredPoses;
  private anatomy: GenderAnatomySpec = MALE_ANATOMY;
  private height = 1;
  private readonly bind = new Map<string, { bone: THREE.Bone; rotation: THREE.Quaternion }>();
  private readonly skeletons = new Set<THREE.Skeleton>();
  private readonly pickupRotation = new THREE.Quaternion();
  private pickupGrasp = 0;
  private pose: FirstPersonGripPose = 'relaxed';
  private itemId: string | null = null;
  private disposed = false;

  public constructor(private readonly overlay = true, private readonly mirrorLeft = false) {
    this.group.name = overlay ? 'first-person-grip' : 'avatar-rigged-hand';
    this.forearmBone.name = 'hand-forearm-root';
    this.wristMount.name = 'hand-wrist-joint';
    this.forearmBone.add(this.wristMount);
    this.group.add(this.forearmBone);
    if (overlay) this.wristMount.position.copy(WRIST);
    void loadHand().then(({ scene, clone, alignment, wristProfile, authoredPoses }) => {
      if (this.disposed) return;
      const hand = clone(scene);
      const mount = new THREE.Group();
      mount.name = 'first-person-licensed-right-hand';
      mount.matrix.copy(alignment);
      if (this.mirrorLeft) mount.matrix.premultiply(new THREE.Matrix4().makeScale(1, -1, 1));
      mount.matrixAutoUpdate = false;
      for (const digit of [...FINGERS, THUMB]) {
        for (const joint of JOINTS) {
          const name = `${digit}_0${joint}_r`;
          const bone = findBone(hand, name);
          this.bind.set(name, { bone, rotation: bone.quaternion.clone() });
        }
      }
      hand.traverse((node) => {
        if (!(node instanceof THREE.SkinnedMesh)) return;
        node.material = this.material;
        node.frustumCulled = false;
        this.skeletons.add(node.skeleton);
      });
      mount.add(hand);
      this.wristMount.add(mount);
      this.wristProfile = wristProfile;
      this.authoredPoses = authoredPoses;
      this.skinSleeve = new THREE.Mesh(createWristSleeve(this.overlay, this.mirrorLeft), this.material);
      this.skinSleeve.name = this.overlay ? 'first-person-forearm-extension' : 'avatar-wrist-transition';
      this.skinSleeve.frustumCulled = false;
      this.forearmBone.add(this.skinSleeve);
      this.applyPose();
    }).catch((error: unknown) => console.warn('Unable to load first-person right hand', error));
  }

  public setHeldItem(itemId: string | null): void {
    if (this.itemId === itemId) return;
    this.pose = gripPoseForItem(itemId);
    this.itemId = itemId;
    this.applyPose();
  }

  public setPickupGrasp(weight: number): void {
    if (weight === this.pickupGrasp || (weight > 0 && Math.abs(weight - this.pickupGrasp) < .002)) return;
    this.pickupGrasp = weight;
    if (!this.itemId) this.applyDigitPose();
  }

  private applyPose(): void {
    if (this.overlay) this.wristMount.rotation.x = overlayRollForItem(this.itemId);
    this.updateSleeve();
    this.applyDigitPose();
  }

  private applyDigitPose(): void {
    if (this.bind.size === 0) return;
    const profile = gripProfile(this.itemId);
    const authored = this.authoredPoses?.[this.pose];
    for (const [name, { bone, rotation }] of this.bind) {
      bone.quaternion.copy(rotation);
      const override = name.startsWith('thumb') ? profile?.thumb : profile?.fingers;
      const sourceRotation = !override && (this.overlay || profile) && authored?.get(name);
      if (sourceRotation) bone.quaternion.multiply(sourceRotation).normalize();
      if (!profile && this.pickupGrasp > 0) {
        const pinch = this.authoredPoses?.pinch.get(name);
        if (pinch) bone.quaternion.slerp(this.pickupRotation.copy(rotation).multiply(pinch), this.pickupGrasp);
      }
    }

    // Contact-specific fits have precedence over library presets. Applying the
    // generic curls here as well would close through shafts and flat objects.
    if (profile?.fingers) {
      for (const [i, finger] of FINGERS.entries()) {
        for (const [segment, joint] of JOINTS.entries()) {
          const flex = profile.fingers[i]?.[segment];
          if (flex !== undefined) this.bind.get(`${finger}_0${joint}_r`)!.bone.rotateZ(deg(-flex));
        }
      }
    }
    if (profile?.thumb) {
      const base = this.bind.get('thumb_01_r')!.bone;
      base.rotateX(deg(profile.thumb[0]));
      base.rotateZ(deg(profile.thumb[1]));
      base.rotateY(deg(profile.thumb[2]));
      this.bind.get('thumb_02_r')!.bone.rotateZ(deg(profile.thumb[3]));
    }
  }

  private updateSleeve(): void {
    if (!this.skinSleeve || !this.wristProfile) return;
    updateWristSleeve(this.skinSleeve.geometry, this.wristProfile, this.anatomy, this.wristMount, this.height,
      this.overlay, this.mirrorLeft);
  }

  public applyDNA(dna: AvatarDNA): void {
    this.anatomy = dna.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY;
    const [width, length, depth] = this.anatomy.handScale;
    this.material.color.set(dna.face.skinTone);
    this.height = this.overlay ? dna.proportions.heightScale : 1;
    this.wristMount.scale.set(length * this.height, width * this.height, depth * this.height);
    this.updateSleeve();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.clear();
    this.skinSleeve?.geometry.dispose();
    this.material.dispose();
    for (const skeleton of this.skeletons) skeleton.dispose();
    this.skeletons.clear();
    this.bind.clear();
    // The GLB geometry is shared by active instances; never dispose it here.
  }
}
