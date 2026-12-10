import * as THREE from 'three';
import {
  FLOTSAM_SEEDS,
  FLOTSAM_WATER_BODIES,
  getFloatingCenterOffset,
  getSurfaceCurrent,
  getWaveHeight,
  type FlotsamKind,
  type FlotsamPosition,
} from '@drift/shared';
import { getPixelTexturePack } from './pixel-textures.js';

interface FlotsamItem {
  mesh: THREE.Group;
  hasRoomPosition: boolean;
  yaw: number;
  spinSpeed: number;
  bobPhase: number;
  draftY: number;
}

export class FlotsamAmbience {
  public readonly group = new THREE.Group();

  private readonly plankGeometry: THREE.BoxGeometry;
  private readonly barrelGeometry: THREE.BoxGeometry;
  private readonly woodMaterial: THREE.MeshStandardMaterial;
  private readonly darkWoodMaterial: THREE.MeshStandardMaterial;
  private readonly barrelSideMaterial: THREE.MeshStandardMaterial;
  private readonly barrelCapMaterial: THREE.MeshStandardMaterial;
  private readonly barrelMaterials: THREE.Material[];

  private readonly items: FlotsamItem[] = [];
  private roomPositions: readonly FlotsamPosition[] = [];

  public constructor() {
    this.group.name = 'drift-flotsam-ambience';

    const pack = getPixelTexturePack();

    this.plankGeometry = new THREE.BoxGeometry(0.95, 0.08, 0.24);
    this.barrelGeometry = new THREE.BoxGeometry(0.48, 0.56, 0.48);

    this.woodMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.raftPlankTop,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    this.darkWoodMaterial = new THREE.MeshStandardMaterial({
      color: 0xd9c3aa,
      map: pack.raftPlankTop,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
    });
    this.barrelSideMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.barrel,
      roughness: 0.84,
      metalness: 0.08,
      flatShading: true,
    });
    this.barrelCapMaterial = new THREE.MeshStandardMaterial({
      color: 0xcab092,
      map: pack.raftPlankTop,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
    });
    this.barrelMaterials = [
      this.barrelSideMaterial,
      this.barrelSideMaterial,
      this.barrelCapMaterial,
      this.barrelCapMaterial,
      this.barrelSideMaterial,
      this.barrelSideMaterial,
    ];

    for (let i = 0; i < FLOTSAM_SEEDS.length; i += 1) {
      const seed = FLOTSAM_SEEDS[i];
      if (!seed) continue;
      const itemGroup = this.createProp(seed.kind);
      itemGroup.position.set(seed.x, 0, seed.z);
      this.group.add(itemGroup);
      this.items.push({
        mesh: itemGroup,
        hasRoomPosition: false,
        yaw: seed.yaw,
        spinSpeed: (i % 2 === 0 ? 1 : -1) * 0.08,
        bobPhase: i * 1.37,
        draftY: getFloatingCenterOffset(FLOTSAM_WATER_BODIES[seed.kind], seed.kind === 'barrel' ? .24 : .04),
      });
    }
  }

  private createProp(kind: FlotsamKind): THREE.Group {
    const prop = new THREE.Group();
    if (kind === 'plank') {
      const mainPlank = new THREE.Mesh(this.plankGeometry, this.woodMaterial);
      mainPlank.castShadow = true;
      mainPlank.receiveShadow = true;
      prop.add(mainPlank);

      const crossPlank = new THREE.Mesh(this.plankGeometry, this.darkWoodMaterial);
      crossPlank.scale.set(0.62, 0.85, 0.85);
      crossPlank.position.set(0.1, 0.03, 0.08);
      crossPlank.rotation.y = 0.52;
      crossPlank.castShadow = true;
      crossPlank.receiveShadow = true;
      prop.add(crossPlank);
      return prop;
    }

    const barrel = new THREE.Mesh(this.barrelGeometry, this.barrelMaterials);
    barrel.rotation.z = Math.PI * 0.46;
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    prop.add(barrel);
    return prop;
  }

  public setRoomPositions(positions: readonly FlotsamPosition[]): void {
    this.roomPositions = positions;
    if (!positions.length) {
      for (const item of this.items) item.hasRoomPosition = false;
    }
  }

  public update(
    dtSec: number,
    elapsedSec: number,
    waveTime: number,
    waveScale: number,
    inRoom: boolean,
  ): void {
    const blend = 1 - Math.exp(-16 * dtSec);
    const previewCurrent = getSurfaceCurrent(0, elapsedSec);
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      const seed = FLOTSAM_SEEDS[i];
      if (!item || !seed) continue;
      const target = this.roomPositions[i];
      item.mesh.visible = !inRoom || Boolean(target);
      const previewDrift = Math.sin(elapsedSec * 0.12 + i) / 0.12;
      let x = seed.x + previewCurrent.x * previewDrift;
      let z = seed.z + previewCurrent.z * previewDrift;
      if (inRoom && target) {
        const pos = item.mesh.position;
        const continuous = item.hasRoomPosition &&
          Math.abs(target.x - pos.x) < 4 && Math.abs(target.z - pos.z) < 4;
        x = continuous ? pos.x + (target.x - pos.x) * blend : target.x;
        z = continuous ? pos.z + (target.z - pos.z) * blend : target.z;
        item.hasRoomPosition = true;
      }

      item.yaw += item.spinSpeed * dtSec;
      const waveY = getWaveHeight(x, z, waveTime, waveScale);
      const tiltX = Math.sin(elapsedSec * 1.45 + item.bobPhase) * 0.11;
      const tiltZ = Math.cos(elapsedSec * 1.15 + item.bobPhase) * 0.12;

      item.mesh.position.set(x, waveY + item.draftY, z);
      item.mesh.rotation.set(tiltX, item.yaw, tiltZ, 'YXZ');
    }
  }

  public dispose(): void {
    this.plankGeometry.dispose();
    this.barrelGeometry.dispose();
    this.woodMaterial.dispose();
    this.darkWoodMaterial.dispose();
    this.barrelSideMaterial.dispose();
    this.barrelCapMaterial.dispose();
  }
}
