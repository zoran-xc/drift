import { createSurvivalModel } from './survival-models.js';
import * as THREE from 'three';
import { getRaftBlockDimensions, getRaftBuildEntry, getRaftConstructionKey, getRaftConstructionPose, type BlockData, isStation, RAFT_DECK_TOP_Y, isRaftFoundation, OLD_WOOD_DECK, type RaftBuildTarget } from '@drift/shared';
import { BEAM_Y, BEAM_Z_OFFSETS, makeDeckBeam, makeDeckPlank, makeDeckRope,
  MODEL_TILE, PLANK_X_OFFSETS, ROPE_CORNERS, ROPE_Y, setDeckPlankPose } from './raft-deck-geometry.js';
import { makeOldWoodDeck } from './old-wood-deck.js';
import { RaftConstructionModels } from './raft-construction-geometry.js';
import { setPontoonPose } from './raft-pontoons.js';

export type RaftBuildPreviewModel = {
  target: RaftBuildTarget & { key?: string };
  reason: 'position' | 'materials' | null;
  blockId: string;
  gy: number;
  blockKey?: string;
  blockMeta?: BlockData['meta'];
  mirrored?: boolean;
  blockRotation: 0 | 1 | 2 | 3;
};

const OPACITY_BY_LAYERS = [.64, .32, .13, 0] as const;
const GREEN = 0x57d68e;
const RED = 0xf4615e;

function guideMaterial() {
  // Water must not erase the guide; pontoon opacity is resolved against solid raft cells instead.
  return new THREE.MeshBasicMaterial({ transparent: true, opacity: OPACITY_BY_LAYERS[0], depthTest: false, depthWrite: false });
}

/** A colored 3D silhouette in the raft's local space, never a collision body. */
export class RaftBuildPreview {
  public readonly group = new THREE.Group();
  private readonly deck = new THREE.Group();
  private readonly pontoons = new THREE.Group();
  private readonly floats = [new THREE.Group(), new THREE.Group()];
  private readonly floatMaterials = [guideMaterial(), guideMaterial()];
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly plank = makeDeckPlank();
  private readonly beam = makeDeckBeam();
  private readonly rope = makeDeckRope();
  private readonly color = guideMaterial();
  private readonly oldDeck = new THREE.Mesh(makeOldWoodDeck(), this.color);
  private readonly block = new THREE.Mesh(this.box, this.color);
  private readonly construction = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(this.box, this.color);
  private pontoonParts = 0;
  private missingPontoons = 0;

  private readonly ownsModels: boolean;
  private readonly models: RaftConstructionModels;

  public constructor(models?: RaftConstructionModels) {
    this.models = models ?? new RaftConstructionModels();
    this.ownsModels = !models;
    this.construction.name = 'construction-preview';
    this.group.name = 'raft-build-silhouette';
    this.deck.name = 'deck';
    this.pontoons.name = 'missing-pontoons';
    this.group.visible = false;
    for (const x of PLANK_X_OFFSETS) this.piece(this.deck, this.plank, x, 0, 0);
    for (const z of BEAM_Z_OFFSETS) this.piece(this.deck, this.beam, 0, BEAM_Y, z);
    for (const [x, z] of ROPE_CORNERS) this.piece(this.deck, this.rope, x, ROPE_Y, z);
    for (const [side, group] of this.floats.entries()) {
      group.name = side === 0 ? 'left-pontoon' : 'right-pontoon';
      this.pontoons.add(group);
    }
    this.construction.renderOrder = this.oldDeck.renderOrder = this.block.renderOrder = 8;
    this.oldDeck.name = 'old-deck';
    this.group.add(this.deck, this.pontoons, this.block, this.oldDeck, this.construction);
  }

  public setPontoonModel(parts: readonly THREE.InstancedMesh[]): void {
    if (parts.length === this.pontoonParts) return;
    this.pontoonParts = parts.length;
    for (const [side, group] of this.floats.entries()) {
      group.clear();
      for (const part of parts) this.piece(group, part.geometry, 0, 0, 0, this.floatMaterials[side]);
    }
  }

  private piece(parent: THREE.Group, geometry: THREE.BufferGeometry, x: number, y: number, z: number, material = this.color) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 8;
    mesh.position.set(x, y, z);
    parent.add(mesh);
  }

  private stationGuide?: ReturnType<typeof createSurvivalModel>;
  private stationId?: string;
  public sync(next: RaftBuildPreviewModel | null, size: number, offsetY = 0, missingPontoons = 0, existingMeta?: BlockData['meta']): void {
    const pose = next?.target.placement;
    this.group.visible = !!next && (next.reason !== 'position' || !!pose);
    if (!next || !this.group.visible) return;
    const { target, blockId, reason, blockRotation } = next;
    const upgrade = target.kind === 'upgrade';
    this.group.position.set(target.gx * size, offsetY, target.gz * size);
    this.group.rotation.y = upgrade ? 0 : blockRotation * Math.PI / 2;
    if (pose) {
      this.group.position.set(pose.x,pose.y-RAFT_DECK_TOP_Y,pose.z);
      this.group.rotation.y = pose.angle;
    }
    this.group.scale.x = pose && target.mirrored ? -1 : 1;
    const color = reason ? RED : GREEN;
    this.color.color.setHex(color);
    const reinforce = target.kind === 'reinforce';
    const entry = !upgrade && (reinforce || (blockId !== OLD_WOOD_DECK && blockId !== 'foundation' && blockId !== 'wood_foundation')) ? getRaftBuildEntry(blockId) : undefined;
    this.construction.visible = Boolean(entry);
    if (entry) {
      const meta = { ...existingMeta, ...next.blockMeta, mirrored: next.mirrored ?? target.mirrored ?? next.blockMeta?.mirrored ?? existingMeta?.mirrored };
      const key = next.blockKey ?? target.key ?? getRaftConstructionKey(entry,target.gx,next.gy,target.gz,blockRotation);
      const pose = getRaftConstructionPose(key, { typeId: blockId, rotation: blockRotation, hp: 0, meta }, size);
      if (!pose) { this.group.visible = false; return; }
      this.group.position.set(pose.x,pose.y,pose.z);
      this.group.rotation.y = pose.rotation * Math.PI / 2;
      this.construction.geometry = reinforce ? this.models.reinforcement(entry, meta) : this.models.geometry(entry, meta);
      this.construction.scale.setScalar(size);
    }
    this.oldDeck.visible = !upgrade && !reinforce && blockId === OLD_WOOD_DECK;
    this.deck.visible = !upgrade && !entry && !this.oldDeck.visible && isRaftFoundation(blockId);
    this.block.visible = !upgrade && !entry && !this.deck.visible && !this.oldDeck.visible;
    if (this.oldDeck.visible) this.oldDeck.scale.set(size / MODEL_TILE, 1, size / MODEL_TILE);
    this.pontoons.visible = upgrade && missingPontoons !== 0;
    this.missingPontoons = upgrade ? missingPontoons : 0;
    if (this.deck.visible) {
      this.deck.scale.set(size / MODEL_TILE, 1, size / MODEL_TILE);
      for (let i = 0; i < PLANK_X_OFFSETS.length; i++) {
        setDeckPlankPose(this.deck.children[i]!, target.gx, next.gy, target.gz, i);
      }
    }
    if (this.pontoons.visible) for (const [side, group] of this.floats.entries()) {
      setPontoonPose(group, size, 0, 0, side);
      this.floatMaterials[side]!.color.setHex(color);
      group.visible = !!(missingPontoons & (1 << side));
    }
    const model = !!pose && isStation(blockId);
    if (model && this.stationId !== blockId) {
      if (this.stationGuide) {
        this.group.remove(this.stationGuide.group);
        this.stationGuide.group.traverse(node => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
      }
      this.stationId = blockId;
      this.stationGuide = createSurvivalModel(blockId);
      const guide = this.stationGuide.group;
      guide.traverse(node => {
        if (node instanceof THREE.Mesh) {
          node.material.dispose();
          node.material = this.color;
          node.renderOrder = 8;
        }
      });
      this.group.add(guide);
    }
    if (this.stationGuide) {
      const guide = this.stationGuide.group;
      guide.visible = model;
      guide.position.y = RAFT_DECK_TOP_Y;
      guide.scale.setScalar(size);
    }
    if (model) this.block.visible = false;
    if (this.block.visible) {
      const { width, bottom, top } = getRaftBlockDimensions(blockId, size);
      this.block.position.y = (top + bottom) * .5;
      this.block.scale.set(width, top - bottom, width);
    }
  }

  public get hasPontoonGuide(): boolean { return this.group.visible && this.pontoons.visible; }

  public setPontoonOcclusion(countLayers: (localCenter: THREE.Vector3) => number): void {
    if (!this.hasPontoonGuide) return;
    for (const [side, group] of this.floats.entries()) {
      if (!(this.missingPontoons & (1 << side))) continue;
      const opacity = OPACITY_BY_LAYERS[Math.min(3, countLayers(group.position))] ?? 0;
      group.visible = opacity > 0;
      this.floatMaterials[side]!.opacity = opacity;
    }
  }

  public dispose(): void {
    for (const geometry of [this.box, this.plank, this.beam, this.rope, this.oldDeck.geometry]) geometry.dispose();
    this.stationGuide?.group.traverse(node => { if (node instanceof THREE.Mesh) node.geometry.dispose(); });
    this.color.dispose();
    if (this.ownsModels) this.models.dispose();
    for (const material of this.floatMaterials) material.dispose();
  }
}
