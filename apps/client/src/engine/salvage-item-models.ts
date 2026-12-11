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

// An open, curved shell; the alternating edge points form the tear, not paint.
function tornPlasticShell(): THREE.BufferGeometry {
  const rim: readonly Point[] = [
    [-.31,-.09],[-.28,-.17],[-.17,-.23],[-.04,-.24],[.11,-.22],[.22,-.17],[.31,-.07],
    [.25,-.048],[.285,-.013],[.18,.007],[.185,.023],[.198,.026],[.17,.04],
    [.19,.111],[.102,.096],[.077,.117],[.020,.089],[.022,.153],[-.046,.135],[-.062,.148],
    [-.09,.136],[-.11,.23],[-.154,.187],[-.23,.181],[-.215,.111],[-.255,.094],[-.28,.052],
  ];
  const blank = solidProfile(rim, .014, .003);
  const source = blank.getAttribute('position');
  const verts: number[] = [], uv: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const point = new THREE.Vector3();
  for (let i = 0; i < source.count; i += 3) {
    a.fromBufferAttribute(source, i);
    b.fromBufferAttribute(source, i + 1).sub(a);
    c.fromBufferAttribute(source, i + 2).sub(a);
    const segments = 4;
    const vertex = (u: number, v: number) => {
      point.copy(a).addScaledVector(b, u / segments).addScaledVector(c, v / segments);
      const { x, y, z } = point;
      verts.push(x, y, z + 1.1 * (x * x + y * y * .52) + .006 * Math.sin(37 * y + 3 * x));
      uv.push((x + .32) / .64, (y + .25) / .50);
    };
    // Split all shared edges equally before curving them, so no T-junction leaks through the shell.
    for (let u = 0; u < segments; u++) for (let v = 0; v < segments - u; v++) {
      vertex(u, v); vertex(u + 1, v); vertex(u, v + 1);
      if (u + v < segments - 1) { vertex(u + 1, v); vertex(u + 1, v + 1); vertex(u, v + 1); }
    }
  }
  blank.dispose();
  const geometry = new THREE.BufferGeometry();
  const p = new THREE.Float32BufferAttribute(verts, 3);
  geometry.setAttribute('position', p);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const base = new THREE.Color(0xd89713), light = new THREE.Color(0xffd74f);
  const colors = new Float32Array(p.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    color.copy(base).lerp(light, .46 + .25 * Math.cos(y * 13 + x * 4)).toArray(colors, i * 3);
  }
  geometry.computeVertexNormals();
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

function scrapPile(): THREE.BufferGeometry {
  const parts = Array.from({ length: 6 }, (_, i) => {
    const angle = i * 2.39;
    const chunk = i % 2 === 0
      ? solidProfile([[-.166,-.041],[-.135,-.078],[.059,-.077],[.145,-.049],[.217,.045],
        [.12,.067],[.077,.048],[-.027,.083],[-.157,.061]], .019 + .008 * i, .004)
      : lumpyBody([.17 + .013 * i, .085 + .011 * (i % 3), .045 + .012 * (i % 2)], i);
    if (i % 2 === 0) {
      const positions = chunk.getAttribute('position');
      for (let v = 0; v < positions.count; v++) {
        const x = positions.getX(v);
        positions.setZ(v, positions.getZ(v) + Math.max(0, x - .015) * (.42 + .15 * i));
      }
      chunk.computeVertexNormals();
    }
    chunk.rotateZ(angle * .73);
    chunk.rotateY((i % 3 - 1) * .36);
    chunk.translate(Math.cos(angle) * .26, Math.sin(angle) * .165, (i % 3) * .042);
    const pos = chunk.getAttribute('position');
    const color = new THREE.Color([0x727881, 0x8b8480, 0x5d646b, 0x79695b, 0x9c8b76, 0x646973][i]);
    const colors = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) color.toArray(colors, v * 3);
    chunk.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return chunk;
  });
  const pile = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  pile.computeBoundingBox();
  const size = pile.boundingBox!.getSize(new THREE.Vector3());
  pile.scale(.8 / Math.max(size.x, size.y), .8 / Math.max(size.x, size.y), 1);
  return pile;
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
    if (pose !== 'drop') shell.scale(.285, .285, .45);
    add(shell, plastic);
    grip.set(.063, -.034, .014);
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
