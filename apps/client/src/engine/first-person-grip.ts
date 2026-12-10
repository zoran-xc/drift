import * as THREE from 'three';
import type { AvatarDNA, AvatarGender } from '@drift/shared';
import handUrl from '../assets/first-person-right-hand.glb?url';
import { FEMALE_ANATOMY, MALE_ANATOMY, HAND_LENGTH_M, type GenderAnatomySpec } from './humanoid-anatomy.js';

export type FirstPersonGripPose = 'relaxed' | 'power' | 'pinch' | 'support';

// Contact point on the existing 3D item's surface, in its own model coordinates.
const GRIP_POINTS: Readonly<Record<string, readonly [number, number, number]>> = {
  tool_hammer: [0.012, -0.010, -0.056],
  plank: [0.057, -0.116, -0.117],
  plastic: [0.055, -0.020, -0.065],
  palm_leaf: [0.012, -0.035, -0.067],
  crate_block: [0.085, -0.095, 0.000],
  foundation_block: [0.085, -0.032, -0.020],
  pillar_block: [0.044, -0.042, -0.071],
};
const DEFAULT_GRIP_POINT = [0.012, -0.010, -0.056] as const;
export function gripAnchorForItem(itemId: string): readonly [number, number, number] {
  return GRIP_POINTS[itemId] ?? DEFAULT_GRIP_POINT;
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
    return { scene, clone, alignment };
  }).catch((error: unknown) => {
    source = undefined;
    throw error;
  });
}

// The licensed mesh stops at the wrist. This is only the forearm extension
// toward the lower-right viewport edge; it contains no palm or finger geometry.
function forearmGeometry(spec: GenderAnatomySpec): THREE.BufferGeometry {
  const wristY = -(spec.upperArmLen + spec.forearmLen);
  const sections = spec.armRings
    .filter(ring => ring.pos <= -spec.upperArmLen + 1e-7)
    .map(ring => [ring.pos - wristY, ring.rx, ring.rz] as const)
    .reverse();
  const first = sections[0]!;
  // A short hidden taper overlaps the licensed mesh’s cut wrist edge.
  sections.unshift([-.030, first[1] * .90, first[2] * .63]);
  const direction = new THREE.Vector3(.20, -.18, .145).normalize();
  const sides = 24;
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [i, [distance, width, depth]] of sections.entries()) {
    const { x, y, z } = WRIST.clone().addScaledVector(direction, distance);
    for (let j = 0; j < sides; j++) {
      const angle = j * Math.PI * 2 / sides;
      positions.push(x, y + width * Math.cos(angle), z + depth * Math.sin(angle));
      if (i === 0) continue;
      const p = (i - 1) * sides, c = i * sides, next = (j + 1) % sides;
      indices.push(p + j, p + next, c + next, p + j, c + next, c + j);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export class FirstPersonGrip {
  public readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardMaterial({ color: 0xeec6aa, roughness: .76 });
  private readonly forearm: THREE.Mesh | null;
  private readonly armGeometry = new Map<AvatarGender, THREE.BufferGeometry>();
  private readonly wristMount = new THREE.Group();
  private readonly bind = new Map<string, { bone: THREE.Bone; rotation: THREE.Quaternion }>();
  private readonly skeletons = new Set<THREE.Skeleton>();
  private pose: FirstPersonGripPose = 'relaxed';
  private disposed = false;

  public constructor(private readonly overlay = true, private readonly mirrorLeft = false) {
    this.group.name = overlay ? 'first-person-grip' : 'avatar-rigged-hand';
    this.forearm = overlay ? new THREE.Mesh(this.getArmGeometry(MALE_ANATOMY), this.material) : null;
    if (this.forearm) this.forearm.name = 'first-person-forearm-extension';
    if (overlay) this.wristMount.position.copy(WRIST);
    void loadHand().then(({ scene, clone, alignment }) => {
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
      if (this.forearm) this.group.add(this.forearm);
      this.group.add(this.wristMount);
      this.applyPose();
    }).catch((error: unknown) => console.warn('Unable to load first-person right hand', error));
  }

  public setPose(pose: FirstPersonGripPose): void {
    if (this.pose === pose) return;
    this.pose = pose;
    this.applyPose();
  }

  private applyPose(): void {
    if (this.overlay) this.wristMount.rotation.x = OVERLAY_ROLL[this.pose];
    if (this.bind.size === 0) return;
    const { fingers, outerCurl, thumb } = POSES[this.pose];
    for (const { bone, rotation } of this.bind.values()) bone.quaternion.copy(rotation);
    for (const [i, finger] of FINGERS.entries()) {
      for (const [segment, joint] of JOINTS.entries()) {
        const flex = fingers[segment]! + (segment === 0 ? i * outerCurl : 0);
        this.bind.get(`${finger}_0${joint}_r`)!.bone.rotateZ(deg(-flex));
      }
    }
    const base = this.bind.get('thumb_01_r')!.bone;
    base.rotateX(deg(thumb[0]));
    base.rotateZ(deg(thumb[1]));
    base.rotateY(deg(thumb[2]));
    this.bind.get('thumb_02_r')!.bone.rotateZ(deg(thumb[3]));
  }

  private getArmGeometry(spec: GenderAnatomySpec): THREE.BufferGeometry {
    let geometry = this.armGeometry.get(spec.gender);
    if (!geometry) {
      geometry = forearmGeometry(spec);
      this.armGeometry.set(spec.gender, geometry);
    }
    return geometry;
  }

  public applyDNA(dna: AvatarDNA): void {
    const spec = dna.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY;
    const [width, length, depth] = spec.handScale;
    this.material.color.set(dna.face.skinTone);
    const height = this.overlay ? dna.proportions.heightScale : 1;
    this.wristMount.scale.set(length * height, width * height, depth * height);
    if (this.forearm) {
      // Keep the visible arm length on the same skeleton calibration as third person.
      this.forearm.geometry = this.getArmGeometry(spec);
      this.forearm.scale.setScalar(height);
      this.forearm.position.copy(WRIST).multiplyScalar(1 - height);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.clear();
    for (const geometry of this.armGeometry.values()) geometry.dispose();
    this.armGeometry.clear();
    this.material.dispose();
    for (const skeleton of this.skeletons) skeleton.dispose();
    this.skeletons.clear();
    this.bind.clear();
    // The GLB geometry is shared by active instances; never dispose it here.
  }
}
