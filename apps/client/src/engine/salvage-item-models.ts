import * as THREE from 'three';
import type { WaterImpactMaterial } from '@drift/shared';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SALVAGE_ITEMS = ['plank', 'plastic', 'tool_hammer', 'scrap', 'stone', 'raw_potato', 'raw_beet', 'cloth'] as const;
export type SalvageItemId = typeof SALVAGE_ITEMS[number];

export function isSalvageItem(itemId: string): itemId is SalvageItemId {
  return SALVAGE_ITEMS.some(id => id === itemId);
}

type Point = readonly [number, number];

function solidProfile(points: readonly Point[], depth: number, bevel: number): THREE.ExtrudeGeometry {
  const outline = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geometry = new THREE.ExtrudeGeometry(outline, {
    steps: 1, depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const uv = geometry.getAttribute('uv');
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < uv.count; i += 1) {
    uv.setXY(i, (positions.getX(i) - bounds.min.x) / (bounds.max.x - bounds.min.x),
      (positions.getY(i) - bounds.min.y) / (bounds.max.y - bounds.min.y));
  }
  // Both materials of the extruded profile are the same; one group = one draw.
  geometry.clearGroups();
  return geometry;
}

let plasticWear: THREE.CanvasTexture | null = null;

function getPlasticWear(): THREE.CanvasTexture | null {
  if (plasticWear) return plasticWear;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let seed = 301;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  ctx.fillStyle = '#e1e6e7';
  ctx.fillRect(0, 0, 192, 192);
  for (let i = 0; i < 52; i += 1) {
    const x = random() * 192, y = random() * 192, size = 4 + random() * 25;
    const haze = ctx.createRadialGradient(x, y, 0, x, y, size);
    haze.addColorStop(0, i % 2 ? 'rgba(76,99,104,.11)' : 'rgba(255,255,255,.23)');
    haze.addColorStop(1, 'rgba(132,155,163,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
  }
  for (let i = 0; i < 78; i += 1) {
    const x = random() * 192, y = random() * 192, length = 2 + random() ** 2 * 40;
    ctx.strokeStyle = i % 3 ? 'rgba(251,251,241,.34)' : 'rgba(44,76,86,.16)';
    ctx.lineWidth = .35 + random() * .65;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length, y + length * (.18 + random() * .20));
    ctx.stroke();
  }
  plasticWear = new THREE.CanvasTexture(canvas);
  plasticWear.colorSpace = THREE.SRGBColorSpace;
  return plasticWear;
}

// Reference: Raft's inventory icon, a torn jug with a hollow mouth and its surviving handle.
function tornPlasticShell(): THREE.BufferGeometry {
  const corners = [
    [-.245, .132, .115], [-.260, .094, .006], [-.275, .168, -.108],
    [-.112, .199, -.167], [.072, .137, -.164], [.231, .161, -.119],
    [.273, .118, -.045], [.240, .067, .129], [.121, .035, .191],
    [.022, .073, .180], [-.104, .043, .185], [-.202, .066, .160],
  ] as const;
  const rim = corners.map(([x,y,z]) => new THREE.Vector3(x,y,z));
  const foot = rim.map(v => new THREE.Vector3(v.x * .74 - .016, -.188, v.z * .70));
  const shoulder = rim.map((v,i) => foot[i]!.clone().lerp(v, .38).multiply(new THREE.Vector3(1.11, 1, 1.08)));
  const inset = (ring: THREE.Vector3[], raise = 0) =>
    ring.map(v => new THREE.Vector3(v.x * .935, v.y + raise, v.z * .91));
  const verts: number[] = [], uv: number[] = [], colors: number[] = [];
  const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, tint: number) => {
    const col = new THREE.Color(tint);
    for (const v of [a,c,b]) {
      verts.push(v.x,v.y,v.z);
      uv.push((v.x + .33) / .66, (v.y + .20) / .48);
      colors.push(col.r,col.g,col.b);
    }
  };
  const strip = (a: THREE.Vector3[], b: THREE.Vector3[], palette: readonly number[]) => {
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length, shade = palette[i % palette.length]!;
      triangle(a[i]!, a[j]!, b[j]!, shade);
      triangle(a[i]!, b[j]!, b[i]!, shade);
    }
  };
  const innerRim = inset(rim), inside = inset(foot, .018);
  const outer = [0xe7ae31, 0xecc54d, 0xf4ce56, 0xc39029, 0xe4b33d];
  strip(foot, shoulder, outer);
  strip(shoulder, rim, outer);
  strip(rim, innerRim, [0xf4d86e, 0xe9c456]);
  strip(innerRim, inside, [0xae8324, 0xc09630, 0xd1a53c]);
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length;
    triangle(foot[j]!, foot[i]!, new THREE.Vector3(-.016, -.188, 0), 0xd2a024);
    triangle(inside[i]!, inside[j]!, new THREE.Vector3(-.016, -.170, 0), 0xa87b26);
  }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  shell.computeVertexNormals();

  const path = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-.225,.082,-.10), new THREE.Vector3(-.283,.196,-.15),
    new THREE.Vector3(-.234,.275,-.213), new THREE.Vector3(-.121,.257,-.223),
    new THREE.Vector3(-.066,.179,-.167),
  ]);
  const tube = new THREE.TubeGeometry(path, 12, .014, 7, false);
  const handle = tube.toNonIndexed();
  tube.dispose();
  colorVertices(handle, 0xe4b845);
  const merged = mergeGeometries([shell, handle]);
  shell.dispose();
  handle.dispose();
  return merged.scale(1.1, .41, 1.17).rotateX(Math.PI / 2);
}

function colorVertices(geometry: THREE.BufferGeometry, tint: number, variation = 0): THREE.BufferGeometry {
  const p = geometry.getAttribute('position');
  const rgb = new THREE.Color(tint), color = new THREE.Color();
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const age = 1 + variation * (Math.sin(p.getX(i) * 34 + p.getY(i) * 21 + p.getZ(i) * 24));
    color.copy(rgb).multiplyScalar(age).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

type LooseItemId = Exclude<SalvageItemId, 'plank' | 'plastic' | 'tool_hammer'>;

function lumpyBody(size: readonly [number, number, number], phase: number, detail = 0): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const variation = 1 + .14 * Math.sin(x * 3 + y * 4 - z * 2 + phase);
    p.setXYZ(i, x * size[0] * variation, y * size[1] * variation, z * size[2] * variation);
  }
  geo.computeVertexNormals();
  return geo;
}

function foldCloth(): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(.26, .20, 9, 7);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const nearFold = .038 * Math.exp(-((x - .033) ** 2) / .0012);
    p.setXYZ(i, x + .012 * Math.sin(y * 31), y + .007 * Math.sin(x * 31), nearFold + .008 * Math.sin(40 * x + 15 * y));
  }
  geo.computeVertexNormals();
  return geo;
}

// Reference: Raft's scrap icon layers a broken pipe over folded, corrugated sheet metal.
function scrapPile(): THREE.BufferGeometry {
  const profile = [[.097,-.22],[.120,-.22],[.12,-.192],[.105,-.181],[.104,.20],
    [.125,.22],[.124,.252],[.095,.252],[.081,.233],[.081,-.197],[.097,-.22]]
    .map(([r,y]) => new THREE.Vector2(r!,y!));
  const round = new THREE.LatheGeometry(profile, 15);
  const pipe = round.toNonIndexed();
  round.dispose();
  pipe.rotateX(Math.PI * .28).rotateZ(-.82).translate(.025,.125,-.034);
  const sheet = (lip: boolean) => {
    const geometry = solidProfile(lip
      ? [[-.24,-.145],[-.203,-.177],[.149,-.159],[.216,-.088],[.2,.108],[.12,.142],[-.212,.134]]
      : [[-.20,-.13],[-.115,-.159],[.19,-.11],[.215,-.044],[.165,.148],[-.153,.138],[-.212,.056]], .025, .004);
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i) + Math.max(0, -x - .045) * (lip ? .39 : .63);
      p.setZ(i, z);
    }
    return geometry.rotateZ(lip ? -.39 : .46).rotateY(lip ? -.14 : .21)
      .translate(lip ? .105 : -.105, lip ? -.075 : -.14, lip ? .008 : .064);
  };
  const plateA = sheet(true), plateB = sheet(false);
  const rib = new THREE.BoxGeometry(.021,.162,.027);
  const ribs = [-.097, -.042, .017, .072].map(x => rib.toNonIndexed()
    .translate(x, -.015, .058 + Math.max(0, -x - .045) * .63).rotateZ(.46).rotateY(.21)
    .translate(-.105, -.14, .064));
  rib.dispose();
  const tang = solidProfile([[-.08,-.033],[.06,-.04],[.094,-.011],[.076,.029],[-.062,.036]], .024, .004)
    .rotateZ(.15).translate(-.236,.014,.043);
  const parts = [colorVertices(pipe,0x505760,.28), colorVertices(plateA,0x888482,.25),
    colorVertices(plateB,0x77767a,.28), colorVertices(tang,0x765e4b,.22),
    ...ribs.map(g => colorVertices(g,0x929398,.23))];
  for (const part of parts) part.computeVertexNormals();
  const pile = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  pile.computeBoundingBox();
  const size = pile.boundingBox!.getSize(new THREE.Vector3());
  return pile.scale(.8 / Math.max(size.x, size.y), .8 / Math.max(size.x, size.y), .68);
}

export function createSalvageItemModel(
  itemId: SalvageItemId,
  woodTexture: THREE.Texture | null,
  pose: 'held' | 'drop' | 'grip',
  shadows: boolean,
): { group: THREE.Group; halfHeight: number; dispose: () => void } {
  const group = new THREE.Group();
  group.name = `salvage-${itemId}`;
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  const materials: THREE.MeshStandardMaterial[] = [];
  const material = (kind: WaterImpactMaterial, opts: THREE.MeshStandardMaterialParameters) => {
    const surface = new THREE.MeshStandardMaterial(opts);
    surface.userData['waterMaterial'] = kind;
    materials.push(surface);
    return surface;
  };
  const add = (geo: THREE.BufferGeometry, surface: THREE.MeshStandardMaterial, x = 0, y = 0, z = 0) => {
    geo.translate(x, y, z);
    const mesh = new THREE.Mesh(geo, surface);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    group.add(mesh);
  };

  const grip = new THREE.Vector3();
  const hand = new THREE.Vector3();
  const tilt = new THREE.Euler(.12, -.28, -.14);

  if (itemId === 'plank') {
    const wood = material('wood', { map: woodTexture, color: woodTexture ? 0xffffff : 0xae7845, roughness: .84 });
    const board = solidProfile([
      [-.074, -.199], [.048, -.204], [.082, -.186], [.077, .194],
      [.034, .204], [.025, .194], [-.071, .201], [-.080, .176],
    ], .036, .005);
    if (pose === 'drop') board.scale(1.2, .98 / .418, 1);
    add(board, wood);
    grip.set(.065, -.102, .012);
    hand.set(.057, -.116, -.117);
    tilt.set(.25, .29, .18);
  } else if (itemId === 'plastic') {
    const plastic = material('plastic', {
      map: getPlasticWear(), color: 0xffffff, vertexColors: true, roughness: .74,
    });
    const shell = tornPlasticShell();
    if (pose !== 'drop') shell.rotateX(-Math.PI / 2).scale(.285, .48, .29);
    add(shell, plastic);
    grip.set(.061, -.029, .014);
    hand.set(.055, -.020, -.065);
    tilt.set(.32, -.28, .22);
  } else if (itemId === 'tool_hammer') {
    const handle = material('wood', { map: woodTexture, color: woodTexture ? 0xe7c69b : 0xc69460, roughness: .85 });
    const block = material('wood', { map: woodTexture, color: woodTexture ? 0xd3ad83 : 0xb4804e, roughness: .91 });
    add(solidProfile([
      [-.020, -.210], [.017, -.210], [.022, -.183], [.019, .114],
      [.017, .152], [-.017, .152], [-.024, .114], [-.025, -.183],
    ], .039, .004), handle);
    add(solidProfile([
      [-.119, .086], [.119, .086], [.119, .204], [-.119, .204],
    ], .114, .005), block);
    grip.set(-.006, -.125, .017);
    hand.set(.012, -.010, -.056);
  } else {
    const item: LooseItemId = itemId;
    if (item === 'scrap') {
      const pile = scrapPile();
      if (pose !== 'drop') pile.scale(.20, .20, .35);
      add(pile, material('metal', { vertexColors: true, roughness: .73, metalness: .46 }));
    } else if (item === 'stone') {
      const rock = lumpyBody([.20, .154, .092], 1.25, 1);
      if (pose !== 'drop') rock.scale(.45, .45, .45);
      add(rock, material('stone', { color: 0x77756f, roughness: .96 }));
    } else if (item === 'raw_potato') {
      add(lumpyBody([.103, .066, .058], 1.6, 2), material('wood', { color: 0xb58b4d, roughness: .93 }));
      const eye = material('wood', { color: 0x73512c, roughness: .94 });
      for (const [x,y,z] of [[-.05,.01,.048],[.027,.026,.048],[.054,-.022,.046],[-.008,-.039,.043]] as const)
        add(new THREE.SphereGeometry(.008, 6, 4).scale(1, .8, .35), eye, x, y, z);
    } else if (item === 'raw_beet') {
      add(lumpyBody([.074, .077, .064], 2, 2), material('wood', { color: 0x8f2847, roughness: .89 }));
      add(solidProfile([[-.024,-.052],[.031,-.055],[.007,-.119],[-.013,-.106]], .023, .005),
        material('wood', { color: 0x782140, roughness: .93 }));
      const stems = material('wood', { color: 0x6e813e, roughness: .88 });
      add(solidProfile([[-.009,.047],[-.001,.084],[-.035,.111],[-.051,.157],[-.021,.148],
        [.009,.11],[.028,.15],[.054,.159],[.05,.123],[.019,.076],[.015,.043]], .010, .002), stems, 0, 0, .012);
    } else {
      const cloth = foldCloth();
      if (pose !== 'drop') cloth.scale(.68, .68, .68);
      add(cloth, material('wood', { color: 0xb58f73, roughness: 1, side: THREE.DoubleSide }));
    }
    if (item === 'raw_beet' && pose !== 'drop') for (const mesh of meshes) mesh.geometry.scale(.82, .82, .82);
    grip.set(.01, -.016, -.028);
    hand.set(.05, -.02, -.06);
  }

  let transform: THREE.Matrix4;
  if (pose === 'held') {
    transform = new THREE.Matrix4().makeRotationFromEuler(tilt);
    transform.setPosition(hand.sub(grip.applyMatrix4(transform)));
  } else {
    transform = new THREE.Matrix4().makeRotationX(-Math.PI * .5);
  }
  const bounds = new THREE.Box3();
  for (const mesh of meshes) {
    mesh.geometry.applyMatrix4(transform);
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox!);
  }
  if (pose !== 'held') {
    const center = bounds.getCenter(new THREE.Vector3());
    for (const mesh of meshes) mesh.geometry.translate(-center.x, -center.y, -center.z);
  }

  return {
    group, halfHeight: bounds.getSize(new THREE.Vector3()).y / 2,
    dispose: () => {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const surface of materials) surface.dispose();
    },
  };
}
