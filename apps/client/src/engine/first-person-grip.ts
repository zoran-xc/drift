import * as THREE from 'three';
import type { AvatarDNA } from '@drift/shared';
import handUrl from '../assets/first-person-right-hand.glb?url';

export type FirstPersonGripPose = 'relaxed' | 'power' | 'pinch' | 'support';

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
    const at = (name: string) => findBone(scene, name).getWorldPosition(new THREE.Vector3());
    const wrist = at('hand_r');
    const x = wrist.clone().sub(at('middle_01_r')).normalize();
    const y = at('index_01_r').sub(at('pinky_01_r'));
    y.addScaledVector(x, -x.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    // Grip frame: fingers toward -X, thumb toward +Y, knuckle backs toward +Z.
    const alignment = new THREE.Matrix4().makeBasis(x, y, z).setPosition(wrist).invert();
    alignment.premultiply(new THREE.Matrix4().compose(
      new THREE.Vector3(.091, 0, .029),
      new THREE.Quaternion(),
      new THREE.Vector3().setScalar(.84),
    ));
    return { scene, clone, alignment };
  }).catch((error: unknown) => {
    source = undefined;
    throw error;
  });
}

// The licensed mesh stops at the wrist. This is only the forearm extension
// toward the lower-right viewport edge; it contains no palm or finger geometry.
function forearmGeometry(): THREE.BufferGeometry {
  const sections = [
    [.061, -.003, .023, .024, .015], [.078, -.003, .027, .030, .022],
    [.099, -.011, .032, .028, .022],
    [.129, -.035, .048, .028, .023], [.170, -.075, .075, .032, .028],
    [.220, -.120, .110, .038, .032], [.270, -.173, .150, .039, .033],
    [.319, -.218, .184, .037, .032],
  ] as const;
  const sides = 24;
  const positions: number[] = [];
  const indices: number[] = [];
  for (const [i, [x, y, z, width, depth]] of sections.entries()) {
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
  private readonly forearm = new THREE.Mesh(forearmGeometry(), this.material);
  private readonly bind = new Map<string, { bone: THREE.Bone; rotation: THREE.Quaternion }>();
  private readonly skeletons = new Set<THREE.Skeleton>();
  private pose: FirstPersonGripPose = 'relaxed';
  private disposed = false;

  public constructor() {
    this.group.name = 'first-person-grip';
    this.forearm.name = 'first-person-forearm-extension';
    void loadHand().then(({ scene, clone, alignment }) => {
      if (this.disposed) return;
      const hand = clone(scene);
      const mount = new THREE.Group();
      mount.name = 'first-person-licensed-right-hand';
      mount.matrix.copy(alignment);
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
      this.group.add(this.forearm, mount);
      this.applyPose();
    }).catch((error: unknown) => console.warn('Unable to load first-person right hand', error));
  }

  public setPose(pose: FirstPersonGripPose): void {
    if (this.pose === pose) return;
    this.pose = pose;
    this.applyPose();
  }

  private applyPose(): void {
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

  public applyDNA(dna: AvatarDNA, breadth: number, reach: number): void {
    this.material.color.set(dna.face.skinTone);
    this.group.scale.set(reach, breadth, breadth);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.clear();
    this.forearm.geometry.dispose();
    this.material.dispose();
    for (const skeleton of this.skeletons) skeleton.dispose();
    this.skeletons.clear();
    this.bind.clear();
    // The GLB geometry is shared by active instances; never dispose it here.
  }
}
