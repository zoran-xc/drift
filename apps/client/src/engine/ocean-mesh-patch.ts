import * as THREE from 'three';

// The ocean meshes are centered on (or snapped within four metres of) the eye.
export function createOceanMeshPatch(geometry: THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const remap = new Map<number, number>();
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    const a = index?.getX(i) ?? i;
    const b = index?.getX(i + 1) ?? i + 1;
    const c = index?.getX(i + 2) ?? i + 2;
    if ([a, b, c].every(j => Math.abs(positions.getX(j)) > radius || Math.abs(positions.getZ(j)) > radius)) continue;
    for (const j of [a, b, c]) {
      let mapped = remap.get(j);
      if (mapped === undefined) {
        mapped = vertices.length / 3;
        remap.set(j, mapped);
        vertices.push(positions.getX(j), positions.getY(j), positions.getZ(j));
      }
      triangles.push(mapped);
    }
  }
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  patch.setIndex(triangles);
  return patch;
}
