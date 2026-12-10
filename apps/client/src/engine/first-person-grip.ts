import * as THREE from 'three';
import type { AvatarDNA } from '@drift/shared';
import handUrl from '../assets/first-person-right-hand.glb?url';
import { createWristSleeve, readWristProfile, updateWristSleeve, type WristProfile } from './wrist-sleeve.js';
import { FEMALE_ANATOMY, MALE_ANATOMY, HAND_LENGTH_M, type GenderAnatomySpec } from './humanoid-anatomy.js';

export type StudioGripAngle = 'palm' | 'thumb' | 'back' | 'fingers';
export type FirstPersonGripPose = 'relaxed' | 'power' | 'pinch' | 'support';

// Contact point on the existing 3D item's surface, in its own model coordinates.
const GRIP_POINTS: Readonly<Record<string, readonly [number, number, number]>> = {
  plank: [0.057, -0.116, -0.117],
  plastic: [0.055, -0.020, -0.065],
  palm_leaf: [0.012, -0.035, -0.067],
  crate_block: [0.085, -0.095, 0.000],
  foundation_block: [0.085, -0.032, -0.020],
  pillar_block: [0.044, -0.042, -0.071],
};
const DEFAULT_GRIP_POINT = [0.012, -0.010, -0.056] as const;
// Held hammer's handle center and long axis in its rendered model frame.
// The old .012/-.010/-.056 reference is the contacted surface, not the shaft center.
const HAMMER_MODEL_ROTATION = new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, -.28, -.14));
const HAMMER_MODEL_CENTER = new THREE.Vector3(.004, 0, -.017).applyQuaternion(HAMMER_MODEL_ROTATION)
  .add(new THREE.Vector3(.012, -.010, -.056)).toArray();
const HAMMER_MODEL_AXIS = new THREE.Vector3(0, 1, 0).applyQuaternion(HAMMER_MODEL_ROTATION);
const HAMMER_GRIP_CENTER = new THREE.Vector3(-.0812, .002, .0468);
const HAMMER_GRIP_AXIS = new THREE.Vector3(-.314, 1, -.009).normalize();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const HAMMER_GRIP_ROTATION = new THREE.Quaternion().setFromUnitVectors(HAMMER_MODEL_AXIS, HAMMER_GRIP_AXIS)
  .premultiply(new THREE.Quaternion().setFromAxisAngle(HAMMER_GRIP_AXIS, -.225));
// Fitted against the bevelled wooden shaft, in order from the proximal joint
// to the distal joint. The thumb opposes the curled digits, not the handle edge.
const HAMMER_FINGERS = [[5, 32, 27], [12, 34, 28], [11.5, 31, 27], [4, 25, 24]] as const;
const HAMMER_THUMB = [2, -30, 68, 20] as const;

export function gripAnchorForItem(itemId: string): readonly [number, number, number] {
  return itemId === 'tool_hammer' ? HAMMER_MODEL_CENTER : GRIP_POINTS[itemId] ?? DEFAULT_GRIP_POINT;
}

const GRIP_POSES: Readonly<Record<string, FirstPersonGripPose>> = {
  tool_hammer: 'power', pillar_block: 'power',
  plastic: 'pinch', palm_leaf: 'pinch',
  plank: 'support', foundation_block: 'support', crate_block: 'support',
};
export function gripPoseForItem(itemId: string | null): FirstPersonGripPose {
  return itemId ? GRIP_POSES[itemId] ?? 'power' : 'relaxed';
}

export const VIEW_WRIST_OFFSET = [.091, 0, .029] as const;
const WRIST = new THREE.Vector3(...VIEW_WRIST_OFFSET);
// Empty hand shows the palm; holding poses keep their item-facing orientation.
const OVERLAY_ROLL = { relaxed: -.20, power: Math.PI, pinch: Math.PI - .10, support: Math.PI + .08 } as const;
function overlayRollForItem(itemId: string | null): number {
  return itemId === 'tool_hammer' ? -.12 : OVERLAY_ROLL[gripPoseForItem(itemId)];
}

// Both views solve the same tool-to-hand transform. For the overlay only, place
// the solved contact relative to its camera wrist; the world avatar uses its real wrist.
export function alignGripSocket(socket: THREE.Group, itemId: string | null, spec: GenderAnatomySpec,
  overlayScale?: number): void {
  if (itemId === 'tool_hammer') {
    const [width, length, depth] = spec.handScale;
    const h = overlayScale ?? 1;
    socket.position.set(HAMMER_GRIP_CENTER.x * length * h, HAMMER_GRIP_CENTER.y * width * h,
      HAMMER_GRIP_CENTER.z * depth * h);
    socket.quaternion.copy(HAMMER_GRIP_ROTATION);
    if (overlayScale !== undefined) {
      const roll = new THREE.Quaternion().setFromAxisAngle(X_AXIS, overlayRollForItem(itemId));
      socket.position.applyQuaternion(roll).add(WRIST);
      socket.quaternion.premultiply(roll);
    }
    return;
  }
  if (overlayScale !== undefined) {
    socket.position.set(0, 0, 0);
    socket.quaternion.identity();
    return;
  }
  const [width, length, depth] = spec.handScale;
  socket.rotation.set(-overlayRollForItem(itemId), 0, 0);
  socket.position.copy(WRIST).negate().applyQuaternion(socket.quaternion);
  socket.position.set(socket.position.x * length, socket.position.y * width, socket.position.z * depth);
}

const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;
const THUMB = 'thumb';
const JOINTS = [1, 2, 3] as const;
// Asset bind pose is a gently curved hand. Angles here are offsets from it.
const POSES = {
  relaxed: { fingers: [0, 0, 0], outerCurl: 0, thumb: [0, 0, 0, 0] },
  power: { fingers: [32, 43, 16], outerCurl: 4, thumb: [10, -25, 50, 30] },
  pinch: { fingers: [28, 38, 18], outerCurl: -5, thumb: [30, -10, 0, -20] },
  support: { fingers: [-6, -5, -3], outerCurl: 2, thumb: [8, 0, 0, 0] },
} as const;
const deg = THREE.MathUtils.degToRad;

interface HandAsset {
  scene: THREE.Group;
  clone: typeof import('three/addons/utils/SkeletonUtils.js').clone;
  alignment: THREE.Matrix4;
  wristProfile: WristProfile;
}

let source: Promise<HandAsset> | undefined;

function findBone(root: THREE.Object3D, name: string): THREE.Bone {
  const bone = root.getObjectByName(name);
  if (!(bone instanceof THREE.Bone)) throw new Error(`Right hand asset lacks ${name}`);
  return bone;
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
    return { scene, clone, alignment, wristProfile };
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
  private anatomy: GenderAnatomySpec = MALE_ANATOMY;
  private height = 1;
  private readonly bind = new Map<string, { bone: THREE.Bone; rotation: THREE.Quaternion }>();
  private readonly skeletons = new Set<THREE.Skeleton>();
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
    void loadHand().then(({ scene, clone, alignment, wristProfile }) => {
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

  private applyPose(): void {
    if (this.overlay) this.wristMount.rotation.x = overlayRollForItem(this.itemId);
    this.updateSleeve();
    if (this.bind.size === 0) return;
    const { fingers, outerCurl, thumb } = POSES[this.pose];
    const hammer = this.itemId === 'tool_hammer';
    const thumbAngles = hammer ? HAMMER_THUMB : thumb;
    for (const { bone, rotation } of this.bind.values()) bone.quaternion.copy(rotation);
    for (const [i, finger] of FINGERS.entries()) {
      for (const [segment, joint] of JOINTS.entries()) {
        const flex = hammer ? HAMMER_FINGERS[i]![segment]! : fingers[segment]! + (segment === 0 ? i * outerCurl : 0);
        this.bind.get(`${finger}_0${joint}_r`)!.bone.rotateZ(deg(-flex));
      }
    }
    const base = this.bind.get('thumb_01_r')!.bone;
    base.rotateX(deg(thumbAngles[0]));
    base.rotateZ(deg(thumbAngles[1]));
    base.rotateY(deg(thumbAngles[2]));
    this.bind.get('thumb_02_r')!.bone.rotateZ(deg(thumbAngles[3]));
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
