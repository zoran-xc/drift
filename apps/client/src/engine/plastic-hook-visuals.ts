import * as THREE from 'three';
import { dampFloatingY, type SampleSurfaceHeight } from './floating-pose.js';
import type { RoomPlayerVisual } from './remote-players.js';
import { HookRope } from './hook-rope.js';
import { createPlasticHookModel } from './plastic-hook-model.js';

type CastVisual = {
  hook: THREE.Group;
  rope: HookRope;
  tail?: THREE.Object3D;
  flightTime: number;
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
  private readonly motion = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private readonly curve = new THREE.Vector3();
  private readonly sideways = new THREE.Vector3();
  private readonly rotation = new THREE.Matrix4();
  private readonly orientation = new THREE.Quaternion();

  constructor(private readonly scene: THREE.Scene) {}

  update(players: readonly RoomPlayerVisual[], self: string | null, camera: THREE.Camera, dt: number,
    surface: SampleSurfaceHeight, getRopeOrigin?: HookRopeOrigin): void {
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
        visual = { hook, rope, tail: hook.getObjectByName('hook-rope-tail'), flightTime: 0, fallSpeed: 0 };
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
      this.motion.copy(hook.position);
      hook.position.lerp(this.dest, blend);
      if (phase === 'water') hook.position.y = dampFloatingY(this.motion.y, this.dest.y, .075, dt);
      this.motion.subVectors(hook.position, this.motion);
      this.forward.subVectors(hook.position, this.origin).setY(0);
      const distance = this.forward.length();
      if (distance < .01) this.forward.set(-Math.sin(player.yaw ?? 0), 0, -Math.cos(player.yaw ?? 0));
      else this.forward.divideScalar(distance);
      this.curve.set(-this.forward.z, 0, this.forward.x);

      // Local +X points to the weighted head and +Z is the claw bend.
      let pitch = 0;
      let roll = 0;
      if (phase === 'air') {
        const fall = dt > 0 ? THREE.MathUtils.clamp(-this.motion.y / dt, -12, 16) : 0;
        visual.fallSpeed = THREE.MathUtils.damp(visual.fallSpeed, fall, 8, dt);
        const ropeSlope = Math.atan2(hook.position.y - this.origin.y, distance);
        pitch = THREE.MathUtils.clamp(.24 + .30 * ropeSlope + .034 * visual.fallSpeed, -.28, .72);
        const lateralSpeed = dt > 0 ? this.motion.dot(this.curve) / dt : 0;
        const age = visual.flightTime;
        // A damped roll impulse from the wrist at release.
        roll = THREE.MathUtils.clamp(.18 + 1.45 * age * Math.exp(-3.8 * age) + .028 * lateralSpeed, -.55, .55);
        visual.flightTime += dt;
      } else {
        visual.flightTime = 0;
        visual.fallSpeed = 0;
        if (phase === 'water' && player.hookHasCatch) {
          pitch = .13;
          roll = Math.PI / 2;
        } else if (phase === 'water') {
          const { x, z } = hook.position;
          const radius = .16;
          const dx = this.forward.x * radius, dz = this.forward.z * radius;
          pitch = THREE.MathUtils.clamp(Math.atan((surface(x - dx, z - dz) - surface(x + dx, z + dz)) / (2 * radius)), -.24, .24);
          roll = THREE.MathUtils.clamp(Math.atan((surface(x + dz, z - dx) - surface(x - dz, z + dx)) / (2 * radius)), -.24, .24);
        }
      }

      this.head.copy(this.forward).multiplyScalar(Math.cos(pitch)).setY(-Math.sin(pitch));
      this.sideways.crossVectors(this.curve, this.head);
      this.curve.multiplyScalar(Math.cos(roll)).addScaledVector(this.sideways, -Math.sin(roll));
      this.sideways.crossVectors(this.curve, this.head);
      this.orientation.setFromRotationMatrix(this.rotation.makeBasis(this.head, this.sideways, this.curve));
      if (initialized) hook.quaternion.copy(this.orientation);
      else hook.quaternion.slerp(this.orientation, -Math.expm1(-(phase === 'water' ? 10 : 14) * dt));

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
