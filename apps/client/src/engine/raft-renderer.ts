import * as THREE from 'three';
import {
  BLOCK_REGISTRY,
  GAME_CONFIG,
  getRaftBlockDimensions,
  getConstructBuoyancy,
  getRaftWaveTransform,
  isRaftFoundation,
  RAFT_DECK_TOP_Y,
  type BlockData,
  type ConstructData,
  type RaftWaveTransform,
  type SeaState,
} from '@drift/shared';
import { getPixelTexturePack } from './pixel-textures.js';
import { appendBoxWaterline, type WaterlineProbe } from './waterline-probes.js';

export { RAFT_DECK_TOP_Y };

const TILE_SIZE = GAME_CONFIG.BLOCK_SIZE;
const MAX_TILE_CAPACITY = 256;
const PLANKS_PER_TILE = 4;
const BEAMS_PER_TILE = 2;
const ROPES_PER_TILE = 4;

const PLANK_X_OFFSETS: readonly number[] = [-0.54, -0.18, 0.18, 0.54];
const BEAM_Z_OFFSETS: readonly number[] = [-0.46, 0.46];
const ROPE_CORNERS: readonly [number, number][] = [
  [-0.54, -0.46],
  [0.54, -0.46],
  [-0.54, 0.46],
  [0.54, 0.46],
];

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
  if (parts.length !== 3) return null;
  const gx = Number(parts[0]);
  const gy = Number(parts[1]);
  const gz = Number(parts[2]);
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || !Number.isFinite(gz)) return null;
  return [gx, gy, gz];
}

function hashGrid(gx: number, gy: number, gz: number, salt: number): number {
  const n = Math.sin(gx * 127.1 + gy * 311.7 + gz * 74.7 + salt * 19.19) * 43758.5453;
  return n - Math.floor(n);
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

  private readonly plankGeometry = new THREE.BoxGeometry(0.32, 0.125, TILE_SIZE - 0.04);
  private readonly plankMesh: THREE.InstancedMesh;

  private readonly beamGeometry = new THREE.BoxGeometry(TILE_SIZE - 0.06, 0.085, 0.15);
  private readonly beamMesh: THREE.InstancedMesh;

  private readonly ropeGeometry = new THREE.BoxGeometry(0.145, 0.165, 0.18);
  private readonly ropeMaterial: THREE.MeshStandardMaterial;
  private readonly ropeMesh: THREE.InstancedMesh;

  private waterline: WaterlineProbe[] = [];
  private readonly extrasGroup = new THREE.Group();
  private readonly extraGeometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];

  private readonly dummy = new THREE.Object3D();
  private readonly tilePivot = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  private readonly floorTiles: LocalTilePosition[] = [];
  private readonly boundsCenter = new THREE.Vector3(TILE_SIZE * 0.5, 0, TILE_SIZE * 0.5);
  private boundingRadius = TILE_SIZE * 1.2;

  private originX = 0;
  private originZ = 0;
  private constructYaw = 0;
  private visualDraftY = 0;
  private currentConstruct: ConstructData | null = null;
  private readonly currentWaveTransform: RaftWaveTransform = { y: 0, pitch: 0, roll: 0 };

  public constructor() {
    this.group.name = 'drift-raft';
    this.playerMountGroup.name = 'drift-raft-players';
    this.extrasGroup.name = 'drift-raft-extras';

    const pack = getPixelTexturePack();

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
      this.beamMesh,
      this.plankMesh,
      this.ropeMesh,
      this.extrasGroup,
      this.playerMountGroup,
    );
  }

  public setConstruct(construct: ConstructData): void {
    this.currentConstruct = construct;
    this.visualDraftY = getConstructBuoyancy(construct).visualY;
    this.originX = construct.origin.x;
    this.originZ = construct.origin.z;
    this.constructYaw = construct.yaw;

    this.floorTiles.length = 0;
    this.waterline = [];
    const foundations = new Set<string>();
    for (const [key, block] of Object.entries(construct.blocks)) {
      if (isRaftFoundation(block.typeId)) foundations.add(key);
    }
    this.clearExtras();

    let tileCount = 0;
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
      const localX = gx * TILE_SIZE;
      const localY = gy * TILE_SIZE;
      const localZ = gz * TILE_SIZE;

      minX = Math.min(minX, localX - TILE_SIZE * 0.5);
      maxX = Math.max(maxX, localX + TILE_SIZE * 0.5);
      minZ = Math.min(minZ, localZ - TILE_SIZE * 0.5);
      maxZ = Math.max(maxZ, localZ + TILE_SIZE * 0.5);

      if (isRaftFoundation(block.typeId) && tileCount < MAX_TILE_CAPACITY) {
        this.appendFoundationTile(tileCount, gx, gy, gz, localX, localY, localZ, block, foundations);
        this.floorTiles.push({ x: localX, y: localY + RAFT_DECK_TOP_Y, z: localZ });
        tileCount += 1;
      } else {
        this.appendExtraBlock(localX, localY, localZ, block);
      }
    }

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
      this.boundingRadius = Math.max(TILE_SIZE, Math.hypot(maxX - minX, maxZ - minZ) * 0.5);
    } else {
      this.boundsCenter.set(0, 0.25, 0);
      this.boundingRadius = TILE_SIZE;
    }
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
    this.tilePivot.position.set(localX, localY, localZ);
    this.tilePivot.rotation.set(0, block.rotation * (Math.PI * 0.5), 0);
    this.tilePivot.scale.set(1, 1, 1);
    this.tilePivot.updateMatrix();
    const cos = Math.cos(this.tilePivot.rotation.y);
    const sin = Math.sin(this.tilePivot.rotation.y);
    const exposed = (axis: 'x' | 'z', sign: number) => {
      const dx = Math.round(sign * (axis === 'x' ? cos : sin));
      const dz = Math.round(sign * (axis === 'x' ? -sin : cos));
      return !foundations.has(`${gx + dx},${gy},${gz + dz}`);
    };

    for (let p = 0; p < PLANKS_PER_TILE; p += 1) {
      const idx = tileIndex * PLANKS_PER_TILE + p;
      const offsetX = PLANK_X_OFFSETS[p] ?? 0;
      const jitterLen = 0.96 + hashGrid(gx, gy, gz, p + 1) * 0.07;
      const jitterY = (hashGrid(gx, gy, gz, p + 11) - 0.5) * 0.012;
      const jitterPitch = (hashGrid(gx, gy, gz, p + 23) - 0.5) * 0.016;

      this.dummy.position.set(offsetX, 0.045 + jitterY, 0);
      this.dummy.rotation.set(jitterPitch, 0, 0);
      this.dummy.scale.set(1, 1, jitterLen);
      this.dummy.updateMatrix();
      this.dummy.matrix.premultiply(this.tilePivot.matrix);
      this.plankMesh.setMatrixAt(idx, this.dummy.matrix);
      appendBoxWaterline(this.waterline, this.plankGeometry, this.dummy.matrix, (axis, sign) => {
        if (axis === 'x' && p !== (sign > 0 ? PLANKS_PER_TILE - 1 : 0)) return false;
        return exposed(axis, sign);
      });

      const paletteIdx = Math.floor(hashGrid(gx, gy, gz, p + 37) * PLANK_TINT_PALETTE.length);
      this.plankMesh.setColorAt(
        idx,
        this.tmpColor.setHex(PLANK_TINT_PALETTE[paletteIdx % PLANK_TINT_PALETTE.length] ?? 0xffffff),
      );
    }

    for (let b = 0; b < BEAMS_PER_TILE; b += 1) {
      const idx = tileIndex * BEAMS_PER_TILE + b;
      this.dummy.position.set(0, -0.04, BEAM_Z_OFFSETS[b] ?? 0);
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
      this.dummy.position.set(corner[0], 0.015, corner[1]);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.dummy.matrix.premultiply(this.tilePivot.matrix);
      this.ropeMesh.setMatrixAt(idx, this.dummy.matrix);
    }


  }

  private appendExtraBlock(localX: number, localY: number, localZ: number, block: BlockData): void {
    const def = BLOCK_REGISTRY[block.typeId];
    const pack = getPixelTexturePack();
    const { width, bottom, top } = getRaftBlockDimensions(block.typeId);
    const height = top - bottom;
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
    mesh.rotation.y = block.rotation * (Math.PI * 0.5);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.extraGeometries.push(geometry);
    this.extraMaterials.push(material);
    this.extrasGroup.add(mesh);
  }

  private clearExtras(): void {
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

  public getCurrentWaveTransform(): RaftWaveTransform {
    return this.currentWaveTransform;
  }

  public update(elapsedSec: number, sea?: SeaState): void {
    const span = Math.max(1.25, Math.min(6, this.boundingRadius * 0.58));
    const wave = getRaftWaveTransform(this.originX, this.originZ, elapsedSec, span, sea, this.constructYaw);
    this.currentWaveTransform.y = wave.y + this.visualDraftY;
    this.currentWaveTransform.pitch = wave.pitch;
    this.currentWaveTransform.roll = wave.roll;
    this.group.position.set(this.originX, (this.currentConstruct?.origin.y ?? 0) + this.currentWaveTransform.y, this.originZ);
    this.group.rotation.set(wave.pitch, this.constructYaw, wave.roll, 'YXZ');
  }

  public dispose(): void {
    this.clearExtras();
    this.plankGeometry.dispose();
    (this.plankMesh.material as THREE.Material).dispose();
    this.beamGeometry.dispose();
    (this.beamMesh.material as THREE.Material).dispose();
    this.ropeGeometry.dispose();
    this.ropeMaterial.dispose();
  }
}
