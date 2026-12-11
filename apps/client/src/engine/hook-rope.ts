import * as THREE from 'three';
import { getSalvageSurface } from './salvage-surfaces.js';

const SEGMENTS = 28;
const SIDES = 6;
const RADIUS = .012;
const SIDES_AROUND = Array.from({ length: SIDES + 1 }, (_, i) => {
  const angle = i / SIDES * Math.PI * 2;
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
});

/** Reuses the hemp coil material and a low-poly tube; endpoints can move without rebuilding geometry. */
export class HookRope {
  private readonly positions = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 1) * (SIDES + 1) * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly normals = new THREE.BufferAttribute(new Float32Array(this.positions.array.length), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly uv = new THREE.BufferAttribute(new Float32Array(this.positions.count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private readonly position = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly binormal = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();
  private readonly entryCorrection = new THREE.Vector3();
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

  constructor(radius = RADIUS) {
    this.radius = radius;
    const rows = SIDES + 1;
    const indices: number[] = [];
    for (let row = 0; row < SEGMENTS; row++) {
      for (let i = 0; i < SIDES; i++) {
        const a = row * rows + i, b = a + rows;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', this.positions).setAttribute('normal', this.normals).setAttribute('uv', this.uv)
      .setIndex(indices);
    const hemp = getSalvageSurface('cloth');
    const material = new THREE.MeshStandardMaterial({ color: 0xc39b66, map: hemp, bumpMap: hemp, bumpScale: .0014, roughness: .94 });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'hook-rope';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  private readonly radius: number;

  update(a: THREE.Vector3, b: THREE.Vector3, sag: number, exit?: THREE.Vector3): void {
    this.delta.subVectors(b, a);
    const length = this.delta.length();
    this.mesh.visible = length > .001;
    if (!this.mesh.visible) return;
    // Sag is world-down, never camera-relative; the curve meets both moving anchors exactly.
    const hasExit = exit && exit.lengthSq() > 1e-8;
    const lead = Math.min(.42, .24 / length);
    if (hasExit) {
      this.entryCorrection.copy(exit).setLength(length).sub(this.delta);
      this.entryCorrection.y += 4 * sag;
    }
    for (let row = 0; row <= SEGMENTS; row++) {
      // Reserve samples for the hand join even on a long cast.
      const t = !hasExit ? row / SEGMENTS : row <= 5
        ? lead * row / 5
        : lead + (1 - lead) * (row - 5) / (SEGMENTS - 5);
      this.position.copy(a).addScaledVector(this.delta, t);
      this.position.y -= 4 * sag * t * (1 - t);
      this.tangent.copy(this.delta);
      this.tangent.y += 4 * sag * (2 * t - 1);
      // Correct the short lead-in only: match the braid's direction at its
      // exit and blend both position and tangent back to the sagging main span.
      if (hasExit && t < lead) {
        const u = t / lead;
        this.position.addScaledVector(this.entryCorrection, t * (1 - u) ** 2);
        this.tangent.addScaledVector(this.entryCorrection, (1 - u) * (1 - 3 * u));
      }
      if (this.tangent.lengthSq() < 1e-10) this.tangent.copy(this.delta);
      this.binormal.set(this.tangent.z, 0, -this.tangent.x);
      if (this.binormal.lengthSq() < 1e-10) this.binormal.set(1, 0, 0);
      else this.binormal.normalize();
      const radius = hasExit ? THREE.MathUtils.lerp(.008, this.radius, Math.min(1, length * t / .12)) : this.radius;
      this.across.crossVectors(this.binormal, this.tangent).normalize();
      for (let i = 0; i <= SIDES; i++) {
        const { cos, sin } = SIDES_AROUND[i]!;
        const v = row * (SIDES + 1) + i;
        this.normal.copy(this.across).multiplyScalar(cos).addScaledVector(this.binormal, sin);
        this.normals.setXYZ(v, this.normal.x, this.normal.y, this.normal.z);
        this.positions.setXYZ(v, this.position.x + this.normal.x * radius,
          this.position.y + this.normal.y * radius, this.position.z + this.normal.z * radius);
        this.uv.setXY(v, length * t * 7, i / SIDES);
      }
    }
    this.positions.needsUpdate = this.normals.needsUpdate = this.uv.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
