import * as THREE from 'three';
import type { RoomPlayerVisual } from './remote-players.js';
import { HookRope } from './hook-rope.js';
import { createPlasticHookModel } from './plastic-hook-model.js';

type CastVisual = {
  hook: THREE.Group;
  rope: HookRope;
  tail?: THREE.Object3D;
  sampledY: number;
  fallSpeed: number;
};

export type HookRopeOrigin = (userId: string, out: THREE.Vector3, direction?: THREE.Vector3) => boolean;

export class PlasticHookVisuals {
  private readonly model = createPlasticHookModel(false);
  private readonly casts = new Map<string, CastVisual>();
  private readonly active = new Set<string>();
  private readonly origin = new THREE.Vector3();
  private readonly dest = new THREE.Vector3();
  private readonly exit = new THREE.Vector3();
  private readonly tail = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private readonly curve = new THREE.Vector3();
  private readonly sideways = new THREE.Vector3();
  private readonly rotation = new THREE.Matrix4();
  private readonly orientation = new THREE.Quaternion();

  constructor(private readonly scene: THREE.Scene) {}

  update(players: readonly RoomPlayerVisual[], self: string | null, camera: THREE.Camera, dt: number,
    surface: (x: number, z: number) => number, getRopeOrigin?: HookRopeOrigin): void {
    this.active.clear();
    for (const player of players) {
      const phase = player.hookPhase;
      if (!phase || player.posture === 'swim') continue;
      this.active.add(player.userId);
      let visual = this.casts.get(player.userId);
      this.dest.set(player.hookX ?? 0, player.hookY ?? 0, player.hookZ ?? 0);
      if (phase === 'water') this.dest.y = surface(this.dest.x, this.dest.z) + .055;
      const initialized = !visual;
      if (!visual) {
        const rope = new HookRope();
        const hook = this.model.group.clone();
        hook.position.copy(this.dest);
        this.scene.add(hook, rope.mesh);
        visual = { hook, rope, tail: hook.getObjectByName('hook-rope-tail'), sampledY: this.dest.y, fallSpeed: 0 };
        this.casts.set(player.userId, visual);
      }

      this.exit.set(0, 0, 0);
      if (!getRopeOrigin?.(player.userId, this.origin, this.exit)) {
        if (player.userId === self) {
          this.origin.set(-.24, -.28, -.44).applyQuaternion(camera.quaternion).add(camera.position);
        } else {
          this.origin.set((player.x ?? 0) - Math.cos(player.yaw ?? 0) * .24,
            (player.y ?? 0) + 1.15, (player.z ?? 0) + Math.sin(player.yaw ?? 0) * .24);
        }
      }
      const { hook, rope, tail } = visual;
      const blend = -Math.expm1(-19 * dt);
      const sampleFall = dt > 0 ? THREE.MathUtils.clamp((visual.sampledY - this.dest.y) / dt, -12, 16) : 0;
      visual.fallSpeed = THREE.MathUtils.lerp(visual.fallSpeed, sampleFall, -Math.expm1(-8 * dt));
      visual.sampledY = this.dest.y;
      hook.position.lerp(this.dest, blend);
      this.forward.subVectors(hook.position, this.origin);
      this.forward.y = 0;
      if (this.forward.lengthSq() < .0001) this.forward.set(-Math.sin(player.yaw ?? 0), 0, -Math.cos(player.yaw ?? 0));
      else this.forward.normalize();

      // +X is shaft-to-head; +Z is the claw bend. Keep the weighted end below
      // the rope tail, and let the hook nod farther down as it falls.
      const pitch = phase === 'air' ? THREE.MathUtils.clamp(.76 + .047 * visual.fallSpeed, .50, 1.28)
        : phase === 'water' ? .13 : 0;
      const cos = Math.cos(pitch), sin = Math.sin(pitch);
      this.head.copy(this.forward).multiplyScalar(cos).setY(-sin);
      if (phase === 'deck') this.curve.set(-this.forward.z, 0, this.forward.x);
      else this.curve.copy(this.forward).multiplyScalar(-sin).setY(-cos);
      this.sideways.crossVectors(this.curve, this.head);
      this.orientation.setFromRotationMatrix(this.rotation.makeBasis(this.head, this.sideways, this.curve));
      if (initialized) hook.quaternion.copy(this.orientation);
      else hook.quaternion.slerp(this.orientation, blend);

      if (tail) tail.getWorldPosition(this.tail);
      else hook.localToWorld(this.tail.set(-.194, 0, -.05));
      const length = this.origin.distanceTo(this.tail);
      const sag = phase === 'water' ? Math.min(.28, length * .022) : Math.min(.55, length * .044);
      rope.update(this.origin, this.tail, sag, this.exit);
    }
    for (const [id, visual] of this.casts) {
      if (this.active.has(id)) continue;
      this.remove(id, visual);
    }
  }

  private remove(id: string, visual: CastVisual): void {
    visual.hook.removeFromParent();
    visual.rope.dispose();
    this.casts.delete(id);
  }

  dispose(): void {
    for (const [id, visual] of this.casts) this.remove(id, visual);
    this.model.dispose();
  }
}
