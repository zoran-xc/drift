import * as THREE from 'three';
import {
  GAME_CONFIG, WATER_IMPACT_PROFILES, floatsInSeawater, getFloatingCenterOffset, getItemDef, getItemWaterBody, getWaveHeight,
  getWorldDropBody, isParcelResource, isResourceParcel, RAFT_LANTERN_ITEM, RESOURCE_PARCEL_MIN,
  type ConstructData, type ItemCategory, type WaterImpactMaterial, type WorldDropData,
} from '@drift/shared';
import { createInventoryGearDrop, isInventoryAvatarGear } from './inventory-avatar-gear.js';
import { createResourceDropModel } from './resource-drop-model.js';
import { dampFloatingY, type SampleSurfaceHeight } from './floating-pose.js';
import { getItemPixelTexture, getPixelTexturePack } from './pixel-textures.js';
import { getPropLod, projectedPixels, type PropLod } from './prop-lod.js';
import { createLanternVisual } from './lantern-model.js';
import { createSalvageItemModel, isSalvageItem } from './salvage-item-models.js';

const MAX_FOCUS_DISTANCE = 4.2;
const MAX_FOCUS_DISTANCE_SQ = MAX_FOCUS_DISTANCE * MAX_FOCUS_DISTANCE;
const CLOSE_FOCUS_DISTANCE = 1.8;
const FAR_MIN_DOT = 0.88;
const CLOSE_MIN_DOT = 0.65;
const DROP_FOCUS_CENTER_Y = 0.14;



const ITEM_SLICE_OFFSETS: readonly number[] = [-0.012, -0.004, 0.004, 0.012];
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
  private readonly itemMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly itemDepthMaterials = new Map<string, THREE.MeshDepthMaterial>();
  private readonly wetMaterials = new Map<DropMaterial, Map<string, DropMaterial>>();

  private readonly blockCubeGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  private readonly foundationSlabGeo = new THREE.BoxGeometry(0.28, 0.11, 0.28);
  private readonly pillarBlockGeo = new THREE.BoxGeometry(0.16, 0.28, 0.16);
  private readonly itemPlaneGeo = new THREE.PlaneGeometry(0.34, 0.34);

  private readonly crateMaterial: THREE.MeshStandardMaterial;
  private readonly plankBlockMaterial: THREE.MeshStandardMaterial;
  private readonly logBarkMaterial: THREE.MeshStandardMaterial;
  private readonly foundationFaceMaterials: StandardMaterial[];
  private readonly pillarFaceMaterials: StandardMaterial[];

  private readonly camPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly dropWorldPos = new THREE.Vector3();
  private readonly toDrop = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();

  private lastElapsedSec = -1;

  public constructor(scene: THREE.Scene, raftMountGroup: THREE.Group) {
    this.scene = scene;
    this.raftMountGroup = raftMountGroup;

    const pack = getPixelTexturePack();
    this.crateMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.crate,
      roughness: 0.8,
      metalness: 0.04,
      flatShading: true,
    });
    this.plankBlockMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.raftDeckWood,
      roughness: 0.82,
      metalness: 0.02,
      flatShading: true,
    });
    this.logBarkMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.raftLogBark,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    this.foundationFaceMaterials = [
      this.logBarkMaterial,
      this.logBarkMaterial,
      this.plankBlockMaterial,
      this.plankBlockMaterial,
      this.logBarkMaterial,
      this.logBarkMaterial,
    ];
    this.pillarFaceMaterials = [
      this.logBarkMaterial,
      this.logBarkMaterial,
      this.plankBlockMaterial,
      this.plankBlockMaterial,
      this.logBarkMaterial,
      this.logBarkMaterial,
    ];

  }

  public getPickupMesh(id: string): THREE.Group | null {
    return this.entries.get(id)?.group ?? null;
  }

  private modelKey(drop: WorldDropData): string | null {
    if (isParcelResource(drop.itemId)) {
      const shape = isResourceParcel(drop.itemId, drop.count) ? RESOURCE_PARCEL_MIN : drop.count;
      const look = shape >= RESOURCE_PARCEL_MIN ? 0 : Math.floor(hashDropPhase(drop.id) * 1000) % 8;
      return `${drop.itemId}:${shape}:${look}`;
    }
    return drop.itemId === RAFT_LANTERN_ITEM || isSalvageItem(drop.itemId) || isInventoryAvatarGear(drop.itemId) ? drop.itemId : null;
  }

  public syncDrops(drops: WorldDropData[]): void {
    const activeIds = new Set<string>();

    for (let i = 0; i < drops.length; i += 1) {
      const drop = drops[i];
      if (!drop) continue;
      activeIds.add(drop.id);

      const existing = this.entries.get(drop.id);
      const modelKey = this.modelKey(drop);
      const physics = getWorldDropBody(drop.itemId, drop.count);
      if (existing && existing.data.itemId === drop.itemId && existing.modelKey === modelKey) {
        const targetParent = drop.onRaft ? this.raftMountGroup : this.scene;
        if (existing.group.parent !== targetParent) {
          targetParent.add(existing.group);
        }
        const scale = isParcelResource(drop.itemId) ? 1 : getStackScale(drop.count);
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
      group.scale.setScalar(isParcelResource(drop.itemId) ? 1 : getStackScale(drop.count));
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
    const layered = !entry.modelKey && surfaces.length === ITEM_SLICE_OFFSETS.length;
    if (lod !== entry.lod) {
      entry.lod = lod;
      for (let i = 0; i < surfaces.length; i += 1) {
        const mesh = surfaces[i]!.mesh;
        mesh.visible = !layered || lod === 'near' || (lod === 'mid' ? i === 0 || i === 3 : i === 1);
        mesh.castShadow = lod === 'near';
      }
    }
    if (layered && lod === 'far') {
      // Keep a readable silhouette once its stacked pixel planes are smaller than a few pixels.
      this.toDrop.copy(this.camPos);
      if (entry.data.onRaft) this.raftMountGroup.worldToLocal(this.toDrop);
      group.rotation.set(0, Math.atan2(this.toDrop.x - group.position.x, this.toDrop.z - group.position.z), 0);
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

  private getItemSpriteMaterial(itemId: string): {
    material: THREE.MeshStandardMaterial;
    depthMaterial: THREE.MeshDepthMaterial;
  } {
    const existingMat = this.itemMaterials.get(itemId);
    const existingDepth = this.itemDepthMaterials.get(itemId);
    if (existingMat && existingDepth) {
      return { material: existingMat, depthMaterial: existingDepth };
    }

    const texture = getItemPixelTexture(itemId);
    const isDebugWand = itemId === 'debug_wand';
    const metal = getItemWaterBody(itemId).material === 'metal';
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: texture,
      alphaTest: 0.5,
      transparent: false,
      side: THREE.DoubleSide,
      roughness: metal ? WATER_IMPACT_PROFILES.metal.roughness : 0.72,
      metalness: metal ? WATER_IMPACT_PROFILES.metal.metalness : 0.04,
      emissive: isDebugWand ? 0x1e6b78 : 0x000000,
      emissiveIntensity: isDebugWand ? 0.25 : 0,
    });
    const depthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: texture,
      alphaTest: 0.5,
    });

    this.itemMaterials.set(itemId, material);
    this.itemDepthMaterials.set(itemId, depthMaterial);
    return { material, depthMaterial };
  }

  private createDropGroup(drop: WorldDropData, modelKey: string | null): THREE.Group {
    const group = new THREE.Group();
    group.name = `drop-${drop.itemId}`;

    if (modelKey) {
      let model = this.solidModels.get(modelKey);
      if (!model) {
        const resource = createResourceDropModel(drop.itemId, drop.count, Math.floor(hashDropPhase(drop.id) * 1000) % 8);
        if (drop.itemId === RAFT_LANTERN_ITEM) {
          const lantern = createLanternVisual();
          const halfHeight = new THREE.Box3().setFromObject(lantern.group).max.y * .62 / 2;
          for (const piece of lantern.group.children) {
            piece.scale.multiplyScalar(.62);
            piece.position.multiplyScalar(.62);
            piece.position.y -= halfHeight;
          }
          model = { ...lantern, halfHeight };
        }
        if (isInventoryAvatarGear(drop.itemId)) model = createInventoryGearDrop(drop.itemId);
        model ??= resource ?? (isSalvageItem(drop.itemId)
          ? createSalvageItemModel(drop.itemId, getPixelTexturePack().raftDeckWood, 'drop', true) : undefined);
        if (model) this.solidModels.set(modelKey, model);
      }
      if (model) return model.group.clone();
    }

    const def = getItemDef(drop.itemId);
    const category: ItemCategory = def?.category ?? 'resource';

    if (drop.itemId === 'foundation_block') {
      const slab = new THREE.Mesh(this.foundationSlabGeo, this.foundationFaceMaterials);
      slab.position.set(0, 0.075, 0);
      slab.castShadow = true;
      slab.receiveShadow = true;
      group.add(slab);
      return group;
    }

    if (drop.itemId === 'pillar_block') {
      const pillar = new THREE.Mesh(this.pillarBlockGeo, this.pillarFaceMaterials);
      pillar.position.set(0, 0.15, 0);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      group.add(pillar);
      return group;
    }

    if (drop.itemId === 'crate_block' || category === 'block') {
      const cube = new THREE.Mesh(this.blockCubeGeo, this.crateMaterial);
      cube.position.set(0, 0.13, 0);
      cube.castShadow = true;
      cube.receiveShadow = true;
      group.add(cube);
      return group;
    }

    // 其他非实体物品（debug_wand 等）：有厚度的多层双面像素片
    const { material, depthMaterial } = this.getItemSpriteMaterial(drop.itemId);
    for (let i = 0; i < ITEM_SLICE_OFFSETS.length; i += 1) {
      const zOffset = ITEM_SLICE_OFFSETS[i] ?? 0;
      const slice = new THREE.Mesh(this.itemPlaneGeo, material);
      slice.position.set(0, 0.18, zOffset);
      slice.castShadow = true;
      slice.receiveShadow = true;
      slice.customDepthMaterial = depthMaterial;
      group.add(slice);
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


    this.blockCubeGeo.dispose();
    this.foundationSlabGeo.dispose();
    this.pillarBlockGeo.dispose();
    this.itemPlaneGeo.dispose();

    this.crateMaterial.dispose();
    this.plankBlockMaterial.dispose();
    this.logBarkMaterial.dispose();

    for (const variants of this.wetMaterials.values()) {
      for (const material of variants.values()) {
        if (Array.isArray(material)) for (const face of material) face.dispose();
        else material.dispose();
      }
    }
    this.wetMaterials.clear();

    for (const mat of this.itemMaterials.values()) {
      mat.dispose();
    }
    this.itemMaterials.clear();

    for (const depthMat of this.itemDepthMaterials.values()) {
      depthMat.dispose();
    }
    this.itemDepthMaterials.clear();
  }
}
