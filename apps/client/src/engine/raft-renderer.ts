import { createSurvivalModel } from './survival-models.js';
import { isStation } from '@drift/shared';
import * as THREE from 'three';
import {
  BLOCK_REGISTRY,
  OLD_WOOD_DECK,
  type GraphicsQuality,
  furnitureWorld, mountedFurniture, getRaftBlockDimensions, getConstructGridSize, getRaftBlockGridOffsetY,
  getConstructBuoyancy,
  getRaftWaveTransform,
  isRaftFoundation,
  getRaftBuildEntry, getRaftConstructionPose,
  pontoonMask,
  RAFT_DECK_TOP_Y,
  type BlockData,
  type ConstructData,
  type RaftWaveTransform,
  type RaftMotion,
  type SeaState,
} from '@drift/shared';
import { getPixelTexturePack } from './pixel-textures.js';
import { RaftBuildPreview, type RaftBuildPreviewModel } from './raft-build-preview.js';
import { constructionGeometryKey, RaftConstructionModels } from './raft-construction-geometry.js';
import { RaftFlag } from './raft-flag.js';
import { RaftPontoons } from './raft-pontoons.js';
import { BEAM_Y, BEAM_Z_OFFSETS, hashDeckGrid, makeDeckBeam, makeDeckPlank, makeDeckRope,
  MODEL_TILE, PLANK_X_OFFSETS, ROPE_CORNERS, ROPE_Y, setDeckPlankPose } from './raft-deck-geometry.js';
import { appendOldDeckWaterline, makeOldDeckWoodTexture, makeOldWoodDeck } from './old-wood-deck.js';
import { appendBoxWaterline, type WaterlineProbe } from './waterline-probes.js';

export { RAFT_DECK_TOP_Y };

const MAX_TILE_CAPACITY = 256;
const PLANKS_PER_TILE = PLANK_X_OFFSETS.length;
const BEAMS_PER_TILE = BEAM_Z_OFFSETS.length;
const ROPES_PER_TILE = ROPE_CORNERS.length;

// 保留清晰像素木纹对比度的轻微明度抖动
const PLANK_TINT_PALETTE: readonly number[] = [0xffffff, 0xf5eee7, 0xeadfd4];
const BEAM_TINT_PALETTE: readonly number[] = [0xd0c3b4, 0xc5b8a8];

export interface LocalTilePosition {
  x: number;
  y: number;
  z: number;
}

function parseGridKey(key: string): [number, number, number] | null {
  const parts = key.split(',');
  if (parts.length < 3) return null;
  const gx = Number(parts[0]);
  const gy = Number(parts[1]);
  const gz = Number(parts[2]);
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || !Number.isFinite(gz)) return null;
  return [gx, gy, gz];
}

function createWoodInstancedMesh(
  geometry: THREE.BufferGeometry,
  map: THREE.Texture,
  roughness: number,
  maxCount: number,
  initialColorHex: number,
): THREE.InstancedMesh {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    roughness,
    metalness: 0.02,
    flatShading: true,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, maxCount);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.setColorAt(0, new THREE.Color(initialColorHex));
  mesh.count = 0;
  return mesh;
}

export class RaftRenderer {
  public readonly group = new THREE.Group();
  public readonly playerMountGroup = new THREE.Group();

  private readonly oldDeckGeometry = makeOldWoodDeck();
  private readonly oldDeckTexture = makeOldDeckWoodTexture();
  private readonly oldDeckMesh: THREE.InstancedMesh;
  private readonly plankGeometry = makeDeckPlank();
  private readonly plankMesh: THREE.InstancedMesh;

  private readonly beamGeometry = makeDeckBeam();
  private readonly beamMesh: THREE.InstancedMesh;

  private readonly ropeGeometry = makeDeckRope();
  private readonly ropeMaterial: THREE.MeshStandardMaterial;
  private readonly ropeMesh: THREE.InstancedMesh;

  private readonly constructionModels = new RaftConstructionModels();
  private readonly buildPreview = new RaftBuildPreview(this.constructionModels);
  private readonly pontoons = new RaftPontoons(this.group);
  private readonly flag: RaftFlag;
  private gridSize: number = MODEL_TILE;
  private riderCount = 0;
  private waterline: WaterlineProbe[] = [];
  private readonly stationModels: ReturnType<typeof createSurvivalModel>[] = [];
  private readonly extrasGroup = new THREE.Group();
  private readonly extraGeometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tilePivot = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly solidBounds: THREE.Box3[] = [];
  private readonly cameraRay = new THREE.Ray();
  private readonly occlusionHit = new THREE.Vector3();
  private readonly localCamera = new THREE.Vector3();

  private readonly floorTiles: LocalTilePosition[] = [];
  private readonly boundsCenter = new THREE.Vector3(MODEL_TILE * 0.5, 0, MODEL_TILE * 0.5);
  private boundingRadius = MODEL_TILE * 1.2;

  private originX = 0;
  private originZ = 0;
  private constructYaw = 0;
  private motion: RaftMotion | null = null;
  private targetDraftY = 0;
  private visualDraftY = 0;
  private currentConstruct: ConstructData | null = null;
  private readonly currentWaveTransform: RaftWaveTransform = { y: 0, pitch: 0, roll: 0 };

  public constructor() {
    this.group.name = 'drift-raft';
    this.playerMountGroup.name = 'drift-raft-players';
    this.extrasGroup.name = 'drift-raft-extras';

    const pack = getPixelTexturePack();
    this.flag = new RaftFlag(pack.raftDeckWood);

    this.oldDeckMesh = new THREE.InstancedMesh(this.oldDeckGeometry,
      new THREE.MeshStandardMaterial({ map: this.oldDeckTexture, vertexColors: true, roughness: .95 }), MAX_TILE_CAPACITY);
    this.oldDeckMesh.name = 'old-wood-deck';
    this.oldDeckMesh.castShadow = this.oldDeckMesh.receiveShadow = true;
    this.oldDeckMesh.frustumCulled = false;
    this.oldDeckMesh.count = 0;

    this.plankMesh = createWoodInstancedMesh(
      this.plankGeometry,
      pack.raftDeckWood,
      0.84,
      MAX_TILE_CAPACITY * PLANKS_PER_TILE,
      PLANK_TINT_PALETTE[0] ?? 0xffffff,
    );
    this.beamMesh = createWoodInstancedMesh(
      this.beamGeometry,
      pack.raftDeckWood,
      0.9,
      MAX_TILE_CAPACITY * BEAMS_PER_TILE,
      BEAM_TINT_PALETTE[0] ?? 0xffffff,
    );
    this.ropeMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: pack.rope,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
    });
    this.ropeMesh = new THREE.InstancedMesh(
      this.ropeGeometry,
      this.ropeMaterial,
      MAX_TILE_CAPACITY * ROPES_PER_TILE,
    );
    this.ropeMesh.castShadow = true;
    this.ropeMesh.receiveShadow = true;
    this.ropeMesh.frustumCulled = false;
    this.ropeMesh.count = 0;


    this.group.add(
      this.buildPreview.group,
      this.beamMesh,
      this.plankMesh,
      this.oldDeckMesh,
      this.ropeMesh,
      this.flag.group,
      this.extrasGroup,
      this.playerMountGroup,
    );
  }

  public setConstruct(construct: ConstructData): void {
    this.gridSize = getConstructGridSize(construct);
    this.targetDraftY = getConstructBuoyancy(construct, this.riderCount).visualY;
    if (!this.currentConstruct || this.currentConstruct.id !== construct.id) this.visualDraftY = this.targetDraftY;
    this.currentConstruct = construct;
    this.flag.sync(construct);
    this.pontoons.sync(construct);
    this.originX = construct.origin.x;
    this.originZ = construct.origin.z;
    this.constructYaw = construct.yaw;

    this.floorTiles.length = 0;
    this.solidBounds.length = 0;
    this.waterline = [];
    const foundations = new Set<string>();
    const builds = new Map<string, { mesh: THREE.InstancedMesh; count: number }>();
    const capacities = new Map<string, number>();
    const catalogEntry = (typeId: string) => typeId !== OLD_WOOD_DECK && typeId !== 'foundation' && typeId !== 'wood_foundation' ? getRaftBuildEntry(typeId) : undefined;
    for (const [key, block] of Object.entries(construct.blocks)) {
      if (isRaftFoundation(block.typeId)) foundations.add(key);
      const entry = catalogEntry(block.typeId);
      if (entry) {
        const signature = constructionGeometryKey(entry, block.meta);
        capacities.set(signature, (capacities.get(signature) ?? 0) + 1);
      }
    }
    this.clearExtras();

    let tileCount = 0, oldDeckCount = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    const entries = Object.entries(construct.blocks);
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (!entry) continue;
      const [key, block] = entry;
      const coords = parseGridKey(key);
      if (!coords) continue;

      const [gx, gy, gz] = coords;
      const build = catalogEntry(block.typeId);
      if (build) {
        const pose = getRaftConstructionPose(key, block, this.gridSize);
        if (!pose) continue;
        const signature = constructionGeometryKey(build, block.meta);
        let batch = builds.get(signature);
        if (!batch) {
          const geometry = this.constructionModels.geometry(build, block.meta);
          const material = this.constructionModels.material(build);
          const mesh = new THREE.InstancedMesh(geometry, material, capacities.get(signature)!);
          mesh.name = 'construction-' + build.id;
          mesh.castShadow = mesh.receiveShadow = true;
          this.extrasGroup.add(mesh);
          batch = { mesh, count: 0 };
          builds.set(signature, batch);
        }
        this.dummy.position.set(pose.x,pose.y,pose.z);
        this.dummy.rotation.set(0,pose.rotation * Math.PI / 2,0);
        this.dummy.scale.setScalar(this.gridSize);
        this.dummy.updateMatrix();
        batch.mesh.setMatrixAt(batch.count++,this.dummy.matrix);
        const bounds = batch.mesh.geometry.boundingBox!.clone().applyMatrix4(this.dummy.matrix);
        if (build.category !== 'access' && build.shape !== 'window' && build.shape !== 'half-window' && block.meta?.open !== true) {
          this.solidBounds.push(bounds);
        }
        minX = Math.min(minX,bounds.min.x); maxX = Math.max(maxX,bounds.max.x);
        minZ = Math.min(minZ,bounds.min.z); maxZ = Math.max(maxZ,bounds.max.z);
        if (build.category === 'foundation' && !build.shape.includes('platform')) {
          this.floorTiles.push({ x: pose.x, y: pose.y, z: pose.z });
        }
        continue;
      }
      const furniture = mountedFurniture(key,block,this.gridSize);
      const localX = furniture?.x ?? gx * this.gridSize;
      const localY = furniture ? furniture.y - RAFT_DECK_TOP_Y : getRaftBlockGridOffsetY(gy, this.gridSize, block);
      const localZ = furniture?.z ?? gz * this.gridSize;
      const { width, bottom, top } = getRaftBlockDimensions(block.typeId, this.gridSize);
      const half = width * .5;
      if (furniture) {
        const bounds = new THREE.Box3();
        for (const a of [-1,1]) for (const b of [-1,1]) {
          const [x,z] = furnitureWorld(furniture,a*furniture.halfX,b*furniture.halfZ);
          bounds.expandByPoint(new THREE.Vector3(x,furniture.y,z));
          bounds.expandByPoint(new THREE.Vector3(x,furniture.top,z));
        }
        this.solidBounds.push(bounds);
      } else this.solidBounds.push(new THREE.Box3(
        new THREE.Vector3(localX - half, localY + bottom, localZ - half),
        new THREE.Vector3(localX + half, localY + top, localZ + half),
      ));

      minX = Math.min(minX, localX - this.gridSize * 0.5);
      maxX = Math.max(maxX, localX + this.gridSize * 0.5);
      minZ = Math.min(minZ, localZ - this.gridSize * 0.5);
      maxZ = Math.max(maxZ, localZ + this.gridSize * 0.5);

      if (isRaftFoundation(block.typeId) && tileCount + oldDeckCount < MAX_TILE_CAPACITY) {
        if (block.typeId === OLD_WOOD_DECK) {
          this.setTilePivot(localX, localY, localZ, block.rotation);
          this.oldDeckMesh.setMatrixAt(oldDeckCount++, this.tilePivot.matrix);
          appendOldDeckWaterline(this.waterline, this.tilePivot.matrix);
        } else {
          this.appendFoundationTile(tileCount++, gx, gy, gz, localX, localY, localZ, block, foundations);
        }
        this.floorTiles.push({ x: localX, y: localY + RAFT_DECK_TOP_Y, z: localZ });
      } else {
        this.appendExtraBlock(localX, localY, localZ, block, furniture?.angle);
      }
    }

    this.appendReinforcements(entries);
    for (const { mesh, count } of builds.values()) { mesh.count = count; mesh.instanceMatrix.needsUpdate = true; }
    this.oldDeckMesh.count = oldDeckCount;
    this.oldDeckMesh.instanceMatrix.needsUpdate = true;
    this.plankMesh.count = tileCount * PLANKS_PER_TILE;
    this.beamMesh.count = tileCount * BEAMS_PER_TILE;
    this.ropeMesh.count = tileCount * ROPES_PER_TILE;

    this.plankMesh.instanceMatrix.needsUpdate = true;
    if (this.plankMesh.instanceColor) this.plankMesh.instanceColor.needsUpdate = true;
    this.beamMesh.instanceMatrix.needsUpdate = true;
    if (this.beamMesh.instanceColor) this.beamMesh.instanceColor.needsUpdate = true;
    this.ropeMesh.instanceMatrix.needsUpdate = true;

    if (Number.isFinite(minX) && Number.isFinite(maxX)) {
      this.boundsCenter.set((minX + maxX) * 0.5, 0.25, (minZ + maxZ) * 0.5);
      this.boundingRadius = Math.max(this.gridSize, Math.hypot(maxX - minX, maxZ - minZ) * 0.5);
    } else {
      this.boundsCenter.set(0, 0.25, 0);
      this.boundingRadius = this.gridSize;
    }
  }

  private appendReinforcements(entries: [string, BlockData][]) {
    const batches = new Map<THREE.BufferGeometry, ReturnType<typeof getRaftConstructionPose>[]>();
    for (const [key, block] of entries) {
      if (block.meta?.reinforced !== true || !isRaftFoundation(block.typeId)) continue;
      const build = getRaftBuildEntry(block.typeId);
      const pose = getRaftConstructionPose(key, block, this.gridSize);
      if (!build || !pose) continue;
      const geometry = this.constructionModels.reinforcement(build, block.meta);
      const batch = batches.get(geometry);
      if (batch) batch.push(pose);
      else batches.set(geometry, [pose]);
    }
    for (const [geometry, poses] of batches) {
      const mesh = new THREE.InstancedMesh(geometry, this.constructionModels.reinforcementMaterial, poses.length);
      mesh.name = 'construction-reinforcement';
      mesh.castShadow = mesh.receiveShadow = true;
      for (let i = 0; i < poses.length; i++) {
        const { x,y,z,rotation } = poses[i]!;
        this.dummy.position.set(x,y,z);
        this.dummy.rotation.set(0,rotation * Math.PI / 2,0);
        this.dummy.scale.setScalar(this.gridSize);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i,this.dummy.matrix);
      }
      this.extrasGroup.add(mesh);
    }
  }

  private setTilePivot(x: number, y: number, z: number, rotation: BlockData['rotation']) {
    this.tilePivot.position.set(x, y, z);
    this.tilePivot.rotation.set(0, rotation * (Math.PI * .5), 0);
    const ratio = this.gridSize / MODEL_TILE;
    this.tilePivot.scale.set(ratio, 1, ratio);
    this.tilePivot.updateMatrix();
  }

  private appendFoundationTile(
    tileIndex: number,
    gx: number,
    gy: number,
    gz: number,
    localX: number,
    localY: number,
    localZ: number,
    block: BlockData,
    foundations: ReadonlySet<string>,
  ): void {
    this.setTilePivot(localX, localY, localZ, block.rotation);
    const cos = Math.cos(this.tilePivot.rotation.y);
    const sin = Math.sin(this.tilePivot.rotation.y);
    const exposed = (axis: 'x' | 'z', sign: number) => {
      const dx = Math.round(sign * (axis === 'x' ? cos : sin));
      const dz = Math.round(sign * (axis === 'x' ? -sin : cos));
      return !foundations.has(`${gx + dx},${gy},${gz + dz}`);
    };

    for (let p = 0; p < PLANKS_PER_TILE; p += 1) {
      const idx = tileIndex * PLANKS_PER_TILE + p;
      setDeckPlankPose(this.dummy, gx, gy, gz, p);
      this.dummy.updateMatrix();
      this.dummy.matrix.premultiply(this.tilePivot.matrix);
      this.plankMesh.setMatrixAt(idx, this.dummy.matrix);
      appendBoxWaterline(this.waterline, this.plankGeometry, this.dummy.matrix, (axis, sign) => {
        if (axis === 'x' && p !== (sign > 0 ? PLANKS_PER_TILE - 1 : 0)) return false;
        return exposed(axis, sign);
      });

      const paletteIdx = Math.floor(hashDeckGrid(gx, gy, gz, p + 37) * PLANK_TINT_PALETTE.length);
      this.plankMesh.setColorAt(
        idx,
        this.tmpColor.setHex(PLANK_TINT_PALETTE[paletteIdx % PLANK_TINT_PALETTE.length] ?? 0xffffff),
      );
    }

    for (let b = 0; b < BEAMS_PER_TILE; b += 1) {
      const idx = tileIndex * BEAMS_PER_TILE + b;
      this.dummy.position.set(0, BEAM_Y, BEAM_Z_OFFSETS[b] ?? 0);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.dummy.matrix.premultiply(this.tilePivot.matrix);
      this.beamMesh.setMatrixAt(idx, this.dummy.matrix);
      appendBoxWaterline(this.waterline, this.beamGeometry, this.dummy.matrix, (axis, sign) => {
        if (axis === 'z' && b !== (sign > 0 ? BEAMS_PER_TILE - 1 : 0)) return false;
        return exposed(axis, sign);
      });
      this.beamMesh.setColorAt(
        idx,
        this.tmpColor.setHex(BEAM_TINT_PALETTE[b % BEAM_TINT_PALETTE.length] ?? 0xffffff),
      );
    }

    for (let r = 0; r < ROPES_PER_TILE; r += 1) {
      const idx = tileIndex * ROPES_PER_TILE + r;
      const corner = ROPE_CORNERS[r] ?? [0, 0];
      this.dummy.position.set(corner[0], ROPE_Y, corner[1]);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.dummy.matrix.premultiply(this.tilePivot.matrix);
      this.ropeMesh.setMatrixAt(idx, this.dummy.matrix);
    }


  }

  private appendExtraBlock(localX: number, localY: number, localZ: number, block: BlockData, angle = block.rotation * Math.PI / 2): void {
    const def = BLOCK_REGISTRY[block.typeId];
    const pack = getPixelTexturePack();
    const { width, bottom, top } = getRaftBlockDimensions(block.typeId, this.gridSize);
    const height = top - bottom;
    if (isStation(block.typeId)) {
      const model = createSurvivalModel(block.typeId, block, pack.raftDeckWood);
      model.group.scale.setScalar(this.gridSize);
      model.group.position.set(localX, localY + bottom, localZ);
      model.group.rotation.y = angle;
      if (block.meta?.mirrored === true) model.group.scale.x *= -1;
      this.stationModels.push(model);
      this.extrasGroup.add(model.group);
      return;
    }
    const isPillar = block.typeId === 'pillar';
    const isCrate = block.typeId === 'crate';

    const geometry = new THREE.BoxGeometry(width, height, width);
    const material = new THREE.MeshStandardMaterial({
      color: isPillar || isCrate ? 0xffffff : (def?.colorHex ?? 0xffffff),
      map: isPillar ? pack.raftDeckWood : pack.crate,
      roughness: isPillar ? 0.86 : 0.78,
      metalness: 0.04,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(localX, localY + bottom + height * 0.5, localZ);
    mesh.rotation.y = angle;
    if (block.meta?.mirrored === true) mesh.scale.x = -1;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.extraGeometries.push(geometry);
    this.extraMaterials.push(material);
    this.extrasGroup.add(mesh);
  }

  private clearExtras(): void {
    for (const model of this.stationModels) model.dispose();
    this.stationModels.length = 0;
    for (const object of this.extrasGroup.children) if (object instanceof THREE.InstancedMesh) object.dispose();
    this.extrasGroup.clear();
    for (let i = 0; i < this.extraGeometries.length; i += 1) this.extraGeometries[i]?.dispose();
    for (let i = 0; i < this.extraMaterials.length; i += 1) this.extraMaterials[i]?.dispose();
    this.extraGeometries.length = 0;
    this.extraMaterials.length = 0;
  }

  public getWaterlineProbes(): readonly WaterlineProbe[] {
    return this.waterline;
  }

  public getFloorTiles(): readonly LocalTilePosition[] {
    return this.floorTiles;
  }

  public getLocalBoundsCenter(target: THREE.Vector3): THREE.Vector3 {
    return target.copy(this.boundsCenter);
  }

  public getBoundingRadius(): number {
    return this.boundingRadius;
  }

  public getCurrentConstruct(): ConstructData | null {
    return this.currentConstruct;
  }

  public setMotion(motion: RaftMotion | null): void {
    this.motion = motion;
    if (motion && this.currentConstruct) {
      this.originX = motion.x;
      this.originZ = motion.z;
      this.currentConstruct = { ...this.currentConstruct, origin: { ...this.currentConstruct.origin, x: motion.x, z: motion.z } };
    }
  }

  public get buildPreviewOverlay(): THREE.Group { return this.buildPreview.group; }

  public setBuildPreview(target: RaftBuildPreviewModel | null): void {
    if (!target) { this.buildPreview.sync(null, this.gridSize); return; }
    const block = this.currentConstruct?.blocks[target.blockKey ?? target.target.key ?? `${target.target.gx},${target.gy},${target.target.gz}`];
    const y = block && target.target.kind !== 'place' ? getRaftBlockGridOffsetY(target.gy, this.gridSize, block) : 0;
    const missing = target.target.kind === 'upgrade' && block ? 3 & ~pontoonMask(block) : 0;
    if (missing) this.buildPreview.setPontoonModel(this.pontoons.modelMeshes);
    this.buildPreview.sync(target, this.gridSize, y, missing, block?.meta);
  }

  public updateBuildPreviewOcclusion(cameraWorldPosition: THREE.Vector3): void {
    if (!this.buildPreview.hasPontoonGuide) return;
    this.buildPreview.setPontoonModel(this.pontoons.modelMeshes);
    this.group.worldToLocal(this.localCamera.copy(cameraWorldPosition));
    const pivot = this.buildPreview.group.position;
    this.buildPreview.setPontoonOcclusion(center => {
      const { direction, origin } = this.cameraRay;
      direction.copy(center).add(pivot).sub(this.localCamera);
      const distance = direction.length();
      if (distance <= 0) return 0;
      direction.divideScalar(distance);
      origin.copy(this.localCamera);
      let layers = 0;
      for (const bounds of this.solidBounds) {
        // Existing solids, unlike the water plane, reduce the ghost one layer at a time.
        if (this.cameraRay.intersectBox(bounds, this.occlusionHit)
            && origin.distanceToSquared(this.occlusionHit) < distance * distance && ++layers === 3) break;
      }
      return layers;
    });
  }

  public setRiderCount(count: number): void {
    if (count === this.riderCount) return;
    this.riderCount = count;
    if (this.currentConstruct) this.targetDraftY = getConstructBuoyancy(this.currentConstruct, count).visualY;
  }

  public getCurrentWaveTransform(): RaftWaveTransform {
    return this.currentWaveTransform;
  }

  public update(elapsedSec: number, sea?: SeaState, dt = 1 / 60, windHeading = 0, windSpeed = 5): void {
    const span = Math.max(1.25, Math.min(6, this.boundingRadius * 0.58));
    const wave = getRaftWaveTransform(this.originX, this.originZ, elapsedSec, span, sea, this.constructYaw);
    this.visualDraftY = THREE.MathUtils.damp(this.visualDraftY, this.targetDraftY, 3.5, dt);
    this.currentWaveTransform.y = wave.y + this.visualDraftY + (this.motion?.heave ?? 0);
    this.currentWaveTransform.pitch = wave.pitch + (this.motion?.pitch ?? 0);
    this.currentWaveTransform.roll = wave.roll + (this.motion?.roll ?? 0);
    this.group.position.set(this.originX, (this.currentConstruct?.origin.y ?? 0) + this.currentWaveTransform.y, this.originZ);
    this.group.rotation.set(this.currentWaveTransform.pitch, this.constructYaw, this.currentWaveTransform.roll, 'YXZ');
    for (const model of this.stationModels) model.tick(elapsedSec);
    if (this.flag.group.visible) this.flag.update(elapsedSec, sea?.chop ?? .2, windHeading + this.constructYaw, windSpeed);
  }

  public getFlagGlowPose(center: THREE.Vector3, axis: THREE.Vector3): boolean {
    return this.group.visible && this.flag.getGlowPose(center, axis);
  }

  public obscuresFlagGlow(start: THREE.Vector3, end: THREE.Vector3): boolean {
    const { origin, direction } = this.cameraRay;
    this.group.worldToLocal(origin.copy(start));
    this.group.worldToLocal(direction.copy(end)).sub(origin);
    const lengthSq = direction.lengthSq();
    if (lengthSq <= 1e-6) return false;
    direction.normalize();
    return this.solidBounds.some(box =>
      this.cameraRay.intersectBox(box, this.occlusionHit) !== null &&
      this.occlusionHit.distanceToSquared(origin) < lengthSq,
    );
  }

  public dispose(): void {
    this.buildPreview.dispose();
    this.constructionModels.dispose();
    this.flag.dispose();
    this.pontoons.dispose();
    this.clearExtras();
    this.oldDeckGeometry.dispose();
    this.oldDeckTexture.dispose();
    (this.oldDeckMesh.material as THREE.Material).dispose();
    this.plankGeometry.dispose();
    (this.plankMesh.material as THREE.Material).dispose();
    this.beamGeometry.dispose();
    (this.beamMesh.material as THREE.Material).dispose();
    this.ropeGeometry.dispose();
    this.ropeMaterial.dispose();
  }
}
