import * as THREE from 'three';
import type { RoomPlayerVisual } from './remote-players.js';
import { createPlasticHookModel } from './plastic-hook-model.js';

export class PlasticHookVisuals {
  private readonly model = createPlasticHookModel(false);
  private readonly material = new THREE.LineBasicMaterial({ color: 0xd8ba8d });
  private readonly casts = new Map<string, { hook: THREE.Group; line: THREE.Line }>();

  constructor(private readonly scene: THREE.Scene) {}

  update(players: readonly RoomPlayerVisual[], self: string | null, camera: THREE.Camera, dt: number,
    surface: (x: number, z: number) => number): void {
    const active = new Set<string>();
    for (const player of players) {
      if (!player.hookPhase) continue;
      active.add(player.userId);
      let visual = this.casts.get(player.userId);
      if (!visual) {
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(27), 3));
        const line = new THREE.Line(geometry, this.material);
        line.frustumCulled = false;
        const hook = this.model.group.clone();
        hook.position.set(player.hookX ?? 0, player.hookY ?? 0, player.hookZ ?? 0);
        this.scene.add(hook, line);
        visual = { hook, line };
        this.casts.set(player.userId, visual);
      }

      const origin = player.userId === self
        ? new THREE.Vector3(.22, -.29, -.45).applyQuaternion(camera.quaternion).add(camera.position)
        : new THREE.Vector3((player.x ?? 0) - Math.cos(player.yaw ?? 0) * .22, (player.y ?? 0) + 1.18, (player.z ?? 0) + Math.sin(player.yaw ?? 0) * .22);
      const { hook, line } = visual;
      const dest = new THREE.Vector3(player.hookX ?? 0, player.hookY ?? 0, player.hookZ ?? 0);
      if (player.hookPhase === 'water') dest.y = surface(dest.x, dest.z) + .04;
      hook.position.lerp(dest, 1 - Math.exp(-19 * dt));
      hook.rotation.y = Math.atan2(origin.x - hook.position.x, origin.z - hook.position.z);
      const points = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      const span = Math.min(.55, origin.distanceTo(hook.position) * .035);
      for (let i = 0; i < points.count; i++) {
        const t = i / (points.count - 1);
        points.setXYZ(i, THREE.MathUtils.lerp(origin.x, hook.position.x, t),
          THREE.MathUtils.lerp(origin.y, hook.position.y, t) - span * Math.sin(Math.PI * t),
          THREE.MathUtils.lerp(origin.z, hook.position.z, t));
      }
      points.needsUpdate = true;
    }
    for (const [id, visual] of this.casts) {
      if (active.has(id)) continue;
      visual.hook.removeFromParent();
      visual.line.removeFromParent();
      visual.line.geometry.dispose();
      this.casts.delete(id);
    }
  }

  dispose(): void {
    for (const { hook, line } of this.casts.values()) {
      hook.removeFromParent();
      line.removeFromParent();
      line.geometry.dispose();
    }
    this.casts.clear();
    this.model.dispose();
    this.material.dispose();
  }
}
