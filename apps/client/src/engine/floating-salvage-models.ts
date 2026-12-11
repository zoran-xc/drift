import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSalvageSurface } from './salvage-surfaces.js';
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
      const map = wood
        ? kind === 'leafy-trunk' ? getSalvageSurface('bark') : woodTexture
        : kind === 'drift-sofa' ? getSalvageSurface(color === 0x858685 ? 'metal' : 'cloth')
        : kind === 'leafy-trunk' ? getSalvageSurface('leaf') : null;
      batch = { material: new THREE.MeshStandardMaterial({
        color, map, roughness: .87, flatShading: kind !== 'drift-sofa',
        bumpMap: kind === 'drift-sofa' ? map : null, bumpScale: .0015,
      }), shapes: [] };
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
    // IKEA KLIPPAN two-seater: a continuous seat/back, rectangular padded arms, short legs.
    const cloth = 0x899498, wetCloth = 0x647179, steel = 0x858685;
    const pad = (x: number, y: number, z: number, w: number, h: number, d: number, radius: number, slope = 0) =>
      add(new RoundedBoxGeometry(w, h, d, 1, radius).rotateX(slope).translate(x,y,z), cloth);
    add(new RoundedBoxGeometry(1.78,.24,.86,1,.038).translate(0,-.186,0), wetCloth);
    pad(0,-.048,.065,1.36,.254,.72,.092);
    pad(0,.136,-.298,1.46,.44,.205,.064,-.13);
    for (const x of [-.797,.797]) {
      pad(x,.017,.018,.198,.635,.851,.045);
      for (const z of [-.316,.335])
        add(new THREE.CylinderGeometry(.019,.020,.105,8).translate(x * .98,-.346,z), steel);
    }
  } else {
    // USGS woody-debris photographs: exposed root fan, tapered crooked trunk and branches on one end.
    const v = ([x,y,z]: readonly [number,number,number]) => new THREE.Vector3(x,y,z);
    const bark = 0x947757, wetBark = 0x725a44;
    const limb = (from: THREE.Vector3, to: THREE.Vector3, base: number, tip: number, color = bark) => {
      const direction = new THREE.Vector3().subVectors(to,from);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.clone().normalize());
      const center = from.clone().lerp(to,.5);
      const segment = new THREE.CylinderGeometry(tip,base,direction.length(),7);
      add(segment.applyQuaternion(q).translate(center.x,center.y,center.z), color, true);
    };
    const root = v([-.59,-.038,.01]), knee = v([-.22,-.027,.04]), fork = v([.16,.009,-.043]);
    const crown = v([.53,.095,-.105]);
    const centers = [root,knee,fork,crown], radii = [.131,.101,.077,.039];
    const trunk = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(centers), 9, 1, 8, false);
    const p = trunk.getAttribute('position');
    const uv = trunk.getAttribute('uv');
    const curve = trunk.parameters.path;
    const point = new THREE.Vector3(), center = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = uv.getX(i), at = Math.min(2, Math.floor(t * 3));
      curve.getPointAt(t,center);
      const radius = THREE.MathUtils.lerp(radii[at]!, radii[at+1]!, t * 3 - at);
      const flutes = 1 + .09 * Math.cos(4 * Math.PI * uv.getY(i) + 7 * t);
      point.fromBufferAttribute(p,i).sub(center).multiplyScalar(radius * flutes).add(center);
      p.setXYZ(i,point.x,point.y,point.z);
      uv.setXY(i,uv.getY(i),t);
    }
    trunk.computeVertexNormals();
    add(trunk,bark,true);
    limb(v([-.615,-.033,.01]),root,.085,.131,wetBark);
    limb(crown,v([.564,.108,-.116]),.039,.019,bark);
    const roots = [
      [[-.787,.080,.232],[-.69,-.025,.096]], [[-.776,.077,-.235],[-.662,.025,-.127]],
      [[-.78,-.085,.306],[-.67,-.043,.178]], [[-.764,.182,-.109],[-.677,.100,-.072]],
      [[-.783,-.153,-.145],[-.699,-.103,-.103]],
    ] as const;
    for (let i = 0; i < roots.length; i++) {
      const [tip, elbow] = roots[i]!;
      limb(root,v(elbow),.069 - i * .004,.033,wetBark);
      limb(v(elbow),v(tip),.035,.008,bark);
    }
    const shoots = [
      { start: fork, elbow:[.307,.115,.136], end:[.57,.198,.321], spread:.20 },
      { start: crown, elbow:[.643,.146,-.198], end:[.746,.222,-.304], spread:.22 },
      { start: crown, elbow:[.66,.135,.01], end:[.751,.176,.150], spread:.16 },
      { start: fork, elbow:[.264,.061,-.213], end:[.397,.101,-.393], spread:.17 },
    ] as const;
    for (let i = 0; i < shoots.length; i++) {
      const { start, elbow, end, spread } = shoots[i]!;
      const mid = v(elbow), tip = v(end);
      limb(start,mid,.043,.025); limb(mid,tip,.025,.006);
      for (let j = 0; j < 3; j++) {
        const from = mid.clone().lerp(tip,.26 + j * .28);
        const a = i * 1.86 + (j % 2 ? -1 : 1) * (.58 + .13 * j);
        const tw = from.clone().add(v([Math.cos(a) * spread,.065,Math.sin(a) * spread]));
        limb(from,tw,.009,.003,bark);
        for (let k = 0; k < 3; k++) {
          const p = from.clone().lerp(tw,.47 + .24 * k);
          const side = k === 1 ? -.8 : .65, angle = -a + side;
          const leaf = new THREE.SphereGeometry(1,7,4).scale(.081 + k * .009,.006,.029)
            .rotateX(.30 * side).rotateZ(.18 * side).rotateY(angle)
            .translate(p.x + Math.cos(angle) * .046, p.y + .019, p.z - Math.sin(angle) * .046);
          add(leaf, [0x526936,0x76924b,0x8b9c54][(i+j+k) % 3]!);
        }
      }
    }
    // Keep the original drop envelope; the structural shape, not the hit area, changes.
    let low = Infinity, high = -Infinity;
    for (const { shapes } of parts.values()) for (const shape of shapes) {
      shape.computeBoundingBox();
      low = Math.min(low,shape.boundingBox!.min.x);
      high = Math.max(high,shape.boundingBox!.max.x);
    }
    for (const { shapes } of parts.values()) for (const shape of shapes) shape.scale(1.6 / (high-low),1,1);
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
