import * as THREE from 'three';
import { isFloatingSalvage, type FlotsamKind } from '@drift/shared';
import { createFloatingSalvageModel } from './floating-salvage-models.js';
import { getSalvageSurface } from './salvage-surfaces.js';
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
  function finish(scale = 1): Model {
    if (scale !== 1) {
      for (const child of group.children) {
        child.position.multiplyScalar(scale);
        child.scale.multiplyScalar(scale);
      }
    }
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
  const pos: number[] = [], colors: number[] = [], indices: number[] = [], uv: number[] = [];
  const base = new THREE.Color();
  for (const [row, [z, min, max, rise]] of rows.entries()) {
    for (const [col, f] of across.entries()) {
      const nearVein = Math.abs(f) < .03;
      const x = f < 0 ? -f * min : f * max;
      const fold = nearVein ? .004 : .013 * Math.cos(row * 1.9 + col * 1.3) * Math.abs(f);
      pos.push(x, rise + fold - .018 * f * f, z);
      uv.push(row / (rows.length-1),.5 + .5*f);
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
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.scale(.92 / .385, 1.25, .92 / .385);
  geo.computeVertexNormals();
  return geo;
}

export function createPlantFiberModel(count = 1): Model {
  const model = builder('salvage-palm_leaf');
  const sheet = plantSheet();
  for (let i = 0; i < Math.min(count, 4); i += 1) {
    const leaf = model.add(sheet, 0xffffff, .84, getSalvageSurface('leaf'), true);
    leaf.position.set([-.025, .086, -.072, .084][i]!, i * .025, [0, -.066, .055, .095][i]!);
    leaf.rotation.set(i * .05, [-.41, .56, -.94, 1.13][i]!, -.06 * i);
    leaf.scale.setScalar([1, .88, .81, .84][i]!);
  }
  return model.finish();
}

type Builder = ReturnType<typeof builder>;
type BoardPose = readonly [x: number, z: number, yaw: number, breadth: number, length: number];
const BOARD_LAYOUTS: readonly (readonly BoardPose[])[] = [
  [[-.035,-.025,-.47,1.02,1.55],[.064,.052,.42,.79,1.28],[-.091,.057,.93,1.06,1.31]],
  [[.04,.052,.24,.85,1.47],[-.080,-.016,-.59,1.12,1.32],[.039,-.101,.09,.75,1.22]],
  [[.016,-.072,.73,1.19,1.39],[.081,.043,1.22,.98,1.31],[-.069,.101,-.23,.72,1.43]],
  [[-.015,.047,-.12,.91,1.66],[-.083,-.073,-.96,.88,1.26],[.122,.004,.66,1.05,1.20]],
  [[.043,-.014,-.73,1.19,1.31],[-.075,.061,-.27,.89,1.47],[.020,-.117,.35,.77,1.15]],
  [[-.055,.01,.33,.86,1.26],[.063,-.092,-.37,1.08,1.66],[.102,.091,.83,.72,1.15]],
];

const BOTTLES = [
  { body: 0xe5e4d8, label: 0xb7cbc0, rule: 0x527b8b, cap: 0xf0eee6, roughness: .57, opacity: 1 },
  { body: 0xc4d5cd, label: 0xae3535, rule: 0xeed7cc, cap: 0xa92e2d, roughness: .39, opacity: .88 },
  { body: 0x64976b, label: 0x446c4b, rule: 0xe3c77f, cap: 0x85a960, roughness: .39, opacity: .89 },
  { body: 0x9fcbda, label: 0xe3e5df, rule: 0x65a5bb, cap: 0xd1e5eb, roughness: .32, opacity: .66 },
] as const;

function displayBottle(model: Builder, variant: number): void {
  const style = variant % BOTTLES.length;
  const colors = BOTTLES[style]!;
  const crushed = variant >= BOTTLES.length;
  const diameter = [1.06,1.03,1.01,.93][style]!;
  const tall = [1,.99,1.045,1.07][style]!;
  const bodyProfile: readonly Point[] = [[0,-.155],[.043,-.155],[.052,-.146],[.053,-.131],
    [.052,-.119],[.052,-.107],[.051,-.099],[.051,-.066],[.052,-.034],[.052,-.016],
    [.052,.025],[.050,.045],[.046,.067],[.036,.086],[.025,.106],[.017,.123],[.016,.151],[0,.151]];
  const profile = [...bodyProfile] as Point[];
  if (style === 1) {
    // Soft-drink PET contour: sculpted waist and a wider shoulder/lower skirt.
    profile.splice(6, 7, [.047,-.099],[.042,-.066],[.043,-.034],[.046,-.016],
      [.051,.025],[.053,.045],[.048,.067]);
  } else if (style === 2) {
    profile.splice(10, 4, [.055,.025],[.054,.049],[.049,.072],[.037,.091]);
  } else if (style === 3) {
    profile.splice(5, 7, [.053,-.110],[.047,-.102],[.053,-.094],[.047,-.086],
      [.053,-.077],[.048,-.070],[.052,-.061],[.051,-.048],[.049,-.035],[.051,-.022],
      [.051,-.010],[.049,.002],[.051,.018],[.049,.030],[.048,.047]);
  }
  function radiusAt(y: number): number {
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1]!, b = profile[i]!;
      if (y <= b[1]) return THREE.MathUtils.lerp(a[0], b[0], (y - a[1]) / Math.max(.00001, b[1] - a[1]));
    }
    return 0;
  }
  function shell(points: readonly Point[], scale = 1): THREE.BufferGeometry {
    const contour = [new THREE.Vector2(points[0]![0] * diameter, points[0]![1])];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const slices = Math.max(1, Math.ceil((b[1] - a[1]) / .012));
      for (let j = 1; j <= slices; j++) {
        contour.push(new THREE.Vector2(THREE.MathUtils.lerp(a[0], b[0], j / slices) * diameter,
          THREE.MathUtils.lerp(a[1], b[1], j / slices)));
      }
    }
    const geometry = new THREE.LatheGeometry(contour, 26);
    const pos = geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const lateral = pos.getX(i), y = pos.getY(i), depth = pos.getZ(i);
      const phase = Math.atan2(lateral, depth);
      const foot = .0040 * Math.cos(phase * 5) * THREE.MathUtils.smoothstep(-y, .124, .148);
      const crease = crushed ? Math.exp(-(((y + .036) / .087) ** 2)) : 0;
      const crushedDepth = depth * (1 - crease * (.65 + .14 * Math.sin(phase * 3 + y * 33)));
      const wrinkle = crease * .018 * Math.cos(phase * 2.5 + y * 58);
      pos.setXYZ(i,
        (y * tall * (crushed ? .86 : 1) + wrinkle) * scale,
        (crushedDepth + foot + crease * .014 * Math.sin(y * 31)) * scale,
        (lateral * (1 + crease * .14) + crease * .018 * Math.cos(y * 32)) * scale);
    }
    // Axis permutation above is a positive rotation, so the shell keeps its outward winding.
    geometry.computeVertexNormals();
    return geometry;
  }
  const body = model.add(shell(profile), colors.body, colors.roughness);
  const material = body.material as THREE.MeshStandardMaterial;
  material.flatShading = false;
  if (colors.opacity < 1) {
    material.transparent = true;
    material.depthWrite = false;
    material.opacity = colors.opacity;
  }
  const middle = style === 3 ? .013 : -.007;
  const labelRange = (a: number, b: number, inset: number): Point[] => {
    const ys = [a, ...profile.map(p => p[1]).filter(y => y > a && y < b), b];
    return ys.map(y => [radiusAt(y) + inset, y]);
  };
  model.add(shell(labelRange(middle - .038, middle + .026, .0028)), colors.label, .76);
  model.add(shell(labelRange(middle - .024, middle - .016, .0044)), colors.rule, .7);
  const cap = model.add(cylinder(.019, .0195, .023, 20), colors.cap, .71);
  cap.position.x = .152 * tall * (crushed ? .86 : 1);
}

const JUGS = [
  { body: 0xd8d9ca, cap: 0xcbd5cf, paper: 0xe4e5d7, ink: 0x4a7f9d },
  { body: 0x346b92, cap: 0xe5e2d6, paper: 0xdce8e5, ink: 0x286c9a },
  { body: 0x44474a, cap: 0x35373a, paper: 0xb6ad89, ink: 0x616153 },
] as const;

function displayJug(model: Builder, variant: number): void {
  const colors = JUGS[variant]!;
  const can = variant === 2, blue = variant === 1;
  const shape = outline(can
    ? [[-.193,-.108],[.158,-.108],[.187,-.077],[.184,.071],[.151,.102],[.086,.121],
      [.024,.143],[-.095,.143],[-.143,.110],[-.193,.102]]
    : blue ? [[-.199,-.083],[-.135,-.122],[.118,-.112],[.177,-.060],[.180,.011],
      [.142,.024],[.147,.079],[.095,.113],[-.100,.128],[-.152,.103]]
    : [[-.181,-.088],[-.126,-.120],[.104,-.117],[.166,-.083],[.182,-.040],
      [.143,-.008],[.137,.043],[.153,.074],[.096,.126],[-.101,.126],[-.161,.093]]);
  shape.holes.push(outline(can
    ? [[-.083,.076],[-.057,.105],[.046,.105],[.080,.080],[.055,.061],[-.063,.061]]
    : [[.038,.055],[.105,.049],[.113,.078],[.075,.094],[.029,.078]]));
  model.add(new THREE.ExtrudeGeometry(shape, { depth: .106, bevelThickness: can ? .011 : .020,
    bevelSize: can ? .010 : .017, bevelSegments: 2, steps: 1 }).translate(0,0,-.053).rotateX(-Math.PI / 2),
    colors.body, can ? .88 : .64);
  const cap = model.add(cylinder(can ? .026 : .031, can ? .030 : .033, .037, 15), colors.cap, .7);
  cap.position.set(can ? .178 : .176, .002, can ? -.078 : .059);
  cap.rotation.y = can ? .37 : .11;
  const baseLabel = model.add(new THREE.BoxGeometry(can ? .091 : .136, .0018, can ? .060 : .088), colors.paper, .81);
  baseLabel.position.set(can ? .093 : -.049, can ? .064 : .073, can ? .040 : .012);
  baseLabel.rotation.y = can ? -.07 : .06;
  const ink = model.add(new THREE.BoxGeometry(.044,.0018,.010), colors.ink, .9);
  ink.position.set(baseLabel.position.x + .012, baseLabel.position.y + .0014, baseLabel.position.z - .007);
  if (can) {
    for (const angle of [-.64,.64]) {
      const rib = model.add(new THREE.BoxGeometry(.151,.004,.011), 0x505256, .91);
      rib.rotation.y = angle;
      rib.position.set(-.043,.065,.024);
    }
  }
}

export function createFlotsamModel(kind: FlotsamKind, woodTexture: THREE.Texture, seed = 0): Model {
  const variant = Math.trunc(seed) >>> 0;
  if (isFloatingSalvage(kind)) return createFloatingSalvageModel(kind, woodTexture, variant);
  if (kind === 'leaf' || kind === 'leaf-pair' || kind === 'leaf-bundle') {
    return createPlantFiberModel(kind === 'leaf' ? 1 : kind === 'leaf-pair' ? 2 : 3);
  }
  const model = builder(`flotsam-${kind}`);
  if (kind === 'plank' || kind === 'plank-pair' || kind === 'plank-bundle' || kind === 'plastic-shard') {
    const base = createSalvageItemModel(kind === 'plastic-shard' ? 'plastic' : 'plank', woodTexture, 'drop', true);
    model.cleanups.push(base.dispose);
    const num = kind === 'plank-pair' ? 2 : kind === 'plank-bundle' ? 3 : 1;
    const poses = BOARD_LAYOUTS[variant % BOARD_LAYOUTS.length]!;
    for (let i = 0; i < num; i++) {
      const mesh = base.group.children[0]!.clone();
      if (kind === 'plastic-shard') {
        mesh.scale.setScalar(.90 + (variant % 3) * .06);
      } else {
        const [x,z,yaw,breadth,length] = poses[i]!;
        mesh.position.set(x, i * base.halfHeight * 1.82, z);
        mesh.rotation.set(i * .017, yaw, -.018 * i);
        mesh.scale.set(breadth, 1, .97 + (length - 1.36) * .29);
      }
      model.group.add(mesh);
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
    displayBottle(model, variant % (BOTTLES.length * 2));
  } else if (kind === 'plastic-jug') {
    displayJug(model, variant % JUGS.length);
  } else {
    const colors = [
      [0xd4cab6, 0x718f96, 0xc6c5b5], [0xcac9bb,0x8b695c,0xc2b09f], [0x6d9292,0xb7d0bc,0x628087],
    ][variant % 3]!;
    model.add(cylinder(.074, .080, .151, 18), colors[0]!, .48);
    const wrapper = model.add(cylinder(.080, .082, .091, 18), colors[1]!, .69);
    wrapper.position.x = -.017;
    const lid = model.add(cylinder(.086,.086,.022,18), colors[2]!, .67);
    lid.position.x = .080;
    for (const offset of [-.077,.087]) {
      const lip = model.add(new THREE.TorusGeometry(.078,.0035,5,18).rotateY(Math.PI / 2), colors[2]!, .56);
      lip.position.x = offset;
    }
  }
  return model.finish(kind === 'plastic-bottle' ? 1.9 : 1);
}
