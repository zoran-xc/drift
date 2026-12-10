import type { EquipmentSlots } from '@drift/shared';
import * as THREE from 'three';

export function createInventoryAvatarGear() {
  const group = new THREE.Group();
  const hood = new THREE.Group();
  const goggles = new THREE.Group();
  hood.name = 'inventory-hood';
  goggles.name = 'inventory-goggles';
  group.add(hood, goggles);

  const cloth = new THREE.MeshStandardMaterial({ color: 0x817451, roughness: .98, side: THREE.DoubleSide });
  const seam = new THREE.MeshStandardMaterial({ color: 0xb3a178, roughness: .94 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x32392f, roughness: .87 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc3a679, metalness: .28, roughness: .56 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x79a9af, roughness: .24, metalness: .19 });
  const add = (parent: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // Oval sailcloth hood shell with an open front and softly scalloped shoulder line.
  const rows = 12, ring = 32;
  const coords: number[] = [], faces: number[] = [];
  const hem: THREE.Vector3[] = [];
  for (let i = 0; i <= rows; i++) {
    const theta = (i / rows) * (Math.PI - 1.06);
    for (let j = 0; j < ring; j++) {
      const phi = j / ring * Math.PI * 2;
      const c = Math.cos(phi), s = Math.sin(phi);
      const flare = .012 * Math.max(0, -s) * (i / rows) ** 4;
      const x = (.104 + flare) * Math.sin(theta) * c;
      const y = .108 + (.147 + flare) * Math.sin(theta) * s;
      const z = -.010 - .115 * Math.cos(theta) + .017 * Math.max(0, s);
      coords.push(x, y, z);
      if (i === rows) hem.push(new THREE.Vector3(x, y, z));
      if (i > 0) {
        const a = (i - 1) * ring + j;
        const b = (i - 1) * ring + ((j + 1) % ring);
        faces.push(a, b, b + ring, a, b + ring, a + ring);
      }
    }
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  shell.setIndex(faces);
  shell.computeVertexNormals();
  add(hood, shell, cloth);
  add(hood, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hem, true), 40, .004, 5, true), seam);

  add(goggles, new THREE.TorusGeometry(.079, .007, 5, 26).rotateX(Math.PI * .5).scale(1.21, 1, .90), rubber, 0, .137, 0);
  add(goggles, new THREE.BoxGeometry(.119, .013, .020), rubber, 0, .135, .092);
  for (const side of [-1, 1]) {
    add(goggles, new THREE.TorusGeometry(.026, .0045, 7, 18).scale(1, .82, 1), brass, side * .034, .137, .101);
    add(goggles, new THREE.SphereGeometry(.023, 16, 8).scale(1, .82, .27), glass, side * .034, .137, .103);
  }

  return {
    group,
    setEquipment(equipment?: EquipmentSlots) {
      const slots = Object.values(equipment ?? {});
      hood.visible = slots.some(slot => slot?.itemId === 'gear_sailor_hood');
      goggles.visible = slots.some(slot => slot?.itemId === 'gear_deck_goggles');
      return { hood: hood.visible };
    },
    dispose() {
      group.traverse(part => { if (part instanceof THREE.Mesh) part.geometry.dispose(); });
      for (const material of [cloth, seam, rubber, brass, glass]) material.dispose();
    },
  };
}

export function isInventoryAvatarGear(itemId: string): boolean {
  return itemId === 'gear_sailor_hood' || itemId === 'gear_deck_goggles';
}

export function createInventoryGearDrop(itemId: string) {
  const gear = createInventoryAvatarGear();
  gear.setEquipment({ slot1: { itemId, count: 1 } });
  const active = gear.group.children.find(child => child.visible)!;
  const bounds = new THREE.Box3().setFromObject(active);
  active.position.sub(bounds.getCenter(new THREE.Vector3()));
  active.traverse(node => { if (node instanceof THREE.Mesh) node.castShadow = node.receiveShadow = true; });
  return { ...gear, halfHeight: (bounds.max.y - bounds.min.y) * .5 };
}
