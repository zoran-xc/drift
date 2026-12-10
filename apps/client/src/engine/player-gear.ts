import * as THREE from 'three';
import { RAFT_LANTERN_ITEM } from '@drift/shared';
import { createLanternVisual } from './lantern-model.js';
import { createPlantFiberModel } from './flotsam-models.js';
import { getPixelTexturePack } from './pixel-textures.js';
import { createSalvageItemModel, isSalvageItem } from './salvage-item-models.js';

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
  if (itemId === RAFT_LANTERN_ITEM) {
    const model = createLanternVisual(false, castShadow);
    model.group.position.set(.01, -.085, -.12);
    model.group.scale.setScalar(.55);
    return model;
  }
  if (isSalvageItem(itemId)) {
    const model = createSalvageItemModel(itemId, getPixelTexturePack().raftDeckWood,
      itemId === 'tool_hammer' ? 'held' : 'drop', castShadow);
    if (itemId === 'plastic') {
      // The hotbar is one unit, so show a hand-sized sample of the same blue block mesh.
      const group = new THREE.Group();
      group.add(model.group);
      model.group.scale.setScalar(.48);
      return { group, dispose: model.dispose };
    }
    return model;
  }
  const group = new THREE.Group();
  const res: GearResources = { geometries: [], materials: [] };
  const pack = getPixelTexturePack();

  const makeMat = (opts: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial(opts);
    res.materials.push(m);
    return m;
  };

  if (itemId === 'palm_leaf') {
    const leaf = createPlantFiberModel();
    leaf.group.traverse(part => { part.castShadow = castShadow; });
    return leaf;
  }
  if (itemId === 'crate_block') {
    const mat = makeMat({ map: pack.crate, roughness: 0.86, metalness: 0.04 });
    const mesh = trackMesh(res, new THREE.BoxGeometry(0.24, 0.24, 0.24), mat, castShadow);
    mesh.position.set(0.01, 0.0, -0.12);
    mesh.rotation.set(0.2, 0.42, 0.1);
    group.add(mesh);
  } else if (itemId === 'foundation_block') {
    const mat = makeMat({ map: pack.raftDeckWood, roughness: 0.88 });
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
  } else if (itemId === 'stone') {
    const shape = new THREE.IcosahedronGeometry(1, 1);
    const points = shape.getAttribute('position');
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
      const irregularity = 1 + .10 * Math.sin(x * 6.8 + z * 7.2 + y * 5.4);
      points.setXYZ(i, x * .043 * irregularity, y * .039 * irregularity, z * .040 * irregularity);
    }
    shape.computeVertexNormals();
    group.add(trackMesh(res, shape, makeMat({ color: 0x77736c, roughness: .95, flatShading: true }), castShadow));
  } else if (itemId === 'scrap_metal') {
    const offcut = new THREE.Shape([
      new THREE.Vector2(-.049, -.039), new THREE.Vector2(.048, -.044), new THREE.Vector2(.051, .034),
      new THREE.Vector2(.025, .051), new THREE.Vector2(-.039, .046), new THREE.Vector2(-.052, .026),
    ]);
    const shape = new THREE.ExtrudeGeometry(offcut, { depth: .040, bevelEnabled: true,
      bevelSize: .004, bevelThickness: .004, bevelSegments: 1 });
    shape.translate(0, 0, -.020).rotateX(-Math.PI / 2);
    group.add(trackMesh(res, shape, makeMat({ color: 0x868d92, roughness: .57, metalness: .60 }), castShadow));
  } else if (itemId === 'debug_wand') {
    const woodMat = makeMat({ color: 0x7b4c26, roughness: 0.8 });
    const gemMat = makeMat({ color: 0x48d8eb, emissive: 0x16687a, emissiveIntensity: .55, roughness: .22 });
    const rod = trackMesh(res, new THREE.CapsuleGeometry(.016, .34, 6, 10), woodMat, castShadow);
    const gem = trackMesh(res, new THREE.OctahedronGeometry(.056, 0), gemMat, castShadow);
    gem.position.y = .217;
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
