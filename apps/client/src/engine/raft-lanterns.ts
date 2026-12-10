import * as THREE from 'three';
import { GAME_CONFIG, RAFT_LANTERN_LIGHT, type GraphicsQuality } from '@drift/shared';
import { createLanternVisual } from './lantern-model.js';

const CAPACITY: Record<GraphicsQuality, number> = { low: 1, medium: 2, high: 3 };
const MAX_VISIBLE_DISTANCE_SQUARED = 24 ** 2;

/** Draw all fixtures; only the closest three can contribute runtime lighting. */
export class RaftLanterns {
  public readonly group = new THREE.Group();
  private readonly visual = createLanternVisual(true);
  private readonly anchor = new THREE.Object3D();
  private readonly matrix = new THREE.Matrix4();
  private readonly modelParts = this.visual.group.children.flatMap(part => {
    if (!(part instanceof THREE.Mesh)) return [];
    part.updateMatrix();
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, GAME_CONFIG.MAX_RAFT_TILES);
    mesh.name = 'deck-lantern-body';
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = part.receiveShadow;
    return [{ mesh, pose: part.matrix }];
  });
  private readonly emitters: { position: THREE.Vector3; distance: number }[] = [];
  private readonly eye = new THREE.Vector3();
  private readonly lights = Array.from({ length: CAPACITY.high }, (_, index) => {
    const { color, intensity, range } = RAFT_LANTERN_LIGHT;
    const light = new THREE.PointLight(color, intensity, range, 2);
    light.name = 'drift-deck-lantern-light';
    light.visible = false;
    if (index === 0) {
      light.shadow.mapSize.set(256, 256);
      light.shadow.camera.near = .11;
      light.shadow.camera.far = range;
      light.shadow.normalBias = .012;
      light.shadow.bias = -.00018;
    }
    return light;
  });

  public constructor() {
    this.group.name = 'drift-raft-lanterns';
    this.group.add(...this.modelParts.map(part => part.mesh), ...this.lights);
  }

  public add(x: number, y: number, z: number, gridSize: number, rotation: number): void {
    const index = this.emitters.length;
    if (index >= GAME_CONFIG.MAX_RAFT_TILES) return;
    this.anchor.position.set(x, y, z);
    this.anchor.scale.setScalar(gridSize);
    this.anchor.rotation.y = rotation * Math.PI / 2;
    this.anchor.updateMatrix();
    for (const { mesh, pose } of this.modelParts) {
      mesh.setMatrixAt(index, this.matrix.multiplyMatrices(this.anchor.matrix, pose));
      mesh.count = index + 1;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.emitters.push({ position: new THREE.Vector3(x, y + gridSize * RAFT_LANTERN_LIGHT.height, z), distance: 0 });
  }

  public clear(): void {
    for (const { mesh } of this.modelParts) mesh.count = 0;
    this.emitters.length = 0;
    for (const light of this.lights) {
      light.visible = false;
      light.castShadow = false;
    }
  }

  public update(eye: THREE.Vector3, quality: GraphicsQuality, enabled = true): void {
    if (enabled && this.emitters.length) {
      this.group.worldToLocal(this.eye.copy(eye));
      for (const emitter of this.emitters) emitter.distance = emitter.position.distanceToSquared(this.eye);
      this.emitters.sort((a, b) => a.distance - b.distance);
    }
    for (let i = 0; i < this.lights.length; i += 1) {
      const light = this.lights[i]!;
      const emitter = enabled && i < CAPACITY[quality] ? this.emitters[i] : undefined;
      const visible = !!emitter && emitter.distance < MAX_VISIBLE_DISTANCE_SQUARED;
      light.visible = visible;
      light.castShadow = visible && quality === 'high' && i === 0;
      if (visible) light.position.copy(emitter!.position);
    }
  }

  public dispose(): void {
    this.clear();
    for (const { mesh } of this.modelParts) mesh.dispose();
    this.visual.dispose();
    for (const light of this.lights) light.dispose();
  }
}
