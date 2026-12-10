import * as THREE from 'three';
import { GAME_CONFIG, getConstructGridSize, isRaftFoundation, pontoonMask, PONTOON_CENTER_Y, type ConstructData } from '@drift/shared';
import url from '../assets/raft-pontoon.glb?url';

export function setPontoonPose(model: THREE.Object3D, size: number, gx: number, gz: number, side: number): void {
  model.rotation.y = Math.PI * .5;
  model.scale.set(.88, .79, .79);
  model.position.set((gx + (side === 0 ? -.25 : .25)) * size, PONTOON_CENTER_Y, gz * size);
}

export class RaftPontoons {
  private readonly layer = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private construct?: ConstructData;
  private loading = false;
  private disposed = false;

  public constructor(parent: THREE.Group) { parent.add(this.layer); }
  public sync(construct: ConstructData): void {
    this.construct = construct;
    if (this.disposed) return;
    if (this.meshes.length > 0) { this.place(); return; }
    if (this.loading || construct.kind !== 'ship') return;
    this.loading = true;
    void Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/utils/BufferGeometryUtils.js'),
    ]).then(async ([{ GLTFLoader }, { mergeGeometries }]) => {
      const { scene } = await new GLTFLoader().loadAsync(url);
      const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
      scene.updateMatrixWorld(true);
      scene.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
        const geometries = byMaterial.get(node.material) ?? [];
        if (!this.disposed) geometries.push(node.geometry.clone().applyMatrix4(node.matrixWorld));
        byMaterial.set(node.material, geometries);
        node.geometry.dispose();
      });
      for (const [material, geometries] of byMaterial) {
        const merged = geometries.length ? mergeGeometries(geometries) : null;
        for (const geometry of geometries) geometry.dispose();
        if (!merged) { material.dispose(); continue; }
        const mesh = new THREE.InstancedMesh(merged, material, GAME_CONFIG.MAX_RAFT_TILES * 2);
        mesh.count = 0;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.layer.add(mesh);
        this.meshes.push(mesh);
      }
      if (!this.disposed) this.place();
    }).catch((error: unknown) => { console.error('Drift pontoon model failed to load', error); })
      .finally(() => { this.loading = false; });
  }

  public get modelMeshes(): readonly THREE.InstancedMesh[] { return this.meshes; }

  private place(): void {
    const raft = this.construct;
    if (!raft) return;
    const size = getConstructGridSize(raft);
    const model = new THREE.Object3D();
    let count = 0;
    if (raft.kind === 'ship') for (const [key, tile] of Object.entries(raft.blocks)) {
      if (!tile || !isRaftFoundation(tile.typeId)) continue;
      const [x, y, z] = key.split(',').map(Number);
      if (x === undefined || z === undefined || !Number.isFinite(x) || !Number.isFinite(z) || y !== 0) continue;
      for (const side of [0, 1]) {
        if (!(pontoonMask(tile) & (1 << side)) || count >= GAME_CONFIG.MAX_RAFT_TILES * 2) continue;
        setPontoonPose(model, size, x, z, side);
        model.updateMatrix();
        for (const mesh of this.meshes) mesh.setMatrixAt(count, model.matrix);
        count += 1;
      }
    }
    for (const mesh of this.meshes) { mesh.count = count; mesh.instanceMatrix.needsUpdate = true; }
  }

  public dispose(): void {
    this.disposed = true;
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
    this.layer.clear();
  }
}
