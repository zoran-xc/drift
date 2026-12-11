import * as THREE from 'three';
import { PLASTIC_HOOK_ID, type AvatarDNA } from '@drift/shared';
import handUrl from '../assets/first-person-right-hand.glb?url';
import { HAND_GRIP_SHAPES, SKIN_SURFACE, type HandGripShape } from './hand-grip-shapes.js';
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

// Preserve the existing bevelled hammer grip through all avatar poses.
const HAMMER_MODEL_ROTATION = new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, -.28, -.14));
const HAMMER_MODEL_CENTER = new THREE.Vector3(.004, 0, -.017).applyQuaternion(HAMMER_MODEL_ROTATION)
  .add(new THREE.Vector3(.012, -.010, -.056)).toArray();
const HAMMER_MODEL_AXIS = Y_AXIS.clone().applyQuaternion(HAMMER_MODEL_ROTATION);
const HAMMER_GRIP_AXIS = new THREE.Vector3(-.314, 1, -.009).normalize();
const HAMMER_GRIP_ROTATION = new THREE.Quaternion().setFromUnitVectors(HAMMER_MODEL_AXIS, HAMMER_GRIP_AXIS)
  .premultiply(axisRotation(HAMMER_GRIP_AXIS, -.225));

const PROFILES: Readonly<Record<string, GripProfile>> = {
  tool_hammer: {
    pose: 'power',
    modelContact: HAMMER_MODEL_CENTER, handContact: [-.0812, .002, .0468], modelToHand: HAMMER_GRIP_ROTATION,
    fingers: [[5, 32, 27], [12, 34, 28], [11.5, 31, 27], [4, 25, 24]],
    thumb: [2, -30, 68, 20],
  },
  plank: {
    pose: 'support',
    modelContact: [.053, -.022, .154], handContact: [-.090, .021, .024],
    modelToHand: modelBasis(Y_AXIS, Z_AXIS, X_AXIS),
    fingers: [[-8, -4, -2], [-10, -6, 0], [-6, -6, 1], [-2, -4, 3]],
    thumb: [12, -9, 12, 0],
  },
  plastic: {
    pose: 'support',
    modelContact: [.017, -.025, -.005], handContact: [-.083, .002, .023],
    modelToHand: cradle,
    fingers: [[9, 13, 14], [5, 11, 13], [4, 16, 16], [4, 20, 20]],
    thumb: [10, -25, 57, 17],
  },
  scrap: { pose: 'support', modelContact: [0, -.031, 0], handContact: [-.083, .004, .034], modelToHand: cradle },
  nail: { pose: 'pinch', modelContact: [.020, 0, -.056], handContact: [-.100, .025, .048], modelToHand: cradle },
  stone: { pose: 'support', modelContact: [0, -.04, 0], handContact: [-.083, .004, .034], modelToHand: cradle },
  plastic_cup: { pose: 'power', modelContact: [.062, 0, 0], handContact: [-.084, .004, .048], modelToHand: cradle },
  cooked_potato: { pose: 'support', modelContact: [0, -.041, 0], handContact: [-.083, .004, .034], modelToHand: cradle },
  cooked_beet: { pose: 'support', modelContact: [0, -.041, 0], handContact: [-.083, .004, .034], modelToHand: cradle },
  raw_potato: { pose: 'support', modelContact: [0, -.053, 0], handContact: [-.083, .004, .034], modelToHand: cradle },
  raw_beet: { pose: 'support', modelContact: [0, -.060, 0], handContact: [-.083, .004, .034], modelToHand: cradle },
  cloth: { pose: 'pinch', modelContact: [.072, 0, -.050], handContact: [-.100, .025, .048], modelToHand: cradle },
  [PLASTIC_HOOK_ID]: {
    pose: 'power',
    modelContact: [-.099, 0, -.034], handContact: [-.081, .002, .047],
    modelToHand: modelBasis(Y_AXIS, Z_AXIS.clone().negate(), X_AXIS.clone().negate()),
  },
  rope: {
    pose: 'power',
    modelContact: [-.114, .013, 0], handContact: [-.081, .002, .047],
    modelToHand: axisRotation(Y_AXIS, Math.PI),
  },
  palm_leaf: {
    pose: 'pinch',
    // The visible first row of the existing leaf is the pinched, thin stem.
    modelContact: [.077, -.014, -.169], handContact: [-.100, .025, .048],
    modelToHand: modelBasis(Z_AXIS, X_AXIS, Y_AXIS).multiply(axisRotation(Y_AXIS, .41)),
    fingers: [[35, 40, 26], [17, 30, 27], [17, 32, 31], [23, 33, 30]],
    thumb: [22, -19, 34, 18],
  },
};

export function hasItemGrip(itemId: string | null): boolean {
  return !!gripProfile(itemId);
}

function gripProfile(itemId: string | null): GripProfile | undefined {
  if (itemId === 'plastic_cup_salt' || itemId === 'plastic_cup_fresh') return PROFILES.plastic_cup;
  return itemId && Object.hasOwn(PROFILES, itemId) ? PROFILES[itemId] : undefined;
}

export function gripAnchorForItem(itemId: string): XYZ {
  return gripProfile(itemId)?.modelContact ?? [0, 0, 0];
}

export function gripPoseForItem(itemId: string | null): FirstPersonGripPose {
  return gripProfile(itemId)?.pose ?? 'relaxed';
}

// Item contact is expressed once in the world avatar's wrist frame.
export function alignGripSocket(socket: THREE.Group, itemId: string | null, spec: GenderAnatomySpec): void {
  const profile = gripProfile(itemId);
  if (!profile) {
    socket.position.set(0, 0, 0);
    socket.quaternion.identity();
    return;
  }
  const [width, length, depth] = spec.handScale;
  const [x, y, z] = profile.handContact;
  socket.position.set(x * length, y * width, z * depth);
  socket.quaternion.copy(profile.modelToHand);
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
  private readonly material = new THREE.MeshStandardMaterial({ color: 0xeec6aa, ...SKIN_SURFACE });
  private readonly forearmBone = new THREE.Bone();
  private readonly wristMount = new THREE.Bone();
  private skinSleeve?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private wristProfile?: WristProfile;
  private authoredPoses?: AuthoredPoses;
  private anatomy: GenderAnatomySpec = MALE_ANATOMY;
  private readonly bind = new Map<string, { bone: THREE.Bone; rotation: THREE.Quaternion }>();
  private readonly skeletons = new Set<THREE.Skeleton>();
  private readonly pickupRotation = new THREE.Quaternion();
  private pickupGrasp = 0;
  private pose: FirstPersonGripPose = 'relaxed';
  private itemId: string | null = null;
  private shapeOverride: HandGripShape | null = null;
  private disposed = false;

  public constructor(private readonly mirrorLeft = false) {
    this.group.name = 'avatar-rigged-hand';
    this.forearmBone.name = 'hand-forearm-root';
    this.wristMount.name = 'hand-wrist-joint';
    this.forearmBone.add(this.wristMount);
    this.group.add(this.forearmBone);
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
      this.skinSleeve = new THREE.Mesh(createWristSleeve(this.mirrorLeft), this.material);
      this.skinSleeve.name = 'avatar-wrist-transition';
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

  public setGripShape(shape: HandGripShape | null): void {
    if (shape === this.shapeOverride) return;
    this.shapeOverride = shape;
    this.applyDigitPose();
  }

  public setPickupGrasp(weight: number): void {
    if (weight === this.pickupGrasp || (weight > 0 && Math.abs(weight - this.pickupGrasp) < .002)) return;
    this.pickupGrasp = weight;
    if (!this.itemId) this.applyDigitPose();
  }

  private applyPose(): void {
    this.updateSleeve();
    this.applyDigitPose();
  }

  private applyDigitPose(): void {
    if (this.bind.size === 0) return;
    const profile = gripProfile(this.itemId);
    const shape = this.shapeOverride ? HAND_GRIP_SHAPES[this.shapeOverride]
      : profile?.pose === 'power' && !profile.fingers ? HAND_GRIP_SHAPES.hollow
      : profile?.pose === 'support' && !profile.fingers ? HAND_GRIP_SHAPES.cup : undefined;
    const fingers = shape?.fingers ?? profile?.fingers;
    const thumb = shape?.thumb ?? profile?.thumb;
    const authored = this.authoredPoses?.[this.pose];
    for (const [name, { bone, rotation }] of this.bind) {
      bone.quaternion.copy(rotation);
      const override = name.startsWith('thumb') ? thumb : fingers;
      const sourceRotation = !override && profile && authored?.get(name);
      if (sourceRotation) bone.quaternion.multiply(sourceRotation).normalize();
      if (!profile && !shape && this.pickupGrasp > 0) {
        const pinch = this.authoredPoses?.pinch.get(name);
        if (pinch) bone.quaternion.slerp(this.pickupRotation.copy(rotation).multiply(pinch), this.pickupGrasp);
      }
    }

    // Contact-specific fits have precedence over library presets. Applying the
    // generic curls here as well would close through shafts and flat objects.
    if (fingers) {
      for (const [i, finger] of FINGERS.entries()) {
        for (const [segment, joint] of JOINTS.entries()) {
          const flex = fingers[i]?.[segment];
          if (flex !== undefined) this.bind.get(`${finger}_0${joint}_r`)!.bone.rotateZ(deg(-flex));
        }
      }
    }
    if (thumb) {
      const base = this.bind.get('thumb_01_r')!.bone;
      base.rotateX(deg(thumb[0]));
      base.rotateZ(deg(thumb[1]));
      base.rotateY(deg(thumb[2]));
      this.bind.get('thumb_02_r')!.bone.rotateZ(deg(thumb[3]));
    }
  }

  private updateSleeve(): void {
    if (!this.skinSleeve || !this.wristProfile) return;
    updateWristSleeve(this.skinSleeve.geometry, this.wristProfile, this.anatomy, this.wristMount, this.mirrorLeft);
  }

  public applyDNA(dna: AvatarDNA): void {
    this.anatomy = dna.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY;
    const [width, length, depth] = this.anatomy.handScale;
    this.material.color.set(dna.face.skinTone);
    this.wristMount.scale.set(length, width, depth);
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
