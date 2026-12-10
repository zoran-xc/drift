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

/** A shallow facet strip with two molded ribs, cut from the side of a blue drum. */
function barrelFragment(): THREE.BufferGeometry {
  // [longitudinal position, broken left/right edges, molded rib height]
  const rows = [
    [-.125, -.043, .017, 0], [-.103, -.084, .076, 0], [-.079, -.109, .107, 0],
    [-.066, -.113, .113, .007], [-.053, -.113, .105, 0], [-.022, -.092, .078, 0],
    [.006, -.109, .094, 0], [.034, -.092, .078, 0], [.047, -.079, .094, .005],
    [.060, -.091, .077, 0], [.091, -.064, .049, 0], [.112, -.019, .029, 0],
  ] as const;
  const N = 5;
  const sideVertices = rows.length * N;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const base = new THREE.Color(0x247fae);
  const underside = new THREE.Color(0x164b64);
  const litRib = new THREE.Color(0x69c6df);
  for (const side of [1, -1]) {
    for (const [y, left, right, rib] of rows) {
      for (let i = 0; i < N; i += 1) {
        const x = THREE.MathUtils.lerp(left, right, i / (N - 1));
        positions.push(x, y, side * .0055 + .048 * (x / .115) ** 2 + rib);
        const color = side > 0 ? base.clone().lerp(litRib, .08 + rib * 78) : underside;
        colors.push(color.r, color.g, color.b);
      }
    }
  }
  const face = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, a, c, d);
  for (let j = 0; j < rows.length - 1; j += 1) {
    for (let i = 0; i < N - 1; i += 1) {
      const k = j * N + i, b = k + sideVertices;
      face(k, k + 1, k + N + 1, k + N);
      face(b, b + N, b + N + 1, b + 1);
    }
    const l = j * N, r = l + N - 1;
    face(l, l + N, l + N + sideVertices, l + sideVertices);
    face(r, r + sideVertices, r + N + sideVertices, r + N);
  }
  for (let i = 0; i < N - 1; i += 1) {
    const k = sideVertices - N + i;
    face(i, i + sideVertices, i + sideVertices + 1, i + 1);
    face(k, k + 1, k + sideVertices + 1, k + sideVertices);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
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
  const material = (kind: 'wood' | 'plastic' | 'metal', opts: THREE.MeshStandardMaterialParameters) => {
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
    const plastic = material('plastic', { color: 0xffffff, vertexColors: true, roughness: .47, flatShading: true });
    add(barrelFragment(), plastic);
    grip.set(.079, -.036, .027);
    hand.set(.055, -.020, -.065);
    tilt.set(.32, -.28, .22);
  } else {
    const wood = material('wood', { map: woodTexture, color: woodTexture ? 0xe9bd89 : 0xb77c48, roughness: .82 });
    const steel = material('metal', { color: 0x93a5ae, roughness: .43, metalness: .58 });
    add(solidProfile([
      [-.022, -.208], [.017, -.208], [.026, -.164], [.015, .106], [.009, .16],
      [-.010, .16], [-.017, .083], [-.030, -.165],
    ], .039, .005), wood);
    add(solidProfile([
      [-.117, .170], [-.070, .170], [-.060, .157], [.033, .151], [.055, .130],
      [.039, .118], [-.066, .118], [-.073, .109], [-.117, .109],
    ], .060, .004), steel);
    // Two separate tapered claws with a visible nail-pulling notch.
    for (const z of [-.021, .021]) {
      add(solidProfile([[.032, .151], [.065, .149], [.096, .134], [.113, .102],
        [.101, .095], [.080, .115], [.043, .119]], .016, .002), steel, 0, 0, z);
    }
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
