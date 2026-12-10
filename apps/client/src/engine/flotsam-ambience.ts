import * as THREE from 'three';
import {
  FLOTSAM_SEEDS,
  FLOTSAM_WATER_BODIES,
  getFloatingCenterOffset,
  sampleOceanCurrent,
  getWaveHeight,
  type FlotsamKind,
  type FlotsamPosition,
} from '@drift/shared';
import { dampFloatingY, type SampleSurfaceHeight } from './floating-pose.js';
import { getPixelTexturePack } from './pixel-textures.js';
import { getPropLod, projectedPixels, type PropLod } from './prop-lod.js';

// Different salvage silhouettes, all representing the same one-unit material.
const SALVAGE_LENGTHS = [.48, .71, .95] as const;

interface FlotsamItem {
  mesh: THREE.Group;
  hasRoomPosition: boolean;
  yaw: number;
  spinSpeed: number;
  hasSurface: boolean;
  draftY: number;
  lod: PropLod;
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
  private readonly eye = new THREE.Vector3();
  private roomPositions: readonly FlotsamPosition[] = [];

  public constructor() {
    this.group.name = 'drift-flotsam-ambience';

    const pack = getPixelTexturePack();

    this.plankGeometry = new THREE.BoxGeometry(0.95, 0.08, 0.24);
    this.barrelGeometry = new THREE.BoxGeometry(0.48, 0.56, 0.48);

    this.woodMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.raftDeckWood,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    this.darkWoodMaterial = new THREE.MeshStandardMaterial({
      color: 0xd9c3aa,
      map: pack.raftDeckWood,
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
      map: pack.raftDeckWood,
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
      const itemGroup = this.createProp(seed.kind, i);
      itemGroup.position.set(seed.x, 0, seed.z);
      this.group.add(itemGroup);
      this.items.push({
        mesh: itemGroup,
        hasRoomPosition: false,
        yaw: seed.yaw,
        spinSpeed: (i % 2 === 0 ? 1 : -1) * 0.08,
        hasSurface: false,
        lod: 'near',
        draftY: getFloatingCenterOffset(FLOTSAM_WATER_BODIES[seed.kind], seed.kind === 'barrel' ? .24 : .04),
      });
    }
  }

  private createProp(kind: FlotsamKind, index: number): THREE.Group {
    const prop = new THREE.Group();
    if (kind === 'plank') {
      const mainPlank = new THREE.Mesh(this.plankGeometry, this.woodMaterial);
      const scale = (SALVAGE_LENGTHS[index % SALVAGE_LENGTHS.length] ?? .95) / .95;
      mainPlank.scale.x = scale;
      mainPlank.castShadow = true;
      mainPlank.receiveShadow = true;
      prop.add(mainPlank);

      const crossPlank = new THREE.Mesh(this.plankGeometry, this.darkWoodMaterial);
      crossPlank.scale.set(.62 * scale, 0.85, 0.85);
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
    sampleSurface?: SampleSurfaceHeight,
    camera?: THREE.PerspectiveCamera,
    viewportHeight = 0,
  ): void {
    const blend = 1 - Math.exp(-16 * dtSec);
    camera?.getWorldPosition(this.eye);
    const water = (x: number, z: number) => sampleSurface?.(x, z) ?? getWaveHeight(x, z, waveTime, waveScale);
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      const seed = FLOTSAM_SEEDS[i];
      if (!item || !seed) continue;
      const target = this.roomPositions[i];
      item.mesh.visible = !inRoom || Boolean(target);
      const previewCurrent = sampleOceanCurrent(0, seed.x, seed.z);
      const previewDrift = Math.sin(elapsedSec * 0.12 + i) / 0.12;
      let continuous = item.hasSurface;
      let x = seed.x + previewCurrent.x * previewDrift;
      let z = seed.z + previewCurrent.z * previewDrift;
      if (inRoom && target) {
        const pos = item.mesh.position;
        continuous = item.hasRoomPosition &&
          Math.abs(target.x - pos.x) < 4 && Math.abs(target.z - pos.z) < 4;
        x = continuous ? pos.x + (target.x - pos.x) * blend : target.x;
        z = continuous ? pos.z + (target.z - pos.z) * blend : target.z;
        item.hasRoomPosition = true;
      }

      item.yaw += item.spinSpeed * dtSec;
      const waveY = sampleSurface?.(x, z) ?? getWaveHeight(x, z, waveTime, waveScale);
      const targetY = waveY + item.draftY;
      item.mesh.position.set(x, continuous
        ? dampFloatingY(item.mesh.position.y, targetY, seed.kind === 'plank' ? .045 : .10, dtSec) : targetY, z);
      item.hasSurface = item.mesh.visible;
      if (camera && viewportHeight > 0) {
        const size = seed.kind === 'plank' ? .95 : .56;
        const lod = getPropLod(projectedPixels(size, item.mesh.position.distanceTo(this.eye),
          camera.fov, viewportHeight), item.lod);
        if (lod !== item.lod) {
          item.lod = lod;
          for (let i = 0; i < item.mesh.children.length; i += 1) {
            const part = item.mesh.children[i]!;
            part.visible = i === 0 || lod !== 'far';
            part.castShadow = lod === 'near';
          }
        }
      }


      // Small surface props align with the local slope instead of rocking independently.
      const d = seed.kind === 'plank' ? .46 : .24;
      const dx = Math.cos(item.yaw) * d, dz = Math.sin(item.yaw) * d;
      const pitch = Math.atan((water(x - dz, z - dx) - water(x + dz, z + dx)) / (2 * d));
      const roll = Math.atan((water(x + dx, z - dz) - water(x - dx, z + dz)) / (2 * d));
      item.mesh.rotation.set(
        THREE.MathUtils.damp(item.mesh.rotation.x, THREE.MathUtils.clamp(pitch, -.24, .24), 10, dtSec),
        item.yaw,
        THREE.MathUtils.damp(item.mesh.rotation.z, THREE.MathUtils.clamp(roll, -.24, .24), 10, dtSec), 'YXZ',
      );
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
