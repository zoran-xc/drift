import * as THREE from 'three';
import {
  GAME_CONFIG, WATER_IMPACT_PROFILES, WORLD_DROP_HALF_HEIGHT, floatsInSeawater, getFloatingCenterOffset, getItemDef, getItemWaterBody, getWaveHeight,
  type ConstructData, type ItemCategory, type WaterImpactMaterial, type WorldDropData,
} from '@drift/shared';
import { createPlantFiberModel } from './flotsam-models.js';
import { dampFloatingY, type SampleSurfaceHeight } from './floating-pose.js';
import { getItemPixelTexture, getPixelTexturePack } from './pixel-textures.js';
import { getPropLod, projectedPixels, type PropLod } from './prop-lod.js';
import { createSalvageItemModel, isSalvageItem, type SalvageItemId } from './salvage-item-models.js';

const MAX_FOCUS_DISTANCE = 4.2;
const MAX_FOCUS_DISTANCE_SQ = MAX_FOCUS_DISTANCE * MAX_FOCUS_DISTANCE;
const CLOSE_FOCUS_DISTANCE = 1.8;
const FAR_MIN_DOT = 0.88;
const CLOSE_MIN_DOT = 0.65;
const DROP_FOCUS_CENTER_Y = 0.14;

type SolidDropId = SalvageItemId | 'palm_leaf';
const isSolidDrop = (id: string): id is SolidDropId => isSalvageItem(id) || id === 'palm_leaf';

const ITEM_SLICE_OFFSETS: readonly number[] = [-0.012, -0.004, 0.004, 0.012];
const HIGHLIGHT_FRAME_HALF = 0.258;
const HIGHLIGHT_BAR_THICKNESS = 0.044;
const HIGHLIGHT_OUTER_SIZE = HIGHLIGHT_FRAME_HALF * 2 + HIGHLIGHT_BAR_THICKNESS;
const HIGHLIGHT_INNER_SPAN = HIGHLIGHT_OUTER_SIZE - HIGHLIGHT_BAR_THICKNESS * 2;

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
  private readonly salvageModels = new Map<SolidDropId, ReturnType<typeof createSalvageItemModel>>();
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

  private readonly highlightBarHGeo = new THREE.PlaneGeometry(
    HIGHLIGHT_OUTER_SIZE,
    HIGHLIGHT_BAR_THICKNESS,
  );
  private readonly highlightBarVGeo = new THREE.PlaneGeometry(
    HIGHLIGHT_BAR_THICKNESS,
    HIGHLIGHT_INNER_SPAN,
  );
  private readonly highlightMaterial = new THREE.MeshBasicMaterial({
    color: 0xf4cd6a,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  private readonly highlightFrame = new THREE.Group();

  private readonly camPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private readonly dropWorldPos = new THREE.Vector3();
  private readonly toDrop = new THREE.Vector3();
  private readonly ringTargetPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();

  private lastElapsedSec = -1;
  private lastRingDropId: string | null = null;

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

    this.highlightFrame.name = 'drift-drop-highlight-frame';
    this.highlightFrame.visible = false;
    this.addHighlightBar(this.highlightBarHGeo, 0, HIGHLIGHT_FRAME_HALF);
    this.addHighlightBar(this.highlightBarHGeo, 0, -HIGHLIGHT_FRAME_HALF);
    this.addHighlightBar(this.highlightBarVGeo, -HIGHLIGHT_FRAME_HALF, 0);
    this.addHighlightBar(this.highlightBarVGeo, HIGHLIGHT_FRAME_HALF, 0);
    this.scene.add(this.highlightFrame);
  }

  private addHighlightBar(geometry: THREE.BufferGeometry, x: number, z: number): void {
    const bar = new THREE.Mesh(geometry, this.highlightMaterial);
    bar.rotation.x = -Math.PI * 0.5;
    bar.position.set(x, 0, z);
    bar.renderOrder = 2;
    this.highlightFrame.add(bar);
  }

  public syncDrops(drops: WorldDropData[]): void {
    const activeIds = new Set<string>();

    for (let i = 0; i < drops.length; i += 1) {
      const drop = drops[i];
      if (!drop) continue;
      activeIds.add(drop.id);

      const existing = this.entries.get(drop.id);
      if (existing && existing.data.itemId === drop.itemId) {
        const targetParent = drop.onRaft ? this.raftMountGroup : this.scene;
        if (existing.group.parent !== targetParent) {
          targetParent.add(existing.group);
        }
        const scale = getStackScale(drop.count);
        existing.group.scale.setScalar(scale);
        existing.needsSnap ||= existing.data.phase !== drop.phase;
        existing.data = drop;
        continue;
      }

      if (existing) {
        existing.group.parent?.remove(existing.group);
        this.entries.delete(drop.id);
      }

      const group = this.createDropGroup(drop);
      group.scale.setScalar(getStackScale(drop.count));
      group.position.set(drop.x, drop.y, drop.z);
      const targetParent = drop.onRaft ? this.raftMountGroup : this.scene;
      targetParent.add(group);
      const body = getItemWaterBody(drop.itemId);
      const surfaces: WetSurface[] = [];
      for (const child of group.children) {
        if (!(child instanceof THREE.Mesh)) continue;
        const original = child.material as DropMaterial;
        const kind = Array.isArray(original) ? body.material : (original.userData['waterMaterial'] as WaterImpactMaterial | undefined) ?? body.material;
        surfaces.push({ mesh: child, original, kind });
      }
      const solid = isSolidDrop(drop.itemId) ? this.salvageModels.get(drop.itemId) : undefined;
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
          ? getFloatingCenterOffset(body, halfHeight) - getFloatingCenterOffset(body, WORLD_DROP_HALF_HEIGHT) : 0,
        surfaces, wetness: this.isWet(drop) ? 1 : 0, wetStage: 0, halfHeight, needsSnap: true, lod: 'near',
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
        if (!entry.data.phase && !isSolidDrop(entry.data.itemId)) this.dropWorldPos.y += DROP_FOCUS_CENTER_Y;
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

    if (!focusedEntry) {
      this.highlightFrame.visible = false;
      this.lastRingDropId = null;
      return null;
    }

    const targetParent = focusedEntry.data.onRaft ? this.raftMountGroup : this.scene;
    const parentSwitched = this.highlightFrame.parent !== targetParent;
    if (parentSwitched) {
      targetParent.add(this.highlightFrame);
    }

    if (focusedEntry.data.phase) {
      this.ringTargetPos.copy(focusedEntry.group.position);
      this.ringTargetPos.y -= focusedEntry.halfHeight * focusedEntry.group.scale.y;
      this.ringTargetPos.y += 0.018;
    } else if (focusedEntry.data.onRaft) {
      this.ringTargetPos.set(
        focusedEntry.data.x,
        focusedEntry.data.y + 0.018,
        focusedEntry.data.z,
      );
    } else {
      const { x, z } = focusedEntry.group.position;
      const waveY = sampleSurface?.(x, z) ?? getWaveHeight(x, z, waveTime, waveScale);
      this.ringTargetPos.set(x, focusedEntry.floats ? waveY + 0.028 : Math.min(GAME_CONFIG.SEA_LEVEL, focusedEntry.data.y), z);
    }

    if (!this.highlightFrame.visible || parentSwitched || this.lastRingDropId === null) {
      this.highlightFrame.position.copy(this.ringTargetPos);
    } else {
      const lerpAlpha = 1 - Math.exp(-18 * dtSec);
      this.highlightFrame.position.lerp(this.ringTargetPos, lerpAlpha);
    }

    const pulse = 1 + Math.sin(elapsedSec * 5.2) * 0.08;
    this.highlightFrame.scale.set(pulse, 1, pulse);
    this.highlightMaterial.opacity = 0.74 + Math.sin(elapsedSec * 5.2) * 0.16;
    this.highlightFrame.visible = true;
    this.lastRingDropId = focusedEntry.data.id;

    return focusedEntry.data;
  }

  private updateLod(entry: DropEntry, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    const { group, surfaces } = entry;
    this.dropWorldPos.copy(group.position);
    if (entry.data.onRaft) this.dropWorldPos.applyMatrix4(this.raftMountGroup.matrixWorld);
    const distance = this.dropWorldPos.distanceTo(this.camPos);
    const size = Math.max(.24, entry.halfHeight * 2) * group.scale.y;
    const lod = distance <= MAX_FOCUS_DISTANCE ? 'near'
      : getPropLod(projectedPixels(size, distance, camera.fov, viewportHeight), entry.lod);
    const layered = surfaces.length === ITEM_SLICE_OFFSETS.length;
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
      this.targetPos.y += entry.halfHeight * group.scale.y - WORLD_DROP_HALF_HEIGHT;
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
      group.rotation.set(Math.sin(waveTime + entry.phaseOffset) * .08, entry.phaseOffset,
        Math.cos(waveTime + entry.phaseOffset) * .08, 'YXZ');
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

  private createDropGroup(drop: WorldDropData): THREE.Group {
    const group = new THREE.Group();
    group.name = `drop-${drop.itemId}`;

    if (isSolidDrop(drop.itemId)) {
      let model = this.salvageModels.get(drop.itemId);
      if (!model) {
        model = drop.itemId === 'palm_leaf' ? createPlantFiberModel()
          : createSalvageItemModel(drop.itemId, getPixelTexturePack().raftDeckWood, 'drop', true);
        this.salvageModels.set(drop.itemId, model);
      }
      return model.group.clone();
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
    for (const model of this.salvageModels.values()) model.dispose();
    this.salvageModels.clear();

    this.highlightFrame.parent?.remove(this.highlightFrame);
    this.lastRingDropId = null;

    this.blockCubeGeo.dispose();
    this.foundationSlabGeo.dispose();
    this.pillarBlockGeo.dispose();
    this.itemPlaneGeo.dispose();
    this.highlightBarHGeo.dispose();
    this.highlightBarVGeo.dispose();

    this.crateMaterial.dispose();
    this.plankBlockMaterial.dispose();
    this.logBarkMaterial.dispose();
    this.highlightMaterial.dispose();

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
