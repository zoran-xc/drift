import * as THREE from 'three';
import {
  BARREL_LOOK_COUNT, isFloatingSalvage, FLOTSAM_SEEDS, FLOTSAM_VARIANTS, getFloatingCenterOffset, getFlotsamPickupId, getFlotsamPhysicalShape, getFlotsamVisualIndex, getWaveHeight,
  sampleDebrisDrift, type FlotsamBody, type FlotsamKind, type WorldDropData,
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
  generation: number;
}

export type FocusedFlotsam = WorldDropData & { salvageName?: string };

export class FlotsamAmbience {
  public readonly group = new THREE.Group();
  private readonly items: (FlotsamItem | undefined)[] = [];
  private readonly models = new Map<string, ReturnType<typeof createFlotsamModel>>();
  private readonly eye = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly toItem = new THREE.Vector3();
  private roomPositions: readonly FlotsamBody[] = [];
  public pickupMesh: THREE.Group | null = null;

  public constructor() {
    this.group.name = 'drift-flotsam-ambience';
    for (const [i, seed] of FLOTSAM_SEEDS.entries()) this.createItem(i, seed.kind, seed.x, seed.z, -1);
  }

  private createItem(index: number, kind: FlotsamKind, x: number, z: number, generation: number): FlotsamItem {
    const look = getFlotsamVisualIndex(index, Math.max(0, generation));
    const mesh = this.getModel(kind, look).group.clone();
    mesh.position.set(x, 0, z);
    this.group.add(mesh);
    const item: FlotsamItem = {
      mesh, kind, look, generation, yaw: FLOTSAM_SEEDS[index]?.yaw ?? (index * 2.39996) % (2 * Math.PI),
      hasSurface: false, hasRoomPosition: false, lod: 'near',
    };
    this.items[index] = item;
    return item;
  }

  private getModel(kind: FlotsamKind, look: number) {
    const cycle = kind === 'barrel' ? BARREL_LOOK_COUNT : kind === 'plastic-bottle' ? 8 : kind === 'plastic-jug' || kind === 'plastic-can' ? 3
      : kind === 'plank-pair' || kind === 'plank-bundle' ? 6 : 1;
    const key = kind + ':' + look % cycle;
    let model = this.models.get(key);
    if (!model) {
      model = createFlotsamModel(kind, getPixelTexturePack().raftDeckWood, look);
      this.models.set(key, model);
    }
    return model;
  }

  public setRoomPositions(positions: readonly FlotsamBody[]): void {
    this.roomPositions = positions;
    if (!positions.length) for (const item of this.items) if (item) item.hasRoomPosition = false;
  }

  public getFocused(camera: THREE.PerspectiveCamera): FocusedFlotsam | null {
    camera.getWorldPosition(this.eye);
    camera.getWorldDirection(this.forward);
    this.pickupMesh = null;
    let best = -.01;
    let focus: FocusedFlotsam | null = null;
    for (const [i, item] of this.items.entries()) {
      const body = this.roomPositions[i];
      if (!body?.active || body.emerging || !item?.mesh.visible) continue;
      const distance = this.toItem.copy(item.mesh.position).sub(this.eye).length();
      if (distance > 4.2 || distance < 1e-4) continue;
      const dot = this.toItem.dot(this.forward) / distance;
      if (dot < (distance <= 1.8 ? .65 : .88) || dot - distance * .05 <= best) continue;
      best = dot - distance * .05;
      this.pickupMesh = item.mesh;
      const { itemId, count, name } = FLOTSAM_VARIANTS[body.kind];
      focus = { id: getFlotsamPickupId(i, body.generation), itemId, count,
        salvageName: isFloatingSalvage(body.kind) ? name : undefined,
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
    const count = Math.max(this.items.length, inRoom ? this.roomPositions.length : FLOTSAM_SEEDS.length);
    for (let i = 0; i < count; i++) {
      const seed = inRoom ? undefined : FLOTSAM_SEEDS[i];
      const room = inRoom ? this.roomPositions[i] : undefined;
      const target = room?.active ? room : seed;
      let item = this.items[i];
      if (!target) {
        if (item) {
          item.mesh.visible = false;
          item.hasSurface = item.hasRoomPosition = false;
        }
        continue;
      }
      const kind = target.kind;
      const generation = room?.generation ?? -1;
      const look = getFlotsamVisualIndex(i, Math.max(0, generation));
      if (!item || kind !== item.kind || look !== item.look) {
        const previous = item;
        if (previous) previous.mesh.removeFromParent();
        item = this.createItem(i, kind, target.x, target.z, generation);
        if (previous && previous.generation === generation) item.yaw = previous.yaw;
      }
      if (item.generation !== generation) {
        item.hasRoomPosition = item.hasSurface = false;
        item.generation = generation;
      }
      item.mesh.visible = true;
      const model = this.getModel(kind, look);
      const { radius, waterBody } = getFlotsamPhysicalShape(kind, look);
      let continuous = item.hasSurface;
      let x: number, z: number;
      if (room) {
        const pos = item.mesh.position;
        continuous = item.hasRoomPosition && Math.abs(room.x - pos.x) < 4 && Math.abs(room.z - pos.z) < 4;
        x = continuous ? pos.x + (room.x - pos.x) * blend : room.x;
        z = continuous ? pos.z + (room.z - pos.z) * blend : room.z;
        item.hasRoomPosition = true;
      } else {
        const current = sampleDebrisDrift(0, target.x, target.z);
        const drift = Math.sin(elapsedSec * .12 + i) / .12;
        x = target.x + current.x * drift;
        z = target.z + current.z * drift;
      }
      item.yaw += (i % 2 === 0 ? .08 : -.08) * dtSec;
      const targetY = water(x, z) + getFloatingCenterOffset(waterBody, model.halfHeight) + (room?.surfaceOffset ?? 0);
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
