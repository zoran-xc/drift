import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloatingSalvageKind } from '@drift/shared';

const BARRELS = [
  [.40, .34, 0x986438, 0x41403d, [-.40, .38]],
  [.43, .36, 0x9e7752, 0x576466, [-.42, -.19, .33]],
  [.38, .30, 0x856855, 0x783e32, [-.44, .11, .41]],
  [.45, .35, 0x726141, 0x342e30, [-.46, .0, .44]],
  [.39, .35, 0x96714b, 0x49625d, [-.44, -.28, .29, .45]],
] as const;

export function createFloatingSalvageModel(kind: FloatingSalvageKind, woodTexture: THREE.Texture, look: number) {
  const group = new THREE.Group();
  group.name = `flotsam-${kind}`;
  const parts = new Map<number, { material: THREE.MeshStandardMaterial; shapes: THREE.BufferGeometry[] }>();
  function add(shape: THREE.BufferGeometry, color: number, wood = false) {
    const key = color | (wood ? 0x1000000 : 0);
    let batch = parts.get(key);
    if (!batch) {
      batch = { material: new THREE.MeshStandardMaterial({ color, map: wood ? woodTexture : null, roughness: .87, flatShading: true }), shapes: [] };
      parts.set(key, batch);
    }
    // Normalize indices for geometry batching.
    const expanded = shape.index ? shape.toNonIndexed() : shape;
    batch.shapes.push(expanded);
    if (expanded !== shape) shape.dispose();
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, wood = false, tilt = 0) {
    add(new THREE.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z), color, wood);
  }
  if (kind === 'barrel') {
    const [radius, end, color, iron, bands] = BARRELS[look % BARRELS.length]!;
    const profile = [new THREE.Vector2(end, -.58), new THREE.Vector2(radius * .97, -.26),
      new THREE.Vector2(radius, 0), new THREE.Vector2(radius * .97, .26), new THREE.Vector2(end, .58)];
    add(new THREE.LatheGeometry(profile.map(p => new THREE.Vector2(p.x * .978, p.y)), 12), 0x4a3222);
    for (let j = 0; j < 12; j++) {
      const stave = new THREE.LatheGeometry(profile, 1, j * Math.PI / 6, Math.PI / 6 - .014);
      add(stave, j % 3 ? color : color - 0x100906, true);
    }
    for (const h of bands) {
      const r = radius - (radius - end) * (Math.abs(h) / .58) ** 2;
      add(new THREE.CylinderGeometry(r + .017, r + .017, .048, 12, 1, true).translate(0, h, 0), iron);
    }
    for (const sign of [-1, 1]) {
      add(new THREE.CylinderGeometry(end + .009, end + .009, .05, 12).translate(0, sign * .575, 0), iron);
      add(new THREE.CylinderGeometry(end - .027, end - .027, .014, 12).translate(0, sign * .60, 0), color, true);
    }
    box(0, .613, 0, end * 1.52, .014, .035, color - 0x120e0a, true);
    if (look % 5 === 2) box(.08, .625, .12, .072, .030, .074, 0x513323);
    if (look % 5 === 4) box(0, .620, 0, .095, .023, .235, iron);
  } else if (kind === 'cargo-crate' || kind === 'long-crate') {
    const length = kind === 'long-crate' ? 2 : 1;
    const h = kind === 'long-crate' ? .76 : .87;
    box(0, 0, 0, .97, h, length - .03, 0x967148, true);
    for (const x of [-.44, .44]) {
      for (const z of [-length / 2 + .04, length / 2 - .04]) box(x, 0, z, .10, h + .05, .10, 0x674727, true);
      for (const y of [-h / 2, h / 2]) box(x, y, 0, .12, .07, length, 0xb78c57, true);
    }
    for (const z of [-length / 2 + .025, length / 2 - .025]) {
      for (const y of [-h / 2, h / 2]) box(0, y, z, 1, .07, .05, 0xb78c57, true);
      box(0, 0, z, .91, .092, .064, 0x674727, true, .6);
    }
    for (const x of [-.16, .16]) box(x, h / 2 + .018, 0, .012, .007, length - .07, 0x5d452c);
    if (length === 2) for (const z of [-.39, .39]) {
      box(0, h / 2 + .034, z, .99, .024, .037, 0x485050);
      for (const x of [-.495, .495]) box(x, 0, z, .022, h + .08, .034, 0x485050);
    }
  } else if (kind === 'drift-sofa') {
    const cloth = 0x92806b;
    box(0, -.19, 0, 1.60, .22, .68, 0x5c4533, true);
    box(0, .03, -.27, 1.65, .57, .20, 0x6b6352);
    for (const x of [-.70, .70]) {
      box(x, -.025, 0, .19, .38, .77, 0x786e5e, false, x * .07);
      box(x, -.34, .23, .12, .14, .13, 0x514232, true);
    }
    const cushion = (x: number, y: number, z: number, w: number, h: number, d: number, slope: number) =>
      add(new THREE.SphereGeometry(1, 9, 6).scale(w / 2, h / 2, d / 2).rotateX(slope).translate(x, y, z), cloth);
    for (const x of [-.31, .31]) {
      cushion(x, -.05, .105, .69, .25, .65, .09);
      cushion(x, .15, -.20, .71, .51, .22, -.17);
    }
    // Exposed wooden frame and a torn flap separate the silhouette from an intact furniture prop.
    box(.47, -.16, .335, .26, .045, .026, 0xb88c60, true, -.24);
    box(.27, -.09, .34, .17, .014, .08, 0xada080, false, .28);
  } else {
    const log = (r1: number, r2: number, length: number, x: number, y: number, z: number, yaw: number, lift: number) =>
      add(new THREE.CylinderGeometry(r1, r2, length, 8).rotateZ(Math.PI / 2 + lift).rotateY(yaw).translate(x, y, z), 0x63533b, true);
    log(.12, .169, 1.6, 0, 0, 0, 0, .05);
    for (const x of [-.785, .785]) {
      add(new THREE.CylinderGeometry(.115, .115, .012, 8).rotateZ(Math.PI / 2).translate(x, x * -.048, 0), 0xb18853);
    }
    for (const [x, z, yaw] of [[-.32, .16, -.70], [.18, -.19, 1.05], [.44, .2, -.69]] as const) {
      log(.026, .065, .56, x, .088, z, yaw, -.34);
      for (let j = 0; j < 4; j++) {
        const a = yaw + j * 2.35;
        const leaf = new THREE.OctahedronGeometry(1).scale(.168 + (j % 2) * .032, .026, .066)
          .rotateZ(j * .1).rotateY(a).translate(x + Math.cos(a) * .17, .19 + j * .018, z - Math.sin(a) * .18);
        add(leaf, j % 2 ? 0x4f6730 : 0x6f8545);
      }
    }
  }
  for (const { material, shapes } of parts.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(shapes), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    for (const shape of shapes) shape.dispose();
  }
  const bounds = new THREE.Box3().setFromObject(group, true);
  const center = bounds.getCenter(new THREE.Vector3());
  for (const child of group.children) child.position.sub(center);
  const halfHeight = (bounds.max.y - bounds.min.y) / 2;
  return { group, halfHeight, dispose() {
    for (const child of group.children) {
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  } };
}
