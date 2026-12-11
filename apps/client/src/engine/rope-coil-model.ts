import * as THREE from 'three';
import { getSalvageSurface } from './salvage-surfaces.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Three hemp strands wound into a continuous coil with a loose tail. */
export function createRopeCoilModel(castShadow = true) {
  const geometries = [0xc39b66, 0xad824c, 0xd0a979].map((tone, strand) => {
    const points = Array.from({ length: 289 }, (_, i) => {
      const t = i / 288;
      const wind = Math.min(t / .88, 1);
      const tail = Math.max(0, (t - .88) / .12);
      const angle = Math.PI * 6 * wind + .48 * tail;
      const twist = Math.PI * 2 * (43 * t + strand / 3);
      const radius = .077 + .024 * wind + .039 * tail * tail + .0041 * Math.cos(twist);
      return new THREE.Vector3(Math.cos(angle) * radius,
        -.025 + .049 * wind - .041 * tail + .0041 * Math.sin(twist), Math.sin(angle) * radius);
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
  // Center of the three strands at the end of the loose tail.
  tail.position.set(.14 * Math.cos(.48), -.017, .14 * Math.sin(.48)).sub(center);
  group.add(mesh, tail);
  return { group, halfHeight, dispose() { geometry.dispose(); material.dispose(); } };
}
