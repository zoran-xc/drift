import * as THREE from 'three';

export const COMPASS_NEEDLE_NAME = 'ship-compass-needle';

export function createCompassModel(castShadow: boolean) {
  const group = new THREE.Group();
  group.name = 'ship-compass';
  const materials = [
    new THREE.MeshStandardMaterial({ color: 0x765b31, roughness: .68, metalness: .38 }),
    new THREE.MeshStandardMaterial({ color: 0xf1ce75, roughness: .41, metalness: .48 }),
    new THREE.MeshStandardMaterial({ color: 0x1e302f, roughness: .86 }),
    new THREE.MeshBasicMaterial({ color: 0xf49a7d, side: THREE.DoubleSide }),
    new THREE.MeshBasicMaterial({ color: 0xc6c9b2, side: THREE.DoubleSide }),
  ] as const;
  const [shell, brass, dial, red, white] = materials;
  const geometry: THREE.BufferGeometry[] = [];
  function mesh(parent: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, z: number) {
    geometry.push(g);
    const part = new THREE.Mesh(g, m);
    part.position.z = z;
    part.castShadow = castShadow;
    parent.add(part);
    return part;
  }
  mesh(group, new THREE.CylinderGeometry(.065, .06, .020, 24).rotateX(Math.PI / 2), shell, 0);
  mesh(group, new THREE.CircleGeometry(.0565, 24), dial, .011);
  mesh(group, new THREE.TorusGeometry(.059, .004, 6, 24), brass, .012);
  const marker = new THREE.Shape();
  marker.moveTo(-.003, .038); marker.lineTo(.003, .038);
  marker.lineTo(.003, .050); marker.lineTo(-.003, .050); marker.closePath();
  for (let i = 0; i < 4; i++) mesh(group, new THREE.ShapeGeometry(marker), white, .013).rotation.z = i * Math.PI / 2;
  const needle = new THREE.Group();
  needle.name = COMPASS_NEEDLE_NAME;
  needle.visible = false;
  group.add(needle);
  const point = new THREE.Shape();
  point.moveTo(-.007, 0); point.lineTo(.007, 0); point.lineTo(0, .033); point.closePath();
  mesh(needle, new THREE.ShapeGeometry(point), red, .014);
  mesh(needle, new THREE.ShapeGeometry(point), white, .014).rotation.z = Math.PI;
  mesh(group, new THREE.CircleGeometry(.0045, 10), brass, .015);
  return { group, dispose() {
    for (const part of geometry) part.dispose();
    for (const material of materials) material.dispose();
  } };
}
