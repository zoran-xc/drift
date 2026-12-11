import * as THREE from 'three';
import type { WaterImpactMaterial } from '@drift/shared';
import { getSalvageSurface } from './salvage-surfaces.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SALVAGE_ITEMS = ['plank', 'plastic', 'tool_hammer', 'scrap', 'nail', 'stone', 'raw_potato', 'raw_beet', 'cloth'] as const;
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

type BottleRing = readonly [axis: number, radius: number];

// Two halves of one tapered bottle: they share a cut ring, but only one has the shoulder and neck.
function splitBottle(): THREE.BufferGeometry {
  const slices = 16, wall = .008;
  const vertices: number[] = [], uv: number[] = [], colors: number[] = [];
  const seam = [.014,.018,.004,-.024,-.014,.022,.006,-.016,-.015,.009,.027,.014,-.007,-.026,-.005,.016];
  function piece(profile: readonly BottleRing[], angle: number, x: number, y: number, z: number) {
    const start = vertices.length;
    const ring = ([axis,r]: BottleRing, step: number, cut: boolean) => {
      const f = step / slices, a = f * Math.PI * 2;
      const squash = 1 - .05 * Math.cos(4 * a);
      return [axis + (cut ? seam[step % slices]! : 0),
        Math.sin(a) * r * .84 * squash, Math.cos(a) * r * squash, f] as const;
    };
    type Corner = ReturnType<typeof ring>;
    let shade = 1;
    const point = ([ax,py,pz,t]: Corner) => {
      vertices.push(ax,py,pz);
      uv.push(t,ax * 1.31 + .5);
      colors.push(shade,shade,shade);
    };
    const strip = (a: BottleRing, b: BottleRing, cutA = false, cutB = false) => {
      for (let j = 0; j < slices; j++) {
        const p = ring(a,j,cutA), q = ring(a,j+1,cutA), r = ring(b,j,cutB), t = ring(b,j+1,cutB);
        point(p); point(r); point(t);
        point(p); point(t); point(q);
      }
    };
    const tracks = profile.map(([ax,r]) => [ax,Math.max(0,r-wall)] as const);
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i-1]!, b = profile[i]!;
      strip(a,b,a[0] === 0,b[0] === 0);
    }
    const end = profile.length-1;
    shade = 1.10;
    strip(profile[end]!,tracks[end]!,profile[end]![0] === 0,profile[end]![0] === 0);
    shade = .62;
    for (let i = end; i > 0; i--) {
      const a = tracks[i]!, b = tracks[i-1]!;
      strip(a,b,a[0] === 0,b[0] === 0);
    }
    shade = 1.10;
    strip(tracks[0]!,profile[0]!,profile[0]![0] === 0,profile[0]![0] === 0);
    const sin = Math.sin(angle), cos = Math.cos(angle);
    for (let i = start; i < vertices.length; i += 3) {
      const a = vertices[i]!, b = vertices[i+2]!;
      vertices[i] = a * cos + b * sin + x;
      vertices[i+1] = vertices[i+1]! + y;
      vertices[i+2] = -a * sin + b * cos + z;
    }
  }
  piece([[-.263,0],[-.263,.113],[-.231,.150],[-.169,.163],[0,.164]], .26, -.075, 0, -.060);
  piece([[0,.164],[.117,.153],[.169,.136],[.237,.061],[.254,.050],[.286,.050],[.286,.061],[.313,.061]],
    -.32, .065, .008, .090);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

function colorVertices(geometry: THREE.BufferGeometry, tint: number): THREE.BufferGeometry {
  const rgb = new THREE.Color(tint);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors,i);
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

// Structural shapes only: flanged pipe, torn folded sheet, perforated mounting strap.
function scrapPile(): THREE.BufferGeometry {
  const profile = [[.084,-.204],[.107,-.204],[.103,-.179],[.102,.173],[.132,.205],
    [.130,.226],[.102,.226],[.082,.205],[.080,-.180],[.084,-.204]]
    .map(([r,y]) => new THREE.Vector2(r!,y!));
  const tube = new THREE.LatheGeometry(profile, 14);
  const pipe = tube.toNonIndexed();
  tube.dispose();
  pipe.rotateX(Math.PI * .29).rotateZ(-.89).translate(.05,.132,-.015);
  const sheet = solidProfile([[-.245,-.119],[-.184,-.154],[-.075,-.136],[.123,-.165],
    [.205,-.103],[.184,-.045],[.237,.036],[.173,.087],[.145,.149],[-.015,.099],[-.163,.134],[-.232,.069]], .018, .003);
  const positions = sheet.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    positions.setZ(i,positions.getZ(i) + Math.max(0,x-.024)*.39 + Math.max(0,-x-.105)*.56);
  }
  sheet.rotateZ(-.38).rotateY(-.13).translate(.067,-.116,.020);
  const mount = new THREE.Shape([[-.203,-.059],[.121,-.064],[.176,-.026],[.188,.053],[-.185,.066]]
    .map(([x,y]) => new THREE.Vector2(x,y)));
  for (const x of [-.122,.039]) {
    const hole = new THREE.Path();
    hole.absarc(x,0,.025,0,Math.PI * 2,true);
    mount.holes.push(hole);
  }
  const strap = new THREE.ExtrudeGeometry(mount,{depth:.018,bevelEnabled:false,curveSegments:4});
  strap.clearGroups();
  const strapUV = strap.getAttribute('uv');
  for (let i = 0; i < strapUV.count; i++)
    strapUV.setXY(i,(strapUV.getX(i)+.23)*2.1,(strapUV.getY(i)+.14)*5);
  strap.rotateZ(.57).rotateY(.26).translate(-.12,-.070,.087);

  const parts = [colorVertices(pipe,0x78828b),colorVertices(sheet,0xb5b4ad),colorVertices(strap,0x9a9087)];
  for (const part of parts) part.computeVertexNormals();
  const pile = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  pile.computeBoundingBox();
  const size = pile.boundingBox!.getSize(new THREE.Vector3());
  const fit = .8 / Math.max(size.x,size.y);
  return pile.scale(fit,fit,.68);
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
      map: getSalvageSurface('plastic'), color: 0xf4bd39, vertexColors: true, roughness: .70,
    });
    const shell = splitBottle();
    if (pose === 'drop') shell.rotateX(Math.PI / 2);
    else shell.scale(.28,.30,.29).rotateX(Math.PI / 2);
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
      add(pile, material('metal', { vertexColors: true, map: getSalvageSurface('metal'),
        bumpMap: getSalvageSurface('metal'), bumpScale: .008, roughness: .82, metalness: .34 }));
    } else if (item === 'nail') {
      // A single closed profile forms the point, shank and bevelled struck head.
      const nail = new THREE.LatheGeometry([
        [0, -.088], [.008, -.062], [.008, .061], [.011, .065],
        [.025, .065], [.027, .068], [.027, .075], [.023, .079], [0, .079],
      ].map(([r, y]) => new THREE.Vector2(r!, y!)), 12);
      nail.rotateZ(-.32);
      add(nail, material('metal', { color: 0xb3c2c9, map: getSalvageSurface('metal'),
        bumpMap: getSalvageSurface('metal'), bumpScale: .0007, roughness: .48, metalness: .38 }));
    } else if (item === 'stone') {
      const rock = lumpyBody([.20, .154, .092], 1.25, 1);
      if (pose !== 'drop') rock.scale(.45, .45, .45);
      add(rock, material('stone', { color: 0x8f8c83, map: getSalvageSurface('stone'), roughness: .96 }));
    } else if (item === 'raw_potato') {
      add(lumpyBody([.103, .066, .058], 1.6, 2), material('wood', {
        color: 0xc39857, map: getSalvageSurface('produce'), roughness: .93,
      }));
    } else if (item === 'raw_beet') {
      add(lumpyBody([.074, .077, .064], 2, 2), material('wood', { color: 0x9d3150, map: getSalvageSurface('produce'), roughness: .89 }));
      add(solidProfile([[-.024,-.052],[.031,-.055],[.007,-.119],[-.013,-.106]], .023, .005),
        material('wood', { color: 0x782140, map: getSalvageSurface('produce'), roughness: .93 }));
      const stems = material('wood', { color: 0x6e813e, map: getSalvageSurface('leaf'), roughness: .88 });
      add(solidProfile([[-.009,.047],[-.001,.084],[-.035,.111],[-.051,.157],[-.021,.148],
        [.009,.11],[.028,.15],[.054,.159],[.05,.123],[.019,.076],[.015,.043]], .010, .002), stems, 0, 0, .012);
    } else {
      const cloth = foldCloth();
      if (pose !== 'drop') cloth.scale(.68, .68, .68);
      add(cloth, material('wood', { color: 0xc5a48a, map: getSalvageSurface('cloth'), roughness: 1, side: THREE.DoubleSide }));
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
