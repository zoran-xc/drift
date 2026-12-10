import * as THREE from 'three';
import {
  getTerrainReferenceElevation,
  SLOPE_RADIANS,
  STAIR_STEP_DEPTH,
  STAIR_STEP_HEIGHT,
  type TerrainTestMode,
} from './gait-kinematics.js';

const STAIR_COUNT = 7;
const SLAT_COUNT = 7;
const SLAT_SPACING = 0.32;

/**
 * 动作预览室 1:1 位移同步滚动地形测试台：
 * - stairs：7 级连续木梯，随角色累计位移 travelZ 精确同步后滚与下沉，肉眼直接验证脚掌紧钉踏面零打滑；
 * - slope：18° 连续木坡 + 7 条随位移同步后滚的防滑横木条；
 * - flat：步行/奔跑时在甲板表面显示极薄的同步防滑校准木条，直观检验平地零太空步。
 */
export class StudioTerrainStage {
  public readonly root = new THREE.Group();

  private readonly stairsGroup = new THREE.Group();
  private readonly slopeGroup = new THREE.Group();
  private readonly flatTrackGroup = new THREE.Group();

  private readonly stairMeshes: THREE.Group[] = [];
  private readonly slopeSlats: THREE.Mesh[] = [];
  private readonly flatSlats: THREE.Mesh[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  public constructor() {
    this.root.name = 'studio-terrain-stage';
    this.root.visible = false;

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0xa67c4e,
      roughness: 0.86,
      metalness: 0.02,
    });
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0x5c3c1e,
      roughness: 0.88,
      metalness: 0.02,
    });
    const markerMat = new THREE.MeshStandardMaterial({
      color: 0x3b2410,
      roughness: 0.9,
      metalness: 0.01,
    });
    this.materials.push(woodMat, edgeMat, markerMat);

    // 1. 7 级连续上行阶梯（单级厚 0.24m，顶部踏面精确对齐 stepIdx * STAIR_STEP_HEIGHT）
    const stepBlockHeight = 0.24;
    const stepGeom = new THREE.BoxGeometry(0.94, stepBlockHeight, STAIR_STEP_DEPTH);
    const noseGeom = new THREE.BoxGeometry(0.96, 0.026, 0.036);
    this.geometries.push(stepGeom, noseGeom);

    for (let i = 0; i < STAIR_COUNT; i += 1) {
      const stepWrap = new THREE.Group();
      const body = new THREE.Mesh(stepGeom, woodMat);
      body.position.set(0, -stepBlockHeight * 0.5, 0);
      body.castShadow = true;
      body.receiveShadow = true;

      const nose = new THREE.Mesh(noseGeom, edgeMat);
      nose.position.set(0, -0.013, -STAIR_STEP_DEPTH * 0.5 + 0.018);
      stepWrap.add(body, nose);
      this.stairMeshes.push(stepWrap);
      this.stairsGroup.add(stepWrap);
    }
    this.root.add(this.stairsGroup);

    // 2. 18° 连续斜坡主体 + 7 条防滑木条（上表面经过局部 (z=0, y=0) 并严格对齐 y = z * tan(18°)）
    const rampLen = 2.05;
    const rampThick = 0.07;
    const rampGeom = new THREE.BoxGeometry(0.94, rampThick, rampLen);
    const slatGeom = new THREE.BoxGeometry(0.92, 0.014, 0.042);
    this.geometries.push(rampGeom, slatGeom);

    const rampMesh = new THREE.Mesh(rampGeom, woodMat);
    rampMesh.rotation.x = -SLOPE_RADIANS;
    rampMesh.position.set(0, -(rampThick * 0.5) / Math.cos(SLOPE_RADIANS), 0);
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    this.slopeGroup.add(rampMesh);

    for (let i = 0; i < SLAT_COUNT; i += 1) {
      const slat = new THREE.Mesh(slatGeom, edgeMat);
      slat.rotation.x = -SLOPE_RADIANS;
      slat.receiveShadow = true;
      this.slopeSlats.push(slat);
      this.slopeGroup.add(slat);
    }
    this.root.add(this.slopeGroup);

    // 3. 平地防滑摩擦力校准横条（移动步态时自动开启，直观核对鞋底与横条相对位移 = 0）
    const flatSlatGeom = new THREE.BoxGeometry(0.84, 0.008, 0.036);
    this.geometries.push(flatSlatGeom);
    for (let i = 0; i < SLAT_COUNT; i += 1) {
      const slat = new THREE.Mesh(flatSlatGeom, markerMat);
      slat.receiveShadow = true;
      this.flatSlats.push(slat);
      this.flatTrackGroup.add(slat);
    }
    this.root.add(this.flatTrackGroup);
  }

  public update(
    visible: boolean,
    mode: TerrainTestMode,
    travelZ: number,
    showFlatBelt: boolean,
  ): void {
    const showAny = visible && (mode !== 'flat' || showFlatBelt);
    this.root.visible = showAny;
    if (!showAny) return;

    this.stairsGroup.visible = mode === 'stairs';
    this.slopeGroup.visible = mode === 'slope';
    this.flatTrackGroup.visible = mode === 'flat' && showFlatBelt;

    if (mode === 'stairs') {
      const refElev = getTerrainReferenceElevation('stairs', travelZ);
      const centerIdx = Math.floor(travelZ / STAIR_STEP_DEPTH);
      const half = Math.floor(STAIR_COUNT / 2);

      for (let i = 0; i < STAIR_COUNT; i += 1) {
        const stepIdx = centerIdx - half + i;
        const stepWrap = this.stairMeshes[i];
        if (!stepWrap) continue;
        const localZ = (stepIdx + 0.5) * STAIR_STEP_DEPTH - travelZ;
        const topY = stepIdx * STAIR_STEP_HEIGHT - refElev;
        stepWrap.position.set(0, topY, localZ);
      }
      return;
    }

    const baseSlatIdx = Math.floor(travelZ / SLAT_SPACING);
    const halfSlat = Math.floor(SLAT_COUNT / 2);
    const tanSlope = Math.tan(SLOPE_RADIANS);

    if (mode === 'slope') {
      for (let i = 0; i < SLAT_COUNT; i += 1) {
        const idx = baseSlatIdx - halfSlat + i;
        const slat = this.slopeSlats[i];
        if (!slat) continue;
        const localZ = idx * SLAT_SPACING - travelZ;
        slat.position.set(0, localZ * tanSlope + 0.004, localZ);
      }
      return;
    }

    for (let i = 0; i < SLAT_COUNT; i += 1) {
      const idx = baseSlatIdx - halfSlat + i;
      const slat = this.flatSlats[i];
      if (!slat) continue;
      const localZ = idx * SLAT_SPACING - travelZ;
      slat.position.set(0, 0.004, localZ);
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
