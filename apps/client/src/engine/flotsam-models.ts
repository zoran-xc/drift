import * as THREE from 'three';
import type { FlotsamKind } from '@drift/shared';
import { createSalvageItemModel } from './salvage-item-models.js';

type Point = readonly [number, number];

type Model = { group: THREE.Group; halfHeight: number; dispose: () => void };

function builder(name: string) {
  const group = new THREE.Group();
  group.name = name;
  const geos = new Set<THREE.BufferGeometry>();
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  function add(geometry: THREE.BufferGeometry, color: number, roughness = .8, texture?: THREE.Texture,
    vertexColors = false): THREE.Mesh {
    const key = [color, roughness, texture?.uuid, vertexColors].join(':');
    let material = materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness, map: texture ?? null, vertexColors,
        flatShading: true, side: vertexColors ? THREE.DoubleSide : THREE.FrontSide });
      materials.set(key, material);
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    geos.add(geometry);
    group.add(mesh);
    return mesh;
  }
  const cleanups: (() => void)[] = [];
  function finish(): Model {
    group.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(group, true);
    const center = bounds.getCenter(new THREE.Vector3());
    for (const child of group.children) child.position.sub(center);
    return { group, halfHeight: (bounds.max.y - bounds.min.y) / 2, dispose() {
      for (const geometry of geos) geometry.dispose();
      for (const material of materials.values()) material.dispose();
      for (const cleanup of cleanups) cleanup();
    } };
  }
  return { group, add, finish, cleanups };
}

function outline(points: readonly Point[]): THREE.Shape {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

function cylinder(radiusA: number, radiusB: number, length: number, sides = 10): THREE.CylinderGeometry {
  return new THREE.CylinderGeometry(radiusA, radiusB, length, sides).rotateZ(Math.PI / 2);
}

function plantSheet(): THREE.BufferGeometry {
  // Each cross-section has irregular torn edges; the central vein lifts the folds.
  const rows = [
    [-.191, -.004, .005, -.019], [-.135, -.052, .069, -.007],
    [-.088, -.087, .094, .001], [-.057, -.050, .107, .007],
    [-.023, -.112, .068, .014], [.019, -.091, .086, .019],
    [.059, -.102, .048, .014], [.094, -.057, .055, .010],
    [.136, -.041, .030, .002], [.194, .007, .009, -.012],
  ] as const;
  const across = [-1, -.62, -.18, -.027, .027, .18, .62, 1];
  const pos: number[] = [], colors: number[] = [], indices: number[] = [];
  const base = new THREE.Color();
  for (const [row, [z, min, max, rise]] of rows.entries()) {
    for (const [col, f] of across.entries()) {
      const nearVein = Math.abs(f) < .03;
      const x = f < 0 ? -f * min : f * max;
      const fold = nearVein ? .004 : .013 * Math.cos(row * 1.9 + col * 1.3) * Math.abs(f);
      pos.push(x, rise + fold - .018 * f * f, z);
      base.set(nearVein ? 0xa39a50 : (row + col) % 4 === 0 ? 0x62773c : (row * 3 + col) % 5 === 0 ? 0x999551 : 0x748343);
      colors.push(base.r, base.g, base.b);
      if (row && col) {
        const i = row * across.length + col;
        indices.push(i - across.length - 1, i - 1, i, i - across.length - 1, i, i - across.length);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createPlantFiberModel(count = 1): Model {
  const model = builder('salvage-palm_leaf');
  const sheet = plantSheet();
  for (let i = 0; i < Math.min(count, 3); i += 1) {
    const leaf = model.add(sheet, 0xffffff, .84, undefined, true);
    leaf.position.set([-.025, .086, -.072][i]!, i * .025, [0, -.066, .055][i]!);
    leaf.rotation.set(i * .05, [-.41, .56, -.94][i]!, -.06 * i);
    leaf.scale.setScalar([1, .88, .81][i]!);
  }
  return model.finish();
}

export function createFlotsamModel(kind: FlotsamKind, woodTexture: THREE.Texture): Model {
  if (kind === 'leaf' || kind === 'leaf-pair' || kind === 'leaf-bundle') {
    return createPlantFiberModel(kind === 'leaf' ? 1 : kind === 'leaf-pair' ? 2 : 3);
  }
  const model = builder(`flotsam-${kind}`);
  if (kind === 'plank' || kind === 'plank-pair' || kind === 'plank-bundle' || kind === 'plastic-shard') {
    const base = createSalvageItemModel(kind === 'plastic-shard' ? 'plastic' : 'plank', woodTexture, 'drop', true);
    model.cleanups.push(base.dispose);
    const num = kind === 'plank-pair' ? 2 : kind === 'plank-bundle' ? 3 : 1;
    for (let i = 0; i < num; i++) {
      const mesh = base.group.children[0]!.clone();
      mesh.position.set([0, .16, -.17][i]!, [.008, .049, -.027][i]!, [0, .06, -.055][i]!);
      mesh.rotation.y = [-.2, .21, -.52][i]!;
      mesh.scale.set([1.13, .91, .79][i]!, 1, [1.56, 1.28, 1.19][i]!);
      model.group.add(mesh);
    }
    if (num > 1) {
      for (const z of [-.115, .12]) {
        const straps = new THREE.TorusGeometry(num === 3 ? .22 : .175, .006, 5, 9);
        const strap = model.add(straps, 0x5d5436);
        strap.scale.y = .28;
        strap.position.set(num === 2 ? .064 : 0, .019, z);
        strap.rotation.z = -.12;
      }
    }
  } else if (kind === 'log' || kind === 'heavy-log') {
    const wide = kind === 'heavy-log';
    const length = wide ? .96 : .63, radius = wide ? .129 : .082;
    const skin = model.add(cylinder(radius * .89, radius, length, 11), 0x655142, .98, woodTexture);
    skin.rotation.x = .2;
    for (const sign of [-1, 1]) {
      const face = model.add(cylinder(radius * .77, radius * .77, .016, 12), 0xa97e50);
      face.position.x = sign * (length / 2 + .003);
      for (const fraction of [.36, .63]) {
        const ring = model.add(new THREE.TorusGeometry(radius * fraction, .0028, 5, 18).rotateY(Math.PI / 2), 0x6f5740);
        ring.position.set(sign * (length / 2 + .012), radius * .08, -radius * .06);
        ring.scale.y = 1.13;
      }
    }
    for (let i = 0; i < (wide ? 6 : 4); i++) {
      const angle = i * 2.4;
      const bark = model.add(new THREE.BoxGeometry(length * (.37 + .07 * i), .011, .017), i % 2 ? 0x513c2c : 0x826750);
      bark.position.set(length * (.09 - .025 * i), radius * .95 * Math.sin(angle), radius * .95 * Math.cos(angle));
      bark.rotation.x = -angle + .07;
    }
    if (wide) {
      const knot = model.add(cylinder(.023, .043, .105, 8), 0x7b5e46);
      knot.rotation.z = .95;
      knot.position.set(length * .15, radius * .78, -.042);
    }
  } else if (kind === 'plastic-bottle') {
    const profile: readonly Point[] = [[.009,-.160],[.046,-.158],[.051,-.145],[.048,-.12],[.049,-.106],
      [.044,-.092],[.049,-.078],[.044,-.064],[.049,-.05],[.048,.054],[.042,.084],[.019,.114],[.015,.149]];
    model.add(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 14).rotateZ(-Math.PI / 2), 0x70a49d, .40);
    const label = model.add(cylinder(.050, .050, .071, 14), 0xe1d9be, .65);
    label.position.x = .003;
    const ink = model.add(cylinder(.0508, .0508, .012, 14), 0x537f83, .65);
    ink.position.x = -.020;
    const cap = model.add(cylinder(.019, .019, .028, 14), 0x245d52, .69);
    cap.position.x = .146;
  } else if (kind === 'plastic-jug') {
    const profile = outline([[-.192,-.105],[.106,-.105],[.175,-.072],[.179,-.015],
      [.141,-.005],[.135,.022],[.148,.045],[.133,.078],[.075,.121],[-.135,.124],[-.180,.087]]);
    profile.holes.push(outline([[.059,.040],[.119,.045],[.109,.079],[.062,.096],[.021,.080],[.028,.050]]));
    model.add(new THREE.ExtrudeGeometry(profile, { depth: .113, bevelThickness: .013, bevelSize: .011,
      bevelSegments: 1, steps: 1 }).translate(0,0,-.0565).rotateX(-Math.PI / 2), 0xc68f68, .54);
    const cap = model.add(cylinder(.035, .035, .036, 12), 0x723d36, .56);
    cap.position.set(.180,.006,.057);
    const label = model.add(new THREE.BoxGeometry(.129,.002,.092), 0xe9d9b5, .67);
    label.position.set(-.065,.071,.035);
    label.rotation.y = -.05;
    const stripe = model.add(new THREE.BoxGeometry(.017,.002,.089), 0x788b81);
    stripe.position.set(-.10,.073,.035);
  } else {
    model.add(cylinder(.082, .082, .163, 14), 0xa0a69c, .47);
    model.add(cylinder(.084, .084, .107, 14), 0x657b80, .64);
    for (const offset of [-.081, .081]) {
      const lip = model.add(new THREE.TorusGeometry(.079,.007,6,14).rotateY(Math.PI / 2), 0xc5b993, .42);
      lip.position.x = offset;
    }
    const panel = model.add(cylinder(.086, .086, .016, 14), 0xe0cdaa, .63);
    panel.position.x = -.027;
    const top = model.add(new THREE.TorusGeometry(.013,.0035,5,9).rotateY(Math.PI / 2), 0x4e5d55, .54);
    top.position.set(.087,.024,.004);
  }
  return model.finish();
}
