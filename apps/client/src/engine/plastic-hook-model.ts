import * as THREE from 'three';
import { getPixelTexturePack } from './pixel-textures.js';
import { getSalvageSurface } from './salvage-surfaces.js';

/** +X points toward the fork; +Z is the side the points curl toward. */
export function createPlasticHookModel(castShadow = true) {
  const group = new THREE.Group();
  group.name = 'plastic-hook';
  const materials = new Set<THREE.Material>();
  const meshes: THREE.Mesh[] = [];
  const timber = typeof document === 'undefined' ? null : getPixelTexturePack().raftDeckWood;
  const fibers = getSalvageSurface('cloth');
  const plastic = getSalvageSurface('plastic');
  const wood = new THREE.MeshStandardMaterial({ color: 0xca9b62, map: timber, roughness: .82, flatShading: true });
  const wrap = new THREE.MeshStandardMaterial({ color: 0xc4a270, map: fibers, bumpMap: fibers, bumpScale: .0015, roughness: .93 });
  function add(geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    materials.add(material);
    meshes.push(mesh);
    group.add(mesh);
    return mesh;
  }
  add(new THREE.CylinderGeometry(.029, .026, .235, 7).rotateZ(-Math.PI / 2), wood, -.038);
  for (const side of [-1, 1]) {
    const spine = new THREE.CatmullRomCurve3([
      [.045, 0, 0], [.104, side * .027, .012], [.158, side * .068, .056],
      [.145, side * .082, .111], [.099, side * .069, .145], [.064, side * .049, .126],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const tooth = new THREE.TubeGeometry(spine, 17, .027, 6, false);
    const pos = tooth.getAttribute('position'), uv = tooth.getAttribute('uv');
    const point = new THREE.Vector3(), center = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      spine.getPointAt(u, center);
      point.fromBufferAttribute(pos, i).sub(center).multiplyScalar(1 - .98 * THREE.MathUtils.smoothstep(u, .27, 1)).add(center);
      pos.setXYZ(i, point.x, point.y, point.z);
    }
    tooth.computeVertexNormals();
    add(tooth, wood);
  }
  const bottle = new THREE.LatheGeometry([[0, -.080], [.027, -.078], [.034, -.064], [.034, .043],
    [.030, .057], [.016, .069], [.013, .083], [0, .083]].map(([x, y]) => new THREE.Vector2(x, y)), 12).rotateZ(-Math.PI / 2);
  add(bottle, new THREE.MeshStandardMaterial({ color: 0xe2a333, map: plastic, bumpMap: plastic,
    bumpScale: .001, roughness: .38 }), -.018, 0, -.043);
  add(new THREE.CylinderGeometry(.016, .016, .016, 10).rotateZ(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x7a8d63, roughness: .73 }), .068, 0, -.043);
  for (const x of [-.064, .032]) for (let n = 0; n < 2; n++) {
    const loop = new THREE.TorusGeometry(.051, .0031, 5, 15).rotateY(Math.PI / 2).scale(1, .67, 1);
    add(loop, wrap, x + .006 * n, 0, -.025);
  }
  const eyeX = -.174;
  add(new THREE.TorusGeometry(.019, .0065, 6, 14).rotateX(Math.PI / 2), wood, eyeX, 0, 0);
  const tail = new THREE.Object3D();
  tail.name = 'hook-rope-tail';
  tail.position.set(eyeX - .019, 0, 0); // Cord exits the aft side of the hole.
  const center = new THREE.Box3().setFromObject(group).getCenter(new THREE.Vector3());
  for (const mesh of meshes) mesh.position.sub(center);
  tail.position.sub(center);
  group.add(tail);
  return { group, halfHeight: .089, dispose() {
    for (const mesh of meshes) mesh.geometry.dispose();
    for (const material of materials) material.dispose();
  } };
}
