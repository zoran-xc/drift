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
  const orange = new THREE.MeshStandardMaterial({ color: 0xe37737, map: plastic,
    bumpMap: plastic, bumpScale: .002, roughness: .7 });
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
    const shorter = side < 0 ? .018 : 0;
    const spine = new THREE.CatmullRomCurve3([
      [.045, 0, 0], [.099, side * .019, .008], [.173 - shorter, side * .030, .037],
      [.181 - shorter, side * .037, .088], [.144 - shorter, side * .037, .128],
      [.097 - shorter, side * .029, .106],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const rings = 64, sides = 12;
    const tooth = new THREE.TubeGeometry(spine, rings, .027, sides, false);
    const pos = tooth.getAttribute('position'), uv = tooth.getAttribute('uv');
    const point = new THREE.Vector3(), center = new THREE.Vector3();
    const tipRadius = .011;
    const capStart = 1 - tipRadius / spine.getLength();
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i);
      spine.getPointAt(u, center);
      const cap = THREE.MathUtils.clamp((u - capStart) / (1 - capStart), 0, 1);
      const radius = u < capStart
        ? THREE.MathUtils.lerp(.027, tipRadius, THREE.MathUtils.smoothstep(u, .27, capStart))
        : tipRadius * Math.sqrt(1 - cap * cap);
      point.fromBufferAttribute(pos, i).sub(center).multiplyScalar(radius / .027).add(center);
      pos.setXYZ(i, point.x, point.y, point.z);
    }
    tooth.computeVertexNormals();
    // Keep the UV seam, but give both copies of its vertices the same lighting.
    const normals = tooth.getAttribute('normal');
    for (let ring = 0; ring < rings; ring++) {
      const index = ring * (sides + 1);
      point.fromBufferAttribute(normals, index).add(center.fromBufferAttribute(normals, index + sides)).normalize();
      normals.setXYZ(index, point.x, point.y, point.z);
      normals.setXYZ(index + sides, point.x, point.y, point.z);
    }
    spine.getTangentAt(1, point);
    for (let i = rings * (sides + 1); i < pos.count; i++) normals.setXYZ(i, point.x, point.y, point.z);
    add(tooth, orange);
  }
  const bottle = new THREE.LatheGeometry([[0, -.080], [.027, -.078], [.034, -.064], [.034, .043],
    [.030, .057], [.016, .069], [.013, .083], [0, .083]].map(([x, y]) => new THREE.Vector2(x, y)), 12).rotateZ(-Math.PI / 2);
  add(bottle.scale(.68, .75, .75), new THREE.MeshStandardMaterial({ color: 0xc39752, map: plastic, bumpMap: plastic,
    bumpScale: .001, roughness: .47 }), .011, 0, -.039);
  add(new THREE.CylinderGeometry(.012, .012, .012, 10).rotateZ(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x6d7054, roughness: .73 }), .072, 0, -.039);
  for (const x of [-.021, .038]) for (let n = 0; n < 2; n++) {
    const loop = new THREE.TorusGeometry(.042, .0031, 5, 15).rotateY(Math.PI / 2).scale(1, .67, 1);
    add(loop, wrap, x + .006 * n, 0, -.020);
  }
  const eyeX = -.174;
  add(new THREE.TorusGeometry(.019, .0065, 6, 14).rotateX(Math.PI / 2), wood, eyeX, 0, 0);
  const tail = new THREE.Object3D();
  tail.name = 'hook-rope-tail';
  tail.position.set(eyeX - .019, 0, 0); // Cord exits the aft side of the hole.
  // Keep the original pivot used by the hand grip and cast, independent of the tooth silhouette.
  const center = new THREE.Vector3(.000135859, -.000695402, .033727914);
  for (const mesh of meshes) mesh.position.sub(center);
  tail.position.sub(center);
  group.add(tail);
  return { group, halfHeight: .089, dispose() {
    for (const mesh of meshes) mesh.geometry.dispose();
    for (const material of materials) material.dispose();
  } };
}
