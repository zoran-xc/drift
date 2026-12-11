import * as THREE from 'three';

/** Drift's own molded hook: a blunt orange J, wooden handle and dark whipping. */
export function createPlasticHookModel(castShadow = true) {
  const group = new THREE.Group();
  group.name = 'plastic-hook';
  const meshes: THREE.Mesh[] = [];
  function add(geometry: THREE.BufferGeometry, color: number, x = 0) {
    const material = new THREE.MeshStandardMaterial({ color, roughness: .68 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = x;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    group.add(mesh);
  }
  add(new THREE.CylinderGeometry(.023, .019, .225, 10).rotateZ(Math.PI / 2), 0xa27249, -.065);
  add(new THREE.CylinderGeometry(.027, .027, .075, 10).rotateZ(Math.PI / 2), 0x48362b, -.113);
  const bend = new THREE.CatmullRomCurve3([[.026, 0, 0], [.098, 0, 0], [.162, 0, .018],
    [.191, 0, .076], [.157, 0, .125], [.110, 0, .119], [.091, 0, .086]]
    .map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  add(new THREE.TubeGeometry(bend, 26, .024, 8), 0xcb662e);
  add(new THREE.SphereGeometry(.024, 8, 5).translate(.091, 0, .086), 0xcb662e);
  const center = new THREE.Box3().setFromObject(group).getCenter(new THREE.Vector3());
  for (const mesh of meshes) mesh.position.sub(center);
  return { group, halfHeight: .027, dispose() {
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  } };
}
