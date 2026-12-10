import * as THREE from 'three';
import type { AvatarDNA } from '@drift/shared';

export type FirstPersonGripPose = 'relaxed' | 'power' | 'pinch' | 'support';

type Point = readonly [number, number, number];
type Ring = { center: THREE.Vector3; width: number; depth: number };
type Digit = { base: Point; lengths: Point; radius: number; spread: number };

// X points toward the wrist, +Y is the thumb side, and +Z is the back of the hand.
const DIGITS: readonly Digit[] = [
  { base: [-.001, .024, .024], lengths: [.040, .023, .018], radius: .0094, spread: .11 },
  { base: [-.009, .006, .028], lengths: [.044, .026, .020], radius: .0092, spread: .026 },
  { base: [-.006, -.011, .027], lengths: [.041, .024, .018], radius: .0086, spread: -.055 },
  { base: [.003, -.027, .024], lengths: [.032, .019, .015], radius: .0074, spread: -.16 },
];

const POSES = {
  relaxed: { finger: [18, 31, 20], spread: 1, bias: 6,
    thumb: [[.066, .015, .025], [.041, .049, .014], [.019, .051, .000], [.002, .046, -.008]] },
  power: { finger: [44, 61, 28], spread: .22, bias: 5,
    thumb: [[.064, .014, .025], [.040, .046, .003], [.017, .034, -.025], [.005, .018, -.034]] },
  pinch: { finger: [25, 48, 39], spread: .58, bias: 10,
    thumb: [[.065, .014, .024], [.041, .047, .004], [.014, .032, -.024], [-.012, .024, -.034]] },
  support: { finger: [8, 18, 12], spread: .74, bias: 3,
    thumb: [[.065, .015, .026], [.041, .046, .016], [.019, .043, .004], [.004, .042, -.005]] },
} satisfies Record<FirstPersonGripPose, { finger: Point; spread: number; bias: number; thumb: readonly Point[] }>;

const SIDE = new THREE.Vector3(0, 1, 0);
const vector = (p: Point) => new THREE.Vector3(...p);

/** A joined silhouette with flattened, non-circular cross-sections rather than stacked pills. */
function fillSkin(geometry: THREE.BufferGeometry, rings: readonly Ring[], sides: number, tint = 0): void {
  const count = rings.length * sides;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const indices: number[] = [];
  const axis = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const up = new THREE.Vector3();
  for (const [i, ring] of rings.entries()) {
    axis.subVectors(rings[Math.min(i + 1, rings.length - 1)]!.center, rings[Math.max(0, i - 1)]!.center).normalize();
    edge.copy(SIDE).addScaledVector(axis, -SIDE.dot(axis)).normalize();
    up.crossVectors(axis, edge).normalize();
    for (let k = 0; k < sides; k += 1) {
      const angle = k * Math.PI * 2 / sides;
      const s = Math.sin(angle), c = Math.cos(angle);
      const lateral = c * ring.width;
      const height = s * ring.depth;
      const j = (i * sides + k) * 3;
      positions[j] = ring.center.x + lateral * edge.x + height * up.x;
      positions[j + 1] = ring.center.y + lateral * edge.y + height * up.y;
      positions[j + 2] = ring.center.z + lateral * edge.z + height * up.z;
      const warmth = tint * (i / (rings.length - 1)) * (0.65 + 0.35 * Math.abs(s));
      colors[j] = 1;
      colors[j + 1] = 1 - warmth * .17;
      colors[j + 2] = 1 - warmth * .25;
      if (i > 0) {
        const previous = (i - 1) * sides, next = (k + 1) % sides;
        indices.push(previous + k, previous + next, i * sides + next, previous + k, i * sides + next, i * sides + k);
      }
    }
  }
  // The tapered end-rings still get caps, so the silhouette is closed when seen from above.
  const end = (rings.length - 1) * sides;
  for (let k = 1; k < sides - 1; k += 1) indices.push(0, k + 1, k, end, end + k, end + k + 1);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}

function digitRings(points: THREE.Vector3[], radius: number): Ring[] {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return Array.from({ length: 10 }, (_, i) => {
    const t = i / 9;
    // Three finger segments with shallow taper at the joints and a rounded distal pad.
    const pad = [1, 1.02, 1, .95, .95, .88, .88, .78, .60, .10][i]!;
    return { center: curve.getPoint(t), width: radius * pad, depth: radius * pad * .86 };
  });
}

const PALM_ORIGIN = new THREE.Vector3(.041, -.004, .024);

export class FirstPersonGrip {
  public readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardMaterial({ color: 0xeec6aa, vertexColors: true, roughness: .76 });
  private readonly fingers: THREE.Mesh[] = [];
  private readonly thumb: THREE.Mesh;
  private pose?: FirstPersonGripPose;

  public constructor() {
    this.group.name = 'first-person-grip';
    const palm = this.mesh('palm');
    palm.position.copy(PALM_ORIGIN);
    // Same surface all the way from the knuckle shelf to the wrist and tapered forearm.
    const sections = [
      [-.012, -.002, .026, .025, .010],
      [-.001, -.002, .025, .035, .018],
      [.023, -.004, .023, .041, .022],
      [.049, -.006, .021, .037, .022],
      [.074, -.010, .021, .029, .022],
      [.094, -.022, .030, .024, .019],
      [.123, -.043, .048, .025, .023],
      [.166, -.081, .075, .033, .028],
      [.218, -.125, .110, .039, .032],
      [.256, -.162, .143, .040, .033],
      [.284, -.194, .167, .036, .030],
      [.293, -.205, .176, .004, .004],
    ] as const;
    fillSkin(palm.geometry, sections.map(([x, y, z, width, depth]) =>
      ({ center: new THREE.Vector3(x, y, z).sub(PALM_ORIGIN), width, depth })), 20);
    DIGITS.forEach((_, i) => this.fingers.push(this.mesh(`finger-${i + 1}`)));
    this.thumb = this.mesh('thumb');
    this.setPose('relaxed');
  }

  private mesh(name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  public setPose(pose: FirstPersonGripPose): void {
    if (this.pose === pose) return;
    this.pose = pose;
    const { finger: angles, spread, bias, thumb } = POSES[pose];
    for (const [index, { base, lengths, radius, spread: lateral }] of DIGITS.entries()) {
      const finger = this.fingers[index]!;
      finger.position.set(base[0] + (pose === 'power' ? .003 : 0), base[1], base[2]);
      const points = [new THREE.Vector3(.006, 0, 0)];
      let curl = 0;
      for (const [segment, length] of lengths.entries()) {
        const isPinchingIndex = pose === 'pinch' && index === 0;
        curl += THREE.MathUtils.degToRad(angles[segment]! + (segment === 0 ? index * bias : 0) + (isPinchingIndex ? 10 : 0));
        const splay = lateral * spread * (1 - segment * .22);
        points.push(points.at(-1)!.clone().add(new THREE.Vector3(
          -Math.cos(curl) * Math.cos(splay), Math.sin(splay), -Math.sin(curl) * Math.cos(splay),
        ).multiplyScalar(length * (isPinchingIndex ? .91 : 1))));
      }
      finger.geometry.dispose();
      fillSkin(finger.geometry, digitRings(points, radius), 12, .23);
    }
    this.thumb.geometry.dispose();
    fillSkin(this.thumb.geometry, digitRings(thumb.map(vector), .0135), 14, .17);
  }

  public applyDNA(dna: AvatarDNA, breadth: number, reach: number): void {
    this.material.color.set(dna.face.skinTone);
    this.group.scale.set(reach, breadth, breadth);
  }

  public dispose(): void {
    for (const mesh of [...this.fingers, this.thumb, this.group.getObjectByName('palm') as THREE.Mesh]) {
      mesh.geometry.dispose();
    }
    this.material.dispose();
  }
}
