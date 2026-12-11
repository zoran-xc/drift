import * as THREE from 'three';
import { getPixelTexturePack } from './pixel-textures.js';

let cartonMap: THREE.CanvasTexture | null = null;

function recycledCardboard(): THREE.CanvasTexture | null {
  if (cartonMap || typeof document === 'undefined') return cartonMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ae865a';
  ctx.fillRect(0, 0, 192, 192);
  let seed = 7231;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 440; i++) {
    ctx.fillStyle = i % 3 ? 'rgba(221,189,145,.12)' : 'rgba(87,55,35,.18)';
    ctx.fillRect(random() * 192, random() * 192, 1 + random() * 9, .4 + random() * 2);
  }
  for (let i = 0; i < 38; i++) {
    ctx.fillStyle = i % 3 ? 'rgba(109,73,43,.12)' : 'rgba(241,211,159,.15)';
    ctx.fillRect(random() * 192, random() * 192, 2 + random() * 15, .7 + random() * 1.8);
  }
  cartonMap = new THREE.CanvasTexture(canvas);
  cartonMap.colorSpace = THREE.SRGBColorSpace;
  return cartonMap;
}

export function createDropParcelModel(icon: THREE.Texture, wooden = false): {
  group: THREE.Group;
  halfHeight: number;
  dispose: () => void;
} {
  const [width, height, depth] = wooden ? [.46, .29, .39] : [.353, .240, .292];
  const group = new THREE.Group();
  group.name = wooden ? 'wooden-drop-crate' : 'recycled-drop-parcel';
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const standard = (opts: THREE.MeshStandardMaterialParameters) => {
    const material = new THREE.MeshStandardMaterial(opts);
    materials.add(material);
    return material;
  };
  const exterior = standard({ color: wooden ? 0xa88961 : 0xffffff, map: wooden ? getPixelTexturePack().raftDeckWood : recycledCardboard(), roughness: 1 });
  const fold = standard({ color: 0x765033, roughness: 1 });
  const paper = standard({ color: 0xe0d9bb, roughness: .93 });
  const ink = standard({ color: 0x6d796c, roughness: .88 });
  const printing = new THREE.MeshBasicMaterial({ map: icon, transparent: true, alphaTest: .12, depthWrite: false });
  materials.add(printing);
  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, container = group): THREE.Mesh {
    const value = new THREE.Mesh(geometry, material);
    value.userData['pickupOutline'] = false;
    geometries.add(geometry);
    container.add(value);
    return value;
  }
  const bevel = .006;
  const w = width / 2 - bevel, h = height / 2 - bevel;
  const sides = new THREE.Shape().moveTo(-w, -h).lineTo(w, -h).lineTo(w, h).lineTo(-w, h).closePath();
  const body = new THREE.ExtrudeGeometry(sides, {
    steps: 1, depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  body.translate(0, 0, -depth / 2 + bevel);
  const position = body.getAttribute('position'), uv = body.getAttribute('uv');
  for (let i = 0; i < position.count; i += 1) {
    const z = position.getZ(i);
    uv.setXY(i, .5 + position.getX(i) / width * .72 + z / depth * .22,
      .5 + position.getY(i) / height * .68 - z / depth * .26);
  }
  body.clearGroups();
  const box = mesh(body, exterior);
  box.castShadow = box.receiveShadow = true;
  box.userData['pickupOutline'] = true;

  if (wooden) {
    const strap = standard({ color: 0x745134, roughness: .96 });
    const faceBrace = new THREE.BoxGeometry(.041, height - .016, .010);
    const lidBrace = new THREE.BoxGeometry(.041, .010, depth + .02);
    const seam = new THREE.BoxGeometry(.0019, .002, depth - .01);
    for (const x of [-width / 3, width / 3]) {
      mesh(lidBrace, strap).position.set(x, height / 2, 0);
      for (const side of [-1, 1]) mesh(faceBrace, strap).position.set(x, 0, side * depth / 2);
    }
    for (const x of [-width / 6, width / 6]) {
      mesh(seam, fold).position.set(x, height / 2, 0);
    }
  } else {
    const tape = standard({ color: 0xaf8852, roughness: .68 });
    const topFold = mesh(new THREE.BoxGeometry(width - .022, .0018, .003), fold);
    topFold.position.y = height / 2;
    const topTape = mesh(new THREE.BoxGeometry(.048, .003, depth - .004), tape);
    topTape.position.set(-.021, height / 2 + .0009, 0);
    const flapTape = new THREE.BoxGeometry(.048, .049, .003);
    for (const side of [-1, 1]) {
      const endTape = mesh(flapTape, tape);
      endTape.position.set(-.021, height / 2 - .022, side * (depth / 2 - .0006));
    }
  }

  // Four vertical faces carry the same removable paper label and cached item icon.
  const labelW = .165, labelH = .108;
  const label = new THREE.Shape().moveTo(-.082, -.050).lineTo(.077, -.054).lineTo(.082, -.044)
    .lineTo(.080, .051).lineTo(-.078, .054).lineTo(-.082, .043).closePath();
  const labelGeometry = new THREE.ShapeGeometry(label);
  const printGeometry = new THREE.PlaneGeometry(.078, .078);
  const ruleGeometry = new THREE.PlaneGeometry(.035, .0034);
  for (let i = 0; i < 4; i += 1) {
    const normalAngle = i * Math.PI / 2;
    const offset = (i % 2 ? width : depth) / 2 + .0019;
    const face = new THREE.Group();
    face.name = 'parcel-item-label';
    face.position.set(Math.sin(normalAngle) * offset, -.018, Math.cos(normalAngle) * offset);
    face.rotation.y = normalAngle;
    group.add(face);
    mesh(labelGeometry, paper, face).userData['keepDry'] = true;
    const decal = mesh(printGeometry, printing, face);
    decal.userData['keepDry'] = true;
    decal.position.set(-labelW * .166, 0, .0007);
    decal.renderOrder = 1;
    for (const [index, length] of [1, .78, .59].entries()) {
      const rule = mesh(ruleGeometry, ink, face);
      rule.scale.x = length;
      rule.userData['keepDry'] = true;
      rule.position.set(.036, labelH * .18 - index * .013, .0006);
    }
  }
  const bounds = new THREE.Box3().setFromObject(group, true);
  const center = bounds.getCenter(new THREE.Vector3());
  for (const child of group.children) child.position.sub(center);
  return {
    group, halfHeight: (bounds.max.y - bounds.min.y) / 2,
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
