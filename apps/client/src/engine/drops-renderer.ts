import { createSurvivalModel, isSurvivalModel } from './survival-models.js';
import * as THREE from 'three';
import {
  GAME_CONFIG, WATER_IMPACT_PROFILES, floatsInSeawater, getFloatingCenterOffset, getItemDef, getWaveHeight,
  getWorldDropBody, PLASTIC_HOOK_ID, isParcelResource, isWorldDropBoxed,
  type ConstructData, type WaterImpactMaterial, type WorldDropData,
} from '@drift/shared';
import { createResourceDropModel } from './resource-drop-model.js';
import { dampFloatingY, type SampleSurfaceHeight } from './floating-pose.js';
import { getPixelTexturePack } from './pixel-textures.js';
import { getPropLod, projectedPixels, type PropLod } from './prop-lod.js';
import { createSalvageItemModel, isSalvageItem } from './salvage-item-models.js';

const MAX_FOCUS_DISTANCE = 4.2;
const MAX_FOCUS_DISTANCE_SQ = MAX_FOCUS_DISTANCE * MAX_FOCUS_DISTANCE;
const CLOSE_FOCUS_DISTANCE = 1.8;
const FAR_MIN_DOT = 0.88;
const CLOSE_MIN_DOT = 0.65;
const DROP_FOCUS_CENTER_Y = 0.14;



type StandardMaterial = THREE.MeshStandardMaterial;
type DropMaterial = StandardMaterial | StandardMaterial[];
interface WetSurface {
  mesh: THREE.Mesh<THREE.BufferGeometry, DropMaterial>;
  original: DropMaterial;
  kind: WaterImpactMaterial;
}
const WET_LEVELS = 3;

interface DropEntry {
  data: WorldDropData;
  group: THREE.Group;
  phaseOffset: number;
  surfaceKind: WaterImpactMaterial;
  floats: boolean;
  floatingY: number;
  floatingCorrection: number;
  surfaces: WetSurface[];
  wetness: number;
  wetStage: number;
  halfHeight: number;
  physicalHalfHeight: number;
  radius: number;
  modelKey: string | null;
  needsSnap: boolean;
  lod: PropLod;
}

function hashDropPhase(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 6283) * 0.001;
}

function getStackScale(count: number): number {
  if (count <= 1) return 1;
  return Math.min(1.18, 1 + Math.log2(count) * 0.045);
}

export class DropsRenderer {
  private readonly scene: THREE.Scene;
  private readonly raftMountGroup: THREE.Group;
  private readonly entries = new Map<string, DropEntry>();
  private readonly solidModels = new Map<string, ReturnType<typeof createSalvageItemModel>>();
  private readonly wetMaterials = new Map<DropMaterial, Map<string, DropMaterial>>();

  private readonly camPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly dropWorldPos = new THREE.Vector3();
  private readonly toDrop = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();

  private lastElapsedSec = -1;

  public constructor(scene: THREE.Scene, raftMountGroup: THREE.Group) {
    this.scene = scene;
    this.raftMountGroup = raftMountGroup;

  }

  public getPickupMesh(id: string): THREE.Group | null {
    return this.entries.get(id)?.group ?? null;
  }

  private modelKey(drop: WorldDropData): string | null {
    if (isWorldDropBoxed(drop.itemId, drop.count, drop.boxed)) return `crate:${drop.itemId}:${drop.boxed === true ? "wood" : "legacy"}`;
    if (isParcelResource(drop.itemId)) {
      const shape = Math.min(4, drop.count);
      const look = Math.floor(hashDropPhase(drop.id) * 1000) % 8;
      return `${drop.itemId}:${shape}:${look}`;
    }
    return drop.itemId === PLASTIC_HOOK_ID || drop.itemId === 'rope' || (isSalvageItem(drop.itemId) || isSurvivalModel(drop.itemId)) ? drop.itemId : null;
  }

  public syncDrops(drops: WorldDropData[]): void {
    const activeIds = new Set<string>();

    for (let i = 0; i < drops.length; i += 1) {
      const drop = drops[i];
      if (!drop || !getItemDef(drop.itemId)) continue;
      activeIds.add(drop.id);

      const existing = this.entries.get(drop.id);
      const modelKey = this.modelKey(drop);
      const scale = isWorldDropBoxed(drop.itemId, drop.count, drop.boxed) || isParcelResource(drop.itemId) ? 1 : getStackScale(drop.count);
      const physics = getWorldDropBody(drop.itemId, drop.count, drop.boxed);
      if (existing && existing.data.itemId === drop.itemId && existing.modelKey === modelKey) {
        const targetParent = drop.onRaft ? this.raftMountGroup : this.scene;
        if (existing.group.parent !== targetParent) {
          targetParent.add(existing.group);
        }
        existing.group.scale.setScalar(scale);
        existing.needsSnap ||= existing.data.phase !== drop.phase;
        if (existing.data.count !== drop.count) {
          const { halfHeight, radius, waterBody } = physics;
          existing.physicalHalfHeight = halfHeight;
          existing.radius = radius;
          existing.floats = floatsInSeawater(waterBody);
          existing.floatingY = getFloatingCenterOffset(waterBody, existing.halfHeight);
          existing.floatingCorrection = existing.floatingY - getFloatingCenterOffset(waterBody, halfHeight);
        }
        existing.data = drop;
        continue;
      }

      if (existing) {
        existing.group.parent?.remove(existing.group);
        this.entries.delete(drop.id);
      }

      const group = this.createDropGroup(drop, modelKey);
      group.scale.setScalar(scale);
      group.position.set(drop.x, drop.y, drop.z);
      const targetParent = drop.onRaft ? this.raftMountGroup : this.scene;
      targetParent.add(group);
      const body = physics.waterBody;
      const surfaces: WetSurface[] = [];
      for (const child of group.children) {
        if (!(child instanceof THREE.Mesh) || child.userData['keepDry']) continue;
        const original = child.material as DropMaterial;
        const kind = Array.isArray(original) ? body.material : (original.userData['waterMaterial'] as WaterImpactMaterial | undefined) ?? body.material;
        surfaces.push({ mesh: child, original, kind });
      }
      const solid = modelKey ? this.solidModels.get(modelKey) : undefined;
      let halfHeight = solid?.halfHeight ?? DROP_FOCUS_CENTER_Y;
      if (drop.phase && !solid) {
        const first = surfaces[0]?.mesh;
        first?.geometry.computeBoundingBox();
        const bounds = first?.geometry.boundingBox;
        if (bounds) halfHeight = (bounds.max.y - bounds.min.y) * 0.5;
        for (const { mesh } of surfaces) mesh.position.y = 0;
      }
      this.entries.set(drop.id, {
        data: drop,
        group,
        phaseOffset: hashDropPhase(drop.id),
        surfaceKind: body.material,
        floats: floatsInSeawater(body),
        floatingY: solid ? getFloatingCenterOffset(body, halfHeight) : getFloatingCenterOffset(body, .14) - DROP_FOCUS_CENTER_Y,
        floatingCorrection: solid
          ? getFloatingCenterOffset(body, halfHeight) - getFloatingCenterOffset(body, physics.halfHeight) : 0,
        surfaces, wetness: this.isWet(drop) ? 1 : 0, wetStage: 0, halfHeight, physicalHalfHeight: physics.halfHeight,
        radius: physics.radius, modelKey, needsSnap: true, lod: 'near',
      });
    }

    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        entry.group.parent?.remove(entry.group);
        this.entries.delete(id);
      }
    }
  }

  public update(
    elapsedSec: number,
    camera: THREE.PerspectiveCamera,
    allowFocus: boolean,
    waveTime = elapsedSec,
    waveScale = 1,
    construct: ConstructData | null = null,
    sampleSurface?: SampleSurfaceHeight,
    viewportHeight = 0,
  ): WorldDropData | null {
    const dtSec =
      this.lastElapsedSec >= 0
        ? Math.min(0.05, Math.max(0.001, elapsedSec - this.lastElapsedSec))
        : 0.016;
    const wetDt = this.lastElapsedSec < 0 ? 0 : Math.max(0, elapsedSec - this.lastElapsedSec);
    this.lastElapsedSec = elapsedSec;

    for (const entry of this.entries.values()) {
      this.updateWetSurface(entry, wetDt);
      const spin = (elapsedSec * 0.95 + entry.phaseOffset) % (Math.PI * 2);
      if (entry.data.phase) {
        this.updatePhysicalDrop(entry, spin, waveTime, waveScale, dtSec, construct, sampleSurface);
        continue;
      }
      const bob = Math.sin(elapsedSec * 2.1 + entry.phaseOffset) * 0.032;
      if (entry.data.onRaft) {
        entry.group.position.set(entry.data.x, entry.data.y + 0.065 + bob, entry.data.z);
        entry.group.rotation.set(0, spin, 0);
      } else {
        const pos = entry.group.position;
        const x = pos.x + (entry.data.x - pos.x) * (1 - Math.exp(-16 * dtSec));
        const z = pos.z + (entry.data.z - pos.z) * (1 - Math.exp(-16 * dtSec));
        const waveY = sampleSurface?.(x, z) ?? getWaveHeight(x, z, waveTime, waveScale);
        const y = entry.floats ? waveY + entry.floatingY + bob : THREE.MathUtils.lerp(pos.y, entry.data.y - DROP_FOCUS_CENTER_Y,
          1 - Math.exp(-18 * dtSec));
        const tiltX = Math.sin(elapsedSec * 1.6 + entry.phaseOffset) * 0.08;
        const tiltZ = Math.cos(elapsedSec * 1.3 + entry.phaseOffset) * 0.08;
        entry.group.position.set(x, y, z);
        entry.group.rotation.set(tiltX, spin, tiltZ, 'YXZ');
      }
    }

    if (this.entries.size > 0) {
      camera.updateMatrixWorld();
      this.raftMountGroup.updateWorldMatrix(true, false);
      camera.getWorldPosition(this.camPos);
      if (viewportHeight > 0) {
        for (const entry of this.entries.values()) this.updateLod(entry, camera, viewportHeight);
      }
    }

    let focusedEntry: DropEntry | null = null;
    if (allowFocus && this.entries.size > 0) {
      camera.getWorldDirection(this.camDir);

      let bestScore = -Infinity;
      for (const entry of this.entries.values()) {
        if (entry.data.phase === 'air') continue;
        this.dropWorldPos.copy(entry.group.position);
        if (!entry.data.phase && !entry.modelKey) this.dropWorldPos.y += DROP_FOCUS_CENTER_Y;
        if (entry.data.onRaft) {
          this.dropWorldPos.applyMatrix4(this.raftMountGroup.matrixWorld);
        }

        this.toDrop.subVectors(this.dropWorldPos, this.camPos);
        const distSq = this.toDrop.lengthSq();
        if (distSq > MAX_FOCUS_DISTANCE_SQ || distSq < 1e-6) continue;

        const dist = Math.sqrt(distSq);
        this.toDrop.divideScalar(dist);
        const dot = this.camDir.dot(this.toDrop);

        const eligible = dot >= FAR_MIN_DOT || (dist <= CLOSE_FOCUS_DISTANCE && dot >= CLOSE_MIN_DOT);
        if (!eligible) continue;

        const score = dot - dist * 0.05;
        if (score > bestScore) {
          bestScore = score;
          focusedEntry = entry;
        }
      }
    }

    return focusedEntry?.data ?? null;
  }

  private updateLod(entry: DropEntry, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    const { group, surfaces } = entry;
    this.dropWorldPos.copy(group.position);
    if (entry.data.onRaft) this.dropWorldPos.applyMatrix4(this.raftMountGroup.matrixWorld);
    const distance = this.dropWorldPos.distanceTo(this.camPos);
    const size = Math.max(.24, entry.halfHeight * 2) * group.scale.y;
    const lod = distance <= MAX_FOCUS_DISTANCE ? 'near'
      : getPropLod(projectedPixels(size, distance, camera.fov, viewportHeight), entry.lod);
    if (lod !== entry.lod) {
      entry.lod = lod;
      for (const surface of surfaces) surface.mesh.castShadow = lod === 'near';
    }
  }

  private updatePhysicalDrop(entry: DropEntry, spin: number, waveTime: number, waveScale: number,
    dt: number, construct: ConstructData | null, sampleSurface?: SampleSurfaceHeight): void {
    const { data, group } = entry;
    const { phase, x, y, z } = data;
    this.targetPos.set(x, y, z);
    if (phase === 'raft' && construct) {
      const dx = x - construct.origin.x;
      const dz = z - construct.origin.z;
      const cos = Math.cos(construct.yaw);
      const sin = Math.sin(construct.yaw);
      this.targetPos.set(dx * cos - dz * sin, y - construct.origin.y, dx * sin + dz * cos);
    }
    if (phase === 'raft' || phase === 'settled') {
      this.targetPos.y += entry.halfHeight * group.scale.y - entry.physicalHalfHeight;
    }
    let surfaceFollow = 0;
    if (phase === 'floating') {
      surfaceFollow = 1 - THREE.MathUtils.smoothstep(Math.abs(y - GAME_CONFIG.SEA_LEVEL), .20, .55);
      const waveY = sampleSurface?.(x, z) ?? getWaveHeight(x, z, waveTime, waveScale);
      this.targetPos.y += surfaceFollow * (waveY - GAME_CONFIG.SEA_LEVEL + entry.floatingCorrection);
    }

    if (entry.needsSnap || phase === 'raft' || phase === 'settled') {
      group.position.copy(this.targetPos);
      entry.needsSnap = false;
    } else {
      const previousY = group.position.y;
      group.position.lerp(this.targetPos, 1 - Math.exp(-24 * dt));
      if (surfaceFollow > .5) {
        group.position.y = dampFloatingY(previousY, this.targetPos.y, .075, dt);
      }
    }
    if (phase === 'air') {
      group.rotation.set(Math.sin(spin) * .22, spin, Math.cos(spin) * .20);
    } else if (phase === 'floating') {
      const r = Math.max(.10, entry.radius * .8);
      const dx = Math.cos(entry.phaseOffset) * r, dz = Math.sin(entry.phaseOffset) * r;
      const water = (px: number, pz: number) => sampleSurface?.(px, pz) ?? getWaveHeight(px, pz, waveTime, waveScale);
      const pitch = Math.atan((water(x - dz, z - dx) - water(x + dz, z + dx)) / (r * 2));
      const roll = Math.atan((water(x + dx, z - dz) - water(x - dx, z + dz)) / (r * 2));
      group.rotation.set(
        THREE.MathUtils.damp(group.rotation.x, THREE.MathUtils.clamp(pitch, -.26, .26), 9, dt),
        entry.phaseOffset,
        THREE.MathUtils.damp(group.rotation.z, THREE.MathUtils.clamp(roll, -.26, .26), 9, dt), 'YXZ');
    } else {
      group.rotation.set(0, entry.phaseOffset, 0);
    }
  }

  private isWet(drop: WorldDropData): boolean {
    if (!drop.phase) return !drop.onRaft;
    return drop.phase === 'floating' || drop.phase === 'sinking' ||
      (drop.phase === 'settled' && drop.y < GAME_CONFIG.SEA_LEVEL);
  }

  private updateWetSurface(entry: DropEntry, dt: number): void {
    const profile = WATER_IMPACT_PROFILES[entry.surfaceKind];
    entry.wetness = this.isWet(entry.data) ? Math.min(1, entry.wetness + dt * 5)
      : Math.max(0, entry.wetness - dt / profile.wetSeconds);
    const stage = Math.round(entry.wetness * WET_LEVELS);
    if (stage === entry.wetStage) return;
    entry.wetStage = stage;
    for (const { mesh, original, kind } of entry.surfaces) {
      mesh.material = stage === 0 ? original : this.wetVariant(original, kind, stage);
    }
  }

  private wetVariant(original: DropMaterial, kind: WaterImpactMaterial, stage: number): DropMaterial {
    let variants = this.wetMaterials.get(original);
    if (!variants) {
      variants = new Map();
      this.wetMaterials.set(original, variants);
    }
    const key = `${kind}:${stage}`;
    const existing = variants.get(key);
    if (existing) return existing;
    const profile = WATER_IMPACT_PROFILES[kind];
    const wet = stage / WET_LEVELS;
    const shade = (base: StandardMaterial) => {
      const result = base.clone();
      result.color.multiplyScalar(THREE.MathUtils.lerp(1, profile.wetTint, wet));
      result.roughness = THREE.MathUtils.lerp(result.roughness, profile.wetRoughness, wet);
      result.metalness = THREE.MathUtils.lerp(result.metalness, profile.metalness, wet);
      return result;
    };
    const cached = Array.isArray(original) ? original.map(shade) : shade(original);
    variants.set(key, cached);
    return cached;
  }

  private createDropGroup(drop: WorldDropData, modelKey: string | null): THREE.Group {
    const group = new THREE.Group();
    group.name = `drop-${drop.itemId}`;

    if (modelKey) {
      let model = this.solidModels.get(modelKey);
      if (!model) {
        const resource = createResourceDropModel(drop.itemId, drop.count, Math.floor(hashDropPhase(drop.id) * 1000) % 8, drop.boxed);
        model ??= resource ?? (isSurvivalModel(drop.itemId) ? createSurvivalModel(drop.itemId, undefined, getPixelTexturePack().raftDeckWood) : undefined) ?? (isSalvageItem(drop.itemId)
          ? createSalvageItemModel(drop.itemId, getPixelTexturePack().raftDeckWood, 'drop', true) : undefined);
        if (model) this.solidModels.set(modelKey, model);
      }
      if (model) return model.group.clone();
    }

    return group;
  }

  public dispose(): void {
    for (const entry of this.entries.values()) {
      entry.group.parent?.remove(entry.group);
    }
    this.entries.clear();
    for (const model of this.solidModels.values()) model.dispose();
    this.solidModels.clear();


    for (const variants of this.wetMaterials.values()) {
      for (const material of variants.values()) {
        if (Array.isArray(material)) for (const face of material) face.dispose();
        else material.dispose();
      }
    }
    this.wetMaterials.clear();

  }
}
