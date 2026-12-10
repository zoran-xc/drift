import * as THREE from 'three';
import {
  FLOTSAM_SEEDS, FLOTSAM_VARIANTS, getFloatingCenterOffset, getFlotsamPickupId, getFlotsamPhysicalShape, getFlotsamVisualIndex, getWaveHeight,
  sampleOceanCurrent, type FlotsamBody, type FlotsamKind, type WorldDropData,
} from '@drift/shared';
import { dampFloatingY, type SampleSurfaceHeight } from './floating-pose.js';
import { createFlotsamModel } from './flotsam-models.js';
import { getPixelTexturePack } from './pixel-textures.js';
import { getPropLod, projectedPixels, type PropLod } from './prop-lod.js';

interface FlotsamItem {
  mesh: THREE.Group;
  kind: FlotsamKind;
  hasRoomPosition: boolean;
  yaw: number;
  hasSurface: boolean;
  lod: PropLod;
  look: number;
}

export class FlotsamAmbience {
  public readonly group = new THREE.Group();
  private readonly items: FlotsamItem[] = [];
  private readonly models = new Map<string, ReturnType<typeof createFlotsamModel>>();
  private readonly eye = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly toItem = new THREE.Vector3();
  private roomPositions: readonly FlotsamBody[] = [];
  public pickupMesh: THREE.Group | null = null;

  public constructor() {
    this.group.name = 'drift-flotsam-ambience';
    for (const [i, seed] of FLOTSAM_SEEDS.entries()) {
      const look = getFlotsamVisualIndex(i);
      const mesh = this.getModel(seed.kind, look).group.clone();
      mesh.position.set(seed.x, 0, seed.z);
      this.group.add(mesh);
      this.items.push({ mesh, kind: seed.kind, yaw: seed.yaw, hasRoomPosition: false, hasSurface: false, lod: 'near', look });
    }
  }

  private getModel(kind: FlotsamKind, look: number) {
    const key = kind + ':' + look;
    let model = this.models.get(key);
    if (!model) {
      model = createFlotsamModel(kind, getPixelTexturePack().raftDeckWood, look);
      this.models.set(key, model);
    }
    return model;
  }

  public setRoomPositions(positions: readonly FlotsamBody[]): void {
    this.roomPositions = positions;
    if (!positions.length) for (const item of this.items) item.hasRoomPosition = false;
  }

  public getFocused(camera: THREE.PerspectiveCamera): WorldDropData | null {
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.forward);
    this.pickupMesh = null;
    let best = -.01;
    let focus: WorldDropData | null = null;
    for (const [i, item] of this.items.entries()) {
      const body = this.roomPositions[i];
      if (!body?.active || !item.mesh.visible) continue;
      const distance = this.toItem.copy(item.mesh.position).sub(this.eye).length();
      if (distance > 4.2 || distance < 1e-4) continue;
      const dot = this.toItem.dot(this.forward) / distance;
      if (dot < (distance <= 1.8 ? .65 : .88) || dot - distance * .05 <= best) continue;
      best = dot - distance * .05;
      this.pickupMesh = item.mesh;
      const { itemId, count } = FLOTSAM_VARIANTS[body.kind];
      focus = { id: getFlotsamPickupId(i, body.generation), itemId, count,
        x: body.x, y: item.mesh.position.y, z: body.z, phase: 'floating', onRaft: false, createdAt: 0 };
    }
    return focus;
  }

  public update(
    dtSec: number, elapsedSec: number, waveTime: number, waveScale: number, inRoom: boolean,
    sampleSurface?: SampleSurfaceHeight, camera?: THREE.PerspectiveCamera, viewportHeight = 0,
  ): void {
    const blend = 1 - Math.exp(-16 * dtSec);
    camera?.getWorldPosition(this.eye);
    const water = (x: number, z: number) => sampleSurface?.(x, z) ?? getWaveHeight(x, z, waveTime, waveScale);
    for (const [i, item] of this.items.entries()) {
      const seed = FLOTSAM_SEEDS[i]!;
      const target = inRoom ? this.roomPositions[i] : undefined;
      if (inRoom && !target?.active) {
        item.mesh.visible = false;
        item.hasSurface = item.hasRoomPosition = false;
        continue;
      }
      const kind = target?.kind ?? seed.kind;
      const look = getFlotsamVisualIndex(i, target?.generation);
      const model = this.getModel(kind, look);
      if (kind !== item.kind || look !== item.look) {
        const next = model.group.clone();
        next.position.copy(item.mesh.position);
        next.rotation.copy(item.mesh.rotation);
        item.mesh.removeFromParent();
        this.group.add(next);
        item.mesh = next;
        item.kind = kind;
        item.look = look;
        item.lod = 'near';
      }
      item.mesh.visible = true;
      const { radius, waterBody } = getFlotsamPhysicalShape(kind, look);
      let continuous = item.hasSurface;
      let x: number, z: number;
      if (target) {
        const pos = item.mesh.position;
        continuous = item.hasRoomPosition && Math.abs(target.x - pos.x) < 4 && Math.abs(target.z - pos.z) < 4;
        x = continuous ? pos.x + (target.x - pos.x) * blend : target.x;
        z = continuous ? pos.z + (target.z - pos.z) * blend : target.z;
        item.hasRoomPosition = true;
      } else {
        const current = sampleOceanCurrent(0, seed.x, seed.z);
        const drift = Math.sin(elapsedSec * .12 + i) / .12;
        x = seed.x + current.x * drift;
        z = seed.z + current.z * drift;
      }
      item.yaw += (i % 2 === 0 ? .08 : -.08) * dtSec;
      const targetY = water(x, z) + getFloatingCenterOffset(waterBody, model.halfHeight);
      item.mesh.position.set(x, continuous
        ? dampFloatingY(item.mesh.position.y, targetY, model.halfHeight < .06 ? .045 : .10, dtSec) : targetY, z);
      item.hasSurface = true;
      if (camera && viewportHeight > 0) {
        const lod = getPropLod(projectedPixels(radius * 2, item.mesh.position.distanceTo(this.eye),
          camera.fov, viewportHeight), item.lod);
        if (lod !== item.lod) {
          item.lod = lod;
          item.mesh.traverse(child => { if (child.isObject3D) child.castShadow = lod === 'near'; });
        }
      }
      const d = radius * .85;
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
    this.group.clear();
    for (const model of this.models.values()) model.dispose();
    this.models.clear();
  }
}
