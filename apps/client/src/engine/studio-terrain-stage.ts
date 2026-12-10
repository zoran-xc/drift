import * as THREE from 'three';
import {
  getTerrainReferenceElevation,
  isStairTerrain,
  sampleContinuousTerrain,
  STAIR_STEP_DEPTH,
  type TerrainTestMode,
} from './gait-kinematics.js';

const STAIR_COUNT = 7;
const SLAT_COUNT = 9;
const SLAT_SPACING = 0.32;
const STAGE_WIDTH = 1.42;
const PLANE_THICKNESS = 0.08;
const SLAT_THICKNESS = 0.012;
const UP = new THREE.Vector3(0, 1, 0);

/** Scroll the ground markers by the same travel distance that drives foot placement. */
export class StudioTerrainStage {
  public readonly root = new THREE.Group();

  private readonly stairsGroup = new THREE.Group();
  private readonly planeGroup = new THREE.Group();
  private readonly plane: THREE.Mesh;
  private readonly stairMeshes: THREE.Group[] = [];
  private readonly slats: THREE.Mesh[] = [];
  private readonly planeNormal = new THREE.Vector3(0, 1, 0);
  private planeMode: TerrainTestMode | null = null;
  private forwardGrade = 0;

  private readonly geometries: THREE.BufferGeometry[];
  private readonly materials: THREE.Material[];

  public constructor() {
    this.root.name = 'studio-terrain-stage';
    this.root.visible = false;

    const wood = new THREE.MeshStandardMaterial({ color: 0xa67c4e, roughness: 0.86 });
    const marker = new THREE.MeshStandardMaterial({ color: 0x654525, roughness: 0.88 });
    this.materials = [wood, marker];

    const stepHeight = 0.24;
    const stepGeometry = new THREE.BoxGeometry(STAGE_WIDTH, stepHeight, STAIR_STEP_DEPTH);
    const noseGeometry = new THREE.BoxGeometry(STAGE_WIDTH + 0.02, 0.024, 0.036);
    const planeGeometry = new THREE.BoxGeometry(STAGE_WIDTH, PLANE_THICKNESS, 3.2);
    const slatGeometry = new THREE.BoxGeometry(STAGE_WIDTH - 0.08, SLAT_THICKNESS, 0.036);
    this.geometries = [stepGeometry, noseGeometry, planeGeometry, slatGeometry];

    for (let i = 0; i < STAIR_COUNT; i += 1) {
      const step = new THREE.Group();
      const body = new THREE.Mesh(stepGeometry, wood);
      body.position.y = -stepHeight * 0.5;
      body.castShadow = body.receiveShadow = true;

      const nose = new THREE.Mesh(noseGeometry, marker);
      nose.position.set(0, -0.012, -STAIR_STEP_DEPTH * 0.5 + 0.018);
      nose.receiveShadow = true;
      step.add(body, nose);
      this.stairMeshes.push(step);
      this.stairsGroup.add(step);
    }

    this.plane = new THREE.Mesh(planeGeometry, wood);
    this.plane.castShadow = this.plane.receiveShadow = true;
    this.planeGroup.add(this.plane);
    for (let i = 0; i < SLAT_COUNT; i += 1) {
      const slat = new THREE.Mesh(slatGeometry, marker);
      slat.receiveShadow = true;
      this.slats.push(slat);
      this.planeGroup.add(slat);
    }
    this.root.add(this.stairsGroup, this.planeGroup);
  }

  public update(visible: boolean, mode: TerrainTestMode, travelZ: number): void {
    this.root.visible = visible;
    if (!visible) return;

    const stairs = isStairTerrain(mode);
    this.stairsGroup.visible = stairs;
    this.planeGroup.visible = !stairs;
    if (stairs) {
      const reference = getTerrainReferenceElevation(mode, travelZ);
      const first = Math.floor(travelZ / STAIR_STEP_DEPTH) - Math.floor(STAIR_COUNT / 2);
      for (const [index, step] of this.stairMeshes.entries()) {
        const z = (first + index + 0.5) * STAIR_STEP_DEPTH;
        const y = sampleContinuousTerrain(mode, z).height - reference;
        step.position.set(0, y, z - travelZ);
      }
      return;
    }

    if (this.planeMode !== mode) {
      this.planeMode = mode;
      this.forwardGrade = sampleContinuousTerrain(mode, 1).height;
      const crossGrade = sampleContinuousTerrain(mode, 0, 1).height;
      this.planeNormal.set(-crossGrade, 1, -this.forwardGrade).normalize();
      this.plane.quaternion.setFromUnitVectors(UP, this.planeNormal);
      this.plane.position.copy(this.planeNormal).multiplyScalar(-PLANE_THICKNESS * 0.5);
      for (const slat of this.slats) slat.quaternion.copy(this.plane.quaternion);
    }

    const first = Math.floor(travelZ / SLAT_SPACING) - Math.floor(SLAT_COUNT / 2);
    for (const [index, slat] of this.slats.entries()) {
      const z = (first + index) * SLAT_SPACING - travelZ;
      slat.position.set(0, z * this.forwardGrade, z);
      slat.position.addScaledVector(this.planeNormal, 0.002 - SLAT_THICKNESS * 0.5);
    }
  }

  public dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
