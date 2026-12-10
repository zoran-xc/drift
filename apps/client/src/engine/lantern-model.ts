import * as THREE from 'three';

/** Mesh only: held/thumbnail/dropped lanterns retain their recognizable silhouette without a live light. */
export function createLanternVisual(lit = false, castShadow = true) {
  const group = new THREE.Group();
  group.name = 'deck-lantern';
  const metal = new THREE.MeshStandardMaterial({ color: 0x665040, roughness: .62, metalness: .4, flatShading: true });
  const edge = new THREE.MeshStandardMaterial({ color: 0xb48148, roughness: .57, metalness: .33, flatShading: true });
  const glass = new THREE.MeshStandardMaterial({ color: lit ? 0xcb8750 : 0x807160, emissive: 0xf29539,
    emissiveIntensity: lit ? .78 : 0, transparent: true, opacity: .75, roughness: .47, flatShading: true });
  const flame = new THREE.MeshStandardMaterial({ color: 0xffad52, emissive: 0xff8d38,
    emissiveIntensity: lit ? 2.75 : 0, roughness: .76, flatShading: true });
  const geometries: THREE.BufferGeometry[] = [];
  const piece = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number, shadow = true) => {
    if (!geometries.includes(geometry)) geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = shadow && castShadow;
    mesh.receiveShadow = shadow;
    group.add(mesh);
    return mesh;
  };
  const ring = (top: number, bottom: number, height: number) => new THREE.CylinderGeometry(top, bottom, height, 8);
  piece(ring(.126, .144, .055), metal, .0275);
  piece(ring(.104, .127, .031), edge, .067);
  piece(ring(.088, .107, .205), glass, .184, false);
  piece(new THREE.SphereGeometry(.032, 8, 6), flame, .165, false).scale.y = 1.65;
  piece(ring(.068, .128, .064), metal, .304);
  piece(ring(.054, .074, .025), edge, .347);
  piece(new THREE.TorusGeometry(.069, .010, 5, 12, Math.PI), edge, .359);
  const rib = new THREE.BoxGeometry(.016, .225, .016);
  for (let i = 0; i < 4; i += 1) {
    const angle = (i + .5) * Math.PI / 2;
    const bar = piece(rib, metal, .184);
    bar.position.x = Math.sin(angle) * .099;
    bar.position.z = Math.cos(angle) * .099;
  }
  return { group, dispose() {
    for (const geometry of geometries) geometry.dispose();
    for (const material of [metal, edge, glass, flame]) material.dispose();
  } };
}
