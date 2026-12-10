import * as THREE from 'three';
import { GAME_CONFIG, getRaftBlockDimensions, isRaftFoundation, PONTOON_CENTER_Y, PONTOON_RADIUS, type RaftBuildTarget } from '@drift/shared';

export type RaftBuildPreviewModel = {
  target: RaftBuildTarget;
  reason: 'position' | 'materials' | null;
  blockId: string;
  gy: number;
  blockRotation: 0 | 1 | 2 | 3;
};

/** A colored 3D silhouette in the raft's local space, never a collision body. */
export class RaftBuildPreview {
  public readonly group = new THREE.Group();
  private readonly deck = new THREE.Group();
  private readonly pontoons = new THREE.Group();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly float = new THREE.CylinderGeometry(PONTOON_RADIUS, PONTOON_RADIUS, .85, 20);
  private readonly color = new THREE.MeshBasicMaterial({
    // A placement guide is an overlay, not an object the opaque water surface can hide.
    transparent: true, opacity: .64, depthTest: false, depthWrite: false,
  });
  private readonly block = new THREE.Mesh(this.box, this.color);

  public constructor() {
    this.group.name = 'raft-build-silhouette';
    this.group.visible = false;
    const tile = GAME_CONFIG.LEGACY_BLOCK_SIZE;
    for (const x of [-.54, -.18, .18, .54]) {
      this.piece(this.deck, this.box, [.32, .127, tile - .04], [x, .046, 0]);
    }
    for (const z of [-.46, .46]) {
      this.piece(this.deck, this.box, [tile - .06, .088, .15], [0, -.041, z]);
    }
    for (const x of [-.25, .25]) {
      this.piece(this.pontoons, this.float, [1, 1, 1], [x, PONTOON_CENTER_Y, 0]).rotation.x = Math.PI / 2;
    }
    this.block.renderOrder = 8;
    this.group.add(this.deck, this.pontoons, this.block);
  }

  private piece(parent: THREE.Group, geometry: THREE.BufferGeometry, scale: [number, number, number], position: [number, number, number]) {
    const mesh = new THREE.Mesh(geometry, this.color);
    mesh.renderOrder = 8;
    mesh.scale.set(...scale);
    mesh.position.set(...position);
    parent.add(mesh);
    return mesh;
  }

  public sync(next: RaftBuildPreviewModel | null, size: number, offsetY = 0): void {
    this.group.visible = !!next && next.reason !== 'position';
    if (!next || next.reason === 'position') return;
    const { target, blockId, reason, blockRotation } = next;
    this.group.position.set(target.gx * size, offsetY + .008, target.gz * size);
    this.group.rotation.y = blockRotation * Math.PI / 2;
    this.color.color.setHex(reason === 'materials' ? 0xf4615e : 0x57d68e);
    this.deck.visible = isRaftFoundation(blockId);
    this.block.visible = !this.deck.visible;
    this.pontoons.visible = target.kind === 'upgrade';
    this.pontoons.rotation.y = -this.group.rotation.y;
    this.pontoons.scale.x = size;
    this.deck.scale.set(size / GAME_CONFIG.LEGACY_BLOCK_SIZE, 1, size / GAME_CONFIG.LEGACY_BLOCK_SIZE);
    if (this.block.visible) {
      const { width, bottom, top } = getRaftBlockDimensions(blockId, size);
      this.block.position.y = (top + bottom) * .5;
      this.block.scale.set(width * 1.01, (top - bottom) * 1.01, width * 1.01);
    }
  }

  public dispose(): void { this.box.dispose(); this.float.dispose(); this.color.dispose(); }
}
