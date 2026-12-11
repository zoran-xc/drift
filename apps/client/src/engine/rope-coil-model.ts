import * as THREE from 'three';
import { getSalvageSurface } from './salvage-surfaces.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAIL_SWEEP = .56;
const TAIL_EXTENSION = .004;

function coilCenter(t: number): THREE.Vector3 {
  const wind = Math.min(t / .88, 1);
  const tail = Math.max(0, (t - .88) / .12);
  const angle = Math.PI * 6 * wind + TAIL_SWEEP * tail;
  const radius = .077 + .024 * wind + TAIL_EXTENSION * tail * tail;
  return new THREE.Vector3(Math.cos(angle) * radius, -.025 + .049 * wind - .041 * tail, Math.sin(angle) * radius);
}

/** Three hemp strands wound into a continuous coil with a loose tail. */
export function createRopeCoilModel(castShadow = true) {
  const geometries = [0xc39b66, 0xad824c, 0xd0a979].map((tone, strand) => {
    const points = Array.from({ length: 289 }, (_, i) => {
      const t = i / 288;
      const wind = Math.min(t / .88, 1);
      const angle = Math.PI * 6 * wind + TAIL_SWEEP * Math.max(0, (t - .88) / .12);
      const twist = Math.PI * 2 * (43 * t + strand / 3);
      const cross = .0041 * Math.cos(twist);
      const center = coilCenter(t);
      return center.add(new THREE.Vector3(Math.cos(angle) * cross, .0041 * Math.sin(twist), Math.sin(angle) * cross));
    });
    const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 288, .0039, 5, false);
    const color = new THREE.Color(tone);
    const rgb = new Float32Array(geometry.attributes.position!.count * 3);
    for (let i = 0; i < rgb.length; i += 3) {
      rgb[i] = color.r;
      rgb[i + 1] = color.g;
      rgb[i + 2] = color.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    return geometry;
  });
  const geometry = mergeGeometries(geometries);
  for (const part of geometries) part.dispose();
  geometry.computeBoundingBox();
  const halfHeight = geometry.boundingBox!.getSize(new THREE.Vector3()).y * .5;
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, map: getSalvageSurface('cloth'), roughness: .94 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.name = 'rope-coil';
  const tail = new THREE.Object3D();
  tail.name = 'rope-coil-tail';
  // The live tube starts on this exact centerline and leaves along its tangent.
  tail.position.copy(coilCenter(1)).sub(center);
  const direction = new THREE.Object3D();
  direction.name = 'rope-coil-exit-direction';
  direction.position.copy(coilCenter(1)).sub(coilCenter(.999)).normalize().multiplyScalar(.04);
  tail.add(direction);
  const grip = new THREE.Object3D();
  grip.name = 'rope-coil-grip';
  // The wraps cross the fist here; the rest of the coil hangs from this point.
  grip.position.set(.089, -.002, 0).sub(center);
  group.add(mesh, tail, grip);
  return { group, halfHeight, dispose() { geometry.dispose(); material.dispose(); } };
}
