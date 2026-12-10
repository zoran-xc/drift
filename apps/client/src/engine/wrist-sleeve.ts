import * as THREE from 'three';
import { FOREARM_JOIN_DEPTH, FOREARM_JOIN_SIDES, forearmJoinRing, type GenderAnatomySpec } from './humanoid-anatomy.js';

// A cross-section on the skin side of the source asset's oblique, capped wrist.
const CUT_X = -.021;
const SIDES = FOREARM_JOIN_SIDES;
type Section = { distance: number; width: number; depth: number };
export type WristProfile = { center: THREE.Vector3; radius: readonly number[] };

/** Take the actual outer contour where the continuation joins the licensed hand. */
export function readWristProfile(mesh: THREE.SkinnedMesh, alignment: THREE.Matrix4): WristProfile {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const points = Array.from({ length: position.count }, (_, i) =>
    mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(alignment));
  const index = geometry.getIndex();
  const line: Array<[THREE.Vector3, THREE.Vector3]> = [];
  const count = index?.count ?? points.length;
  for (let i = 0; i < count; i += 3) {
    const cuts: THREE.Vector3[] = [];
    for (let j = 0; j < 3; j++) {
      const k = i + j, n = i + ((j + 1) % 3);
      const a = points[index?.getX(k) ?? k]!, b = points[index?.getX(n) ?? n]!;
      if ((a.x > CUT_X) === (b.x > CUT_X)) continue;
      cuts.push(a.clone().lerp(b, (CUT_X - a.x) / (b.x - a.x)));
    }
    if (cuts.length === 2) line.push([cuts[0]!, cuts[1]!]);
  }
  if (line.length < SIDES) throw new Error('Incomplete anatomical wrist contour');
  const center = new THREE.Box3().setFromPoints(line.flat()).getCenter(new THREE.Vector3());
  const radius = Array.from({ length: SIDES }, (_, i) => {
    const angle = i * 2 * Math.PI / SIDES;
    const y = Math.cos(angle), z = Math.sin(angle);
    let r = 0;
    for (const [a, b] of line) {
      const ay = a.y - center.y, az = a.z - center.z;
      const by = b.y - center.y, bz = b.z - center.z;
      const da = y * az - z * ay, db = y * bz - z * by;
      if ((da > 0) === (db > 0)) continue;
      const t = da / (da - db);
      r = Math.max(r, (ay + t * (by - ay)) * y + (az + t * (bz - az)) * z);
    }
    if (!r) throw new Error('Open anatomical wrist contour');
    return r;
  });
  return { center, radius };
}

function sections(profile: WristProfile, spec: GenderAnatomySpec, overlay: boolean): Section[] {
  const wristY = -(spec.upperArmLen + spec.forearmLen);
  const forearm = spec.armRings.filter(r => r.pos < -spec.upperArmLen).slice(-3).reverse();
  const [a, b, c] = forearm;
  const shape = [
    { distance: profile.center.x, width: 0, depth: 0 },
    { distance: -.014, width: 0, depth: 0 },
    { distance: .004, width: a!.rz, depth: a!.rx * .75 },
    { distance: .024, width: b!.rz, depth: b!.rx },
  ];
  if (overlay) shape.push({ distance: .062, width: .034, depth: .030 },
    { distance: c!.pos - wristY, width: c!.rz, depth: c!.rx },
    { distance: spec.forearmLen, width: .041, depth: .039 });
  else {
    const join = forearmJoinRing(spec);
    shape.push({ distance: .045, width: join.rz * .95, depth: join.rx * .90 },
      { distance: FOREARM_JOIN_DEPTH, width: join.rz, depth: join.rx });
  }
  return shape;
}

export function createWristSleeve(overlay: boolean, mirror: boolean): THREE.BufferGeometry {
  const rings = overlay ? 7 : 6;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rings * SIDES * 3), 3));
  const indices: number[] = [];
  for (let i = 1; i < rings; i++) for (let j = 0; j < SIDES; j++) {
    const p = (i - 1) * SIDES, c = i * SIDES, k = (j + 1) % SIDES;
    if (mirror) indices.push(p + j, c + k, p + k, p + j, c + j, c + k);
    else indices.push(p + j, p + k, c + k, p + j, c + k, c + j);
  }
  geometry.setIndex(indices);
  return geometry;
}

const ARM_AXIS = new THREE.Vector3(.20, -.18, .145).normalize();
const X = new THREE.Vector3(1, 0, 0);
const ARM_BEND = new THREE.Quaternion().setFromUnitVectors(X, ARM_AXIS);
const offset = new THREE.Vector3();
const radial = new THREE.Vector3();
const bend = new THREE.Quaternion();

/** Distal rings follow the wrist joint; progressively hand twist off to the forearm. */
export function updateWristSleeve(geometry: THREE.BufferGeometry, profile: WristProfile, spec: GenderAnatomySpec,
  wrist: THREE.Bone, height: number, overlay: boolean, mirror: boolean): void {
  const positions = geometry.getAttribute('position');
  const anatomy = sections(profile, spec, overlay);
  const twist = wrist.rotation.x;
  for (const [i, section] of anatomy.entries()) {
    const d = section.distance;
    const axialScale = d <= 0 ? wrist.scale.x : height;
    // Move from the palm's tangent to the forearm instead of kinking at the pivot.
    const blend = overlay ? THREE.MathUtils.smoothstep(d, -.016, .076) : 0;
    const mix = THREE.MathUtils.smoothstep(d, -.015, .041);
    const roll = twist * (1 - THREE.MathUtils.smoothstep(d, -.016, .123) * .74);
    bend.identity().slerp(ARM_BEND, blend);
    for (let j = 0; j < SIDES; j++) {
      const angle = j * (2 * Math.PI / SIDES);
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const r = profile.radius[j]!;
      // Nudge only the initial skin ring inside the hand to avoid z-fighting.
      const handY = (profile.center.y + cos * r * .991) * wrist.scale.y;
      const handZ = (profile.center.z + sin * r * .991) * wrist.scale.z;
      const y = THREE.MathUtils.lerp(handY, cos * (section.width || r) * height, mix);
      const z = THREE.MathUtils.lerp(handZ, sin * (section.depth || r) * height, mix);
      const side = mirror ? -y : y;
      const cr = Math.cos(roll), sr = Math.sin(roll);
      radial.set(0, cr * side - sr * z, sr * side + cr * z).applyQuaternion(bend);
      offset.copy(X).lerp(ARM_AXIS, blend).multiplyScalar(d * axialScale).add(wrist.position).add(radial);
      positions.setXYZ(i * SIDES + j, offset.x, offset.y, offset.z);
    }
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}
