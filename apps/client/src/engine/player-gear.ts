import * as THREE from 'three';
import { getPixelTexturePack } from './pixel-textures.js';

export interface GearResources {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

export interface HeldItemVisual {
  group: THREE.Group;
  dispose: () => void;
}

function trackMesh(
  res: GearResources,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  castShadow: boolean,
): THREE.Mesh {
  res.geometries.push(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 使用 LatheGeometry 车削优雅下垂弧线的宽檐航海草帽 + TorusGeometry 红帽带
 */
export function buildStylizedStrawHat(res: GearResources): THREE.Group {
  const group = new THREE.Group();
  group.name = 'stylized-straw-hat';

  const strawMat = new THREE.MeshStandardMaterial({
    color: 0xe8c468,
    roughness: 0.86,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: 0xc9493b,
    roughness: 0.72,
    metalness: 0.04,
  });
  res.materials.push(strawMat, ribbonMat);

  // 从帽顶中心 -> 圆润帽冠 -> 柔和下垂宽帽檐的车削轮廓线
  const profile = [
    new THREE.Vector2(0.0, 0.145),
    new THREE.Vector2(0.08, 0.142),
    new THREE.Vector2(0.145, 0.115),
    new THREE.Vector2(0.172, 0.045),
    new THREE.Vector2(0.18, 0.006),
    new THREE.Vector2(0.25, -0.008),
    new THREE.Vector2(0.325, -0.036),
    new THREE.Vector2(0.34, -0.05),
  ];
  const hatGeom = new THREE.LatheGeometry(profile, 24);
  const hatMesh = trackMesh(res, hatGeom, strawMat, true);
  group.add(hatMesh);

  // 立体帽带环
  const bandGeom = new THREE.TorusGeometry(0.176, 0.017, 10, 24);
  bandGeom.rotateX(Math.PI * 0.5);
  const bandMesh = trackMesh(res, bandGeom, ribbonMat, true);
  bandMesh.position.y = 0.022;
  group.add(bandMesh);

  // 后侧两根小帽带结
  const tailGeom = new THREE.CapsuleGeometry(0.011, 0.06, 6, 8);
  const tailL = trackMesh(res, tailGeom, ribbonMat, false);
  tailL.position.set(-0.022, -0.01, -0.185);
  tailL.rotation.set(0.45, 0, -0.25);
  const tailR = trackMesh(res, tailGeom.clone(), ribbonMat, false);
  tailR.position.set(0.022, -0.014, -0.185);
  tailR.rotation.set(0.52, 0, 0.28);
  group.add(tailL, tailR);

  return group;
}

/**
 * 圆润饱满的胶囊体帆布生存背包 + 睡袋卷 + 皮带铜扣
 */
export function buildStylizedBackpack(res: GearResources): THREE.Group {
  const group = new THREE.Group();
  group.name = 'stylized-backpack';

  const canvasMat = new THREE.MeshStandardMaterial({
    color: 0x9b6b3e,
    roughness: 0.88,
    metalness: 0.02,
  });
  const pocketMat = new THREE.MeshStandardMaterial({
    color: 0xb07c49,
    roughness: 0.86,
    metalness: 0.02,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x5c391e,
    roughness: 0.78,
    metalness: 0.06,
  });
  const rollMat = new THREE.MeshStandardMaterial({
    color: 0xe6d4ad,
    roughness: 0.9,
    metalness: 0.01,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe4be62,
    roughness: 0.4,
    metalness: 0.55,
  });
  res.materials.push(canvasMat, pocketMat, leatherMat, rollMat, brassMat);

  // 主包体（扁圆胶囊）
  const bodyGeom = new THREE.CapsuleGeometry(0.145, 0.16, 8, 16);
  bodyGeom.scale(1.12, 1.0, 0.62);
  const bodyMesh = trackMesh(res, bodyGeom, canvasMat, true);
  bodyMesh.position.set(0, 0, 0);
  group.add(bodyMesh);

  // 顶部圆弧翻盖
  const flapGeom = new THREE.SphereGeometry(0.142, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  flapGeom.scale(1.15, 0.75, 0.68);
  const flapMesh = trackMesh(res, flapGeom, pocketMat, true);
  flapMesh.position.set(0, 0.08, -0.005);
  group.add(flapMesh);

  // 下部前袋
  const frontPocketGeom = new THREE.CapsuleGeometry(0.075, 0.09, 6, 12);
  frontPocketGeom.rotateZ(Math.PI * 0.5);
  frontPocketGeom.scale(1.0, 0.72, 0.52);
  const frontPocket = trackMesh(res, frontPocketGeom, pocketMat, true);
  frontPocket.position.set(0, -0.075, -0.085);
  group.add(frontPocket);

  // 顶部横置帆布睡袋卷
  const rollGeom = new THREE.CylinderGeometry(0.056, 0.056, 0.34, 14);
  rollGeom.rotateZ(Math.PI * 0.5);
  const rollMesh = trackMesh(res, rollGeom, rollMat, true);
  rollMesh.position.set(0, 0.215, -0.01);
  group.add(rollMesh);

  // 两道皮带环 + 铜扣
  const strapGeom = new THREE.TorusGeometry(0.06, 0.009, 8, 16);
  strapGeom.rotateY(Math.PI * 0.5);
  for (const sx of [-0.09, 0.09]) {
    const strap = trackMesh(res, strapGeom.clone(), leatherMat, false);
    strap.position.set(sx, 0.215, -0.01);
    group.add(strap);

    const buckleGeom = new THREE.CylinderGeometry(0.016, 0.016, 0.012, 8);
    buckleGeom.rotateX(Math.PI * 0.5);
    const buckle = trackMesh(res, buckleGeom, brassMat, false);
    buckle.position.set(sx, 0.03, -0.098);
    group.add(buckle);
  }

  return group;
}

/**
 * 创建精致立体的手持物品模型（供角色右手挂点与第一人称右手共用）
 */
export function createHeldItemVisual(itemId: string, castShadow = true): HeldItemVisual {
  const group = new THREE.Group();
  const res: GearResources = { geometries: [], materials: [] };
  const pack = getPixelTexturePack();

  const makeMat = (opts: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial(opts);
    res.materials.push(m);
    return m;
  };

  if (itemId === 'plank') {
    const mat = makeMat({ map: pack.raftPlankTop, roughness: 0.85, metalness: 0.02 });
    const shape = new THREE.Shape();
    shape.moveTo(-0.075, -0.22);
    shape.lineTo(0.075, -0.22);
    shape.lineTo(0.075, 0.22);
    shape.lineTo(-0.075, 0.22);
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    g.center();
    const mesh = trackMesh(res, g, mat, castShadow);
    mesh.rotation.set(0.28, 0.32, 0.16);
    mesh.position.set(0.01, -0.02, -0.09);
    group.add(mesh);
  } else if (itemId === 'plastic') {
    // 车削曲面塑料水瓶
    const bodyMat = makeMat({
      color: 0x6ec3f0,
      roughness: 0.26,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
    });
    const capMat = makeMat({ color: 0xeef8ff, roughness: 0.45, metalness: 0.04 });
    const bottleProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.056, 0.0),
      new THREE.Vector2(0.062, 0.03),
      new THREE.Vector2(0.06, 0.15),
      new THREE.Vector2(0.046, 0.195),
      new THREE.Vector2(0.024, 0.22),
      new THREE.Vector2(0.024, 0.25),
    ];
    const body = trackMesh(res, new THREE.LatheGeometry(bottleProfile, 16), bodyMat, castShadow);
    body.position.set(0, -0.1, -0.08);
    body.rotation.x = 0.25;
    const cap = trackMesh(res, new THREE.CylinderGeometry(0.027, 0.027, 0.026, 12), capMat, castShadow);
    cap.position.set(0, 0.16, -0.02);
    cap.rotation.x = 0.25;
    group.add(body, cap);
  } else if (itemId === 'palm_leaf') {
    const leafMat = makeMat({ color: 0x5ca842, roughness: 0.78, side: THREE.DoubleSide });
    const stemMat = makeMat({ color: 0x3b7827, roughness: 0.84 });
    const stem = trackMesh(res, new THREE.CapsuleGeometry(0.01, 0.34, 4, 8), stemMat, castShadow);
    stem.rotation.set(0.95, 0.18, 0.12);
    stem.position.set(0.01, 0.03, -0.14);
    group.add(stem);

    for (let i = 0; i < 4; i++) {
      const blade = trackMesh(
        res,
        new THREE.ConeGeometry(0.042 - i * 0.004, 0.18, 5),
        leafMat,
        castShadow,
      );
      blade.scale.set(1.0, 1.0, 0.24);
      blade.position.set((i % 2 === 0 ? 1 : -1) * 0.05, 0.03 + i * 0.025, -0.1 - i * 0.055);
      blade.rotation.set(1.15, 0, (i % 2 === 0 ? -1 : 1) * 0.72);
      group.add(blade);
    }
  } else if (itemId === 'crate_block') {
    const mat = makeMat({ map: pack.crate, roughness: 0.86, metalness: 0.04 });
    const mesh = trackMesh(res, new THREE.BoxGeometry(0.24, 0.24, 0.24), mat, castShadow);
    mesh.position.set(0.01, 0.0, -0.12);
    mesh.rotation.set(0.2, 0.42, 0.1);
    group.add(mesh);
  } else if (itemId === 'foundation_block') {
    const mat = makeMat({ map: pack.raftPlankTop, roughness: 0.88 });
    const ropeMat = makeMat({ map: pack.rope, roughness: 0.92 });
    const base = trackMesh(res, new THREE.BoxGeometry(0.26, 0.068, 0.26), mat, castShadow);
    const rope = trackMesh(res, new THREE.BoxGeometry(0.268, 0.074, 0.036), ropeMat, castShadow);
    base.position.set(0.01, 0, -0.12);
    base.rotation.set(0.32, 0.44, 0.14);
    rope.position.copy(base.position);
    rope.rotation.copy(base.rotation);
    group.add(base, rope);
  } else if (itemId === 'pillar_block') {
    const mat = makeMat({ map: pack.raftLogBark, roughness: 0.88 });
    const mesh = trackMesh(res, new THREE.CylinderGeometry(0.052, 0.058, 0.34, 12), mat, castShadow);
    mesh.position.set(0.01, 0.02, -0.1);
    mesh.rotation.set(0.35, 0.2, 0.15);
    group.add(mesh);
  } else {
    // 调试手杖 / 通用魔杖
    const woodMat = makeMat({ color: 0x7b4c26, roughness: 0.8 });
    const gemMat = makeMat({
      color: 0x48d8eb,
      emissive: 0x16687a,
      emissiveIntensity: 0.55,
      roughness: 0.22,
    });
    const rod = trackMesh(res, new THREE.CapsuleGeometry(0.016, 0.34, 6, 10), woodMat, castShadow);
    rod.rotation.set(0.9, 0.15, 0.12);
    rod.position.set(0.01, 0.04, -0.12);
    const gem = trackMesh(res, new THREE.OctahedronGeometry(0.056, 0), gemMat, castShadow);
    gem.position.set(0.03, 0.16, -0.27);
    group.add(rod, gem);
  }

  return {
    group,
    dispose: () => {
      for (const g of res.geometries) g.dispose();
      for (const m of res.materials) m.dispose();
    },
  };
}
