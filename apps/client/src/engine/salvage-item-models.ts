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

/** Thin, torn fragment of a molded blue drum; keep its original curve and softened ribs. */
function barrelFragment(): THREE.BufferGeometry {
  // Longitudinal position, uneven left/right breaks, molded rib height.
  const rows = [
    [-.139, -.094, -.046, 0], [-.129, -.118, .021, 0], [-.115, -.141, .087, 0],
    [-.099, -.132, .126, 0], [-.086, -.119, .140, .001], [-.077, -.125, .145, .0046],
    [-.066, -.136, .135, .001], [-.053, -.143, .123, 0], [-.036, -.137, .114, 0],
    [-.018, -.145, .107, 0], [.002, -.138, .130, 0], [.018, -.116, .145, 0],
    [.028, -.095, .139, 0], [.038, -.119, .147, .001], [.046, -.114, .144, .0044],
    [.054, -.107, .150, .001], [.064, -.097, .135, 0], [.079, -.084, .126, 0],
    [.089, -.062, .137, 0], [.101, -.043, .122, 0], [.116, .004, .112, 0],
    [.133, .068, .102, 0], [.137, .079, .094, 0],
  ] as const;
  const across = 10;
  const sideVertices = rows.length * across;
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const blue = new THREE.Color(0x287899);
  const underside = new THREE.Color(0x18516c);
  const pale = new THREE.Color(0x76b2c5);
  const color = new THREE.Color();
  for (const side of [1, -1]) {
    for (const [y, left, right, rib] of rows) {
      for (let i = 0; i < across; i += 1) {
        const u = i / (across - 1);
        const x = THREE.MathUtils.lerp(left, right, u);
        const along = y / .14;
        const acrossRoll = (x + .010) / .155;
        const thinWall = .0048 + .0008 * Math.cos(x * 45 + y * 8);
        const moldedCurve = .047 * acrossRoll ** 2 + .007 * along * acrossRoll + .003 * Math.sin(along * 5 + acrossRoll);
        const fractureBleach = Math.pow(Math.abs(u - .5) * 2, 11);
        positions.push(x, y, side * thinWall + moldedCurve + rib * (.86 + .14 * Math.cos(x * 22)));
        uv.push((x + .152) / .310, (y + .140) / .280);
        color.copy(side > 0 ? blue : underside).lerp(pale,
          .045 * (1 + Math.sin(x * 47 + y * 22)) + rib * 36 + fractureBleach * .20);
        colors.push(color.r, color.g, color.b);
      }
    }
  }
  const face = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, a, c, d);
  for (let j = 0; j < rows.length - 1; j += 1) {
    for (let i = 0; i < across - 1; i += 1) {
      const k = j * across + i, b = k + sideVertices;
      face(k, k + 1, k + across + 1, k + across);
      face(b, b + across, b + across + 1, b + 1);
    }
    const l = j * across, r = l + across - 1;
    face(l, l + across, l + across + sideVertices, l + sideVertices);
    face(r, r + sideVertices, r + across + sideVertices, r + across);
  }
  for (let i = 0; i < across - 1; i += 1) {
    const k = sideVertices - across + i;
    face(i, i + sideVertices, i + sideVertices + 1, i + 1);
    face(k, k + 1, k + sideVertices + 1, k + sideVertices);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createSalvageItemModel(
  itemId: SalvageItemId,
  woodTexture: THREE.Texture | null,
  pose: 'held' | 'drop',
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
    add(solidProfile([
      [-.074, -.199], [.048, -.204], [.082, -.186], [.077, .194],
      [.034, .204], [.025, .194], [-.071, .201], [-.080, .176],
    ], .036, .005), wood);
    grip.set(.065, -.102, .012);
    hand.set(.057, -.116, -.117);
    tilt.set(.25, .29, .18);
  } else if (itemId === 'plastic') {
    const plastic = material('plastic', {
      map: getPlasticWear(), color: 0xffffff, vertexColors: true, roughness: .74,
    });
    add(barrelFragment(), plastic);
    grip.set(.091, -.036, .028);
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
  if (pose === 'drop') {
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
