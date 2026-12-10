import * as THREE from 'three';

export type SalvageItemId = 'plank' | 'plastic' | 'tool_hammer';

export function isSalvageItem(itemId: string): itemId is SalvageItemId {
  return itemId === 'plank' || itemId === 'plastic' || itemId === 'tool_hammer';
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

/** Scuffed round blank cut out of recovered blue barrel plastic. */
function bluePlasticDisc(): THREE.BufferGeometry {
  const points: Point[] = Array.from({ length: 36 }, (_, i) => {
    const angle = i * Math.PI / 18;
    const radius = .191 - (i === 6 ? .009 : i === 7 ? .005 : 0);
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
  const geometry = solidProfile(points, .040, .006);
  const positions = geometry.getAttribute('position');
  const color = new THREE.Color();
  const base = new THREE.Color(0x287ca1), edge = new THREE.Color(0x64a7bf);
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i);
    color.copy(base).lerp(edge, .10 + .10 * Math.sin(y * 9 + x * 19) ** 2
      + (Math.abs(positions.getZ(i)) > .023 ? 0 : .13));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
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
  const material = (kind: 'wood' | 'plastic', opts: THREE.MeshStandardMaterialParameters) => {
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
    if (pose === 'drop') board.scale(1.2, .70 / .418, 1);
    add(board, wood);
    grip.set(.065, -.102, .012);
    hand.set(.057, -.116, -.117);
    tilt.set(.25, .29, .18);
  } else if (itemId === 'plastic') {
    const plastic = material('plastic', {
      map: getPlasticWear(), color: 0xffffff, vertexColors: true, roughness: .74,
    });
    const disc = bluePlasticDisc();
    if (pose !== 'drop') disc.scale(.39, .39, .60);
    add(disc, plastic);
    grip.set(.063, -.034, .014);
    hand.set(.055, -.020, -.065);
    tilt.set(.32, -.28, .22);
  } else {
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
