import * as THREE from 'three';
import { getSalvageSurface } from './salvage-surfaces.js';

type Point = readonly [number, number];

// Draft the profile in length/offset coordinates, then put its thickness across the hand.
function plate(points: readonly Point[], thickness: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([x, z], i) => i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness, bevelEnabled: true, bevelSegments: 2, bevelSize: bevel, bevelThickness: bevel,
  });
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3.2, uv.getY(i) * 3.2);
  return geometry.translate(0, 0, -thickness / 2).rotateX(Math.PI / 2);
}

/** +X runs from the grip to the head. +Z is the direction the lip folds around its target. */
export function createPlasticHookModel(castShadow = true) {
  const group = new THREE.Group();
  group.name = 'plastic-hook';
  const material = (kind: Parameters<typeof getSalvageSurface>[0], color: number, roughness: number, bumpScale: number) => {
    const map = getSalvageSurface(kind);
    return new THREE.MeshStandardMaterial({ color, map, bumpMap: map, bumpScale, roughness });
  };
  const wood = material('bark', 0xb79b6e, .91, .0018);
  const strap = material('plastic', 0x303e46, .77, .0011);
  const head = material('plastic', 0xe47832, .69, .0017);
  const fabric = material('cloth', 0xc6d1cc, .94, .0014);
  const fastener = material('metal', 0x959998, .67, .0008);
  const meshes: THREE.Mesh[] = [];
  function add(name: string, geometry: THREE.BufferGeometry, surface: THREE.Material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, surface);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    group.add(mesh);
  }
  // The wood is the handle. The pale wrap is on the offset spine, not a float.
  add('hook-wood-grip', new THREE.CylinderGeometry(.021, .018, .179, 9).rotateZ(-Math.PI / 2), wood, -.087, 0, -.034);
  add('hook-offset-spine', plate([
    [-.016, -.012], [.037, -.120], [.061, -.135], [.292, -.126],
    [.323, -.100], [.361, -.032], [.323, -.012], [.288, -.056],
    [.069, -.061], [.020, -.001], [-.014, .002],
  ], .045, .006), strap);
  add('hook-woven-wrap', plate([
    [.091, -.140], [.291, -.131], [.297, -.058], [.086, -.066],
  ], .053, .005), fabric);
  add('hook-flat-beak', plate([
    [.334, -.120], [.387, -.135], [.413, -.115], [.394, -.037],
    [.367, .072], [.324, .133], [.270, .157], [.247, .145],
    [.251, .129], [.294, .105], [.318, .048], [.324, -.047],
  ], .032, .0045), head);
  for (const sign of [-1, 1]) for (const [x, z] of [[.014, -.026], [.033, -.052], [.320, -.073], [.337, -.086]] as const) {
    add('hook-spine-rivet', new THREE.CylinderGeometry(.0061, .0061, .003, 9), fastener, x, sign * .029, z);
  }
  const eyeX = -.181;
  add('hook-cord-eye', new THREE.TorusGeometry(.012, .004, 6, 14).rotateX(Math.PI / 2), fastener, eyeX, 0, -.034);
  const tail = new THREE.Object3D();
  tail.name = 'hook-rope-tail';
  tail.position.set(eyeX - .012, 0, -.034);
  // Keep the palm fit unchanged while tuning the hook-to-hand ratio.
  const gripCenter = new THREE.Vector3(-.099, 0, -.034);
  const size = new THREE.Vector3(.60, .60, .51);
  for (const mesh of meshes) {
    mesh.geometry.scale(size.x, size.y, size.z);
    mesh.position.sub(gripCenter).multiply(size).add(gripCenter);
  }
  tail.position.sub(gripCenter).multiply(size).add(gripCenter);
  group.add(tail);
  return { group, halfHeight: .10, dispose() {
    for (const mesh of meshes) mesh.geometry.dispose();
    for (const surface of [wood, strap, head, fabric, fastener]) surface.dispose();
  } };
}
