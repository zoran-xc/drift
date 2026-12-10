import { Euler, MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three';

export type DebugDragMode = 'orbit' | 'pan' | 'dolly' | 'fly';
export class DebugCamera {
  private readonly keys = new Set<string>();
  private readonly pivot = new Vector3();
  private readonly move = new Vector3();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private readonly rotation = new Quaternion();
  private distance = 0;
  private speed = 5;
  private dollyVertical = false;

  public get active(): boolean { return this.distance > 0; }

  public key(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public releaseKeys(): void { this.keys.clear(); }

  public reset(): void {
    this.releaseKeys();
    this.distance = 0;
  }

  public frame(camera: PerspectiveCamera, target: Vector3, fitDistance: number): void {
    if (!this.active) this.rotation.copy(camera.quaternion);
    this.angles.setFromQuaternion(this.rotation);
    this.pivot.copy(target);
    this.distance = MathUtils.clamp(fitDistance, .05, 500);
  }

  public drag(camera: PerspectiveCamera, focusDistance: number, mode: DebugDragMode,
    dx: number, dy: number, height: number, shift: boolean): void {
    if (!dx && !dy) return;
    this.takeOver(camera, focusDistance);
    if (mode === 'pan') {
      const scale = 2 * this.distance * this.halfFov(camera) / Math.max(1, height) * (shift ? 4 : 1);
      this.move.set(-dx * scale, dy * scale, 0).applyQuaternion(this.rotation);
      this.pivot.add(this.move);
    } else if (mode === 'dolly') {
      const horizontal = Math.abs(dx), vertical = Math.abs(dy);
      // Keep the zoom direction steady through nearly diagonal pointer movement.
      if (Math.abs(horizontal - vertical) > Math.max(horizontal, vertical) * .1) this.dollyVertical = vertical > horizontal;
      this.dolly(-Math.sign(this.dollyVertical ? dy : dx) * Math.hypot(dx, dy) * (shift ? 3 : 1));
    } else {
      if (mode === 'fly') this.offsetFromPivot(1);
      this.angles.y -= dx * .003;
      this.angles.x = MathUtils.clamp(this.angles.x - dy * .003, -1.56, 1.56);
      this.rotation.setFromEuler(this.angles);
      if (mode === 'fly') this.offsetFromPivot(-1);
    }
  }

  public scroll(camera: PerspectiveCamera, focusDistance: number, pixels: number, flying: boolean,
    pointerX: number, pointerY: number): void {
    if (flying) {
      this.speed = MathUtils.clamp(this.speed * Math.exp(-pixels * .002), .1, 100);
      return;
    }
    this.takeOver(camera, focusDistance);
    const previous = this.distance;
    this.dolly(pixels);
    const scale = (previous - this.distance) * this.halfFov(camera);
    this.move.set(pointerX * scale * camera.aspect, pointerY * scale, 0).applyQuaternion(this.rotation);
    this.pivot.add(this.move);
  }

  public update(camera: PerspectiveCamera, focusDistance: number, dt: number, levelHeight = false): boolean {
    const side = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight')) -
      Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft'));
    const forward = Number(this.keys.has('KeyW') || this.keys.has('ArrowUp')) -
      Number(this.keys.has('KeyS') || this.keys.has('ArrowDown'));
    const up = Number(this.keys.has('KeyE')) - Number(this.keys.has('KeyQ'));
    if (!this.active && !side && !forward && !up) return false;
    this.takeOver(camera, focusDistance);
    if (side || forward || up) {
      this.move.set(side, levelHeight ? 0 : up, -forward).applyQuaternion(this.rotation);
      if (levelHeight) this.move.y += up;
      this.move.normalize();
      const boost = this.keys.has('Shift') ? 5 : 1;
      this.pivot.addScaledVector(this.move, dt * this.speed * boost);
    }
    camera.quaternion.copy(this.rotation);
    this.move.set(0, 0, this.distance).applyQuaternion(this.rotation);
    camera.position.copy(this.pivot).add(this.move);
    return true;
  }

  private halfFov(camera: PerspectiveCamera): number {
    return Math.tan(MathUtils.degToRad(camera.fov) * .5) / camera.zoom;
  }

  private dolly(pixels: number): void {
    this.distance = MathUtils.clamp(this.distance * Math.exp(pixels * .002), .05, 500);
  }

  private offsetFromPivot(direction: number): void {
    this.move.set(0, 0, direction * this.distance).applyQuaternion(this.rotation);
    this.pivot.add(this.move);
  }

  private takeOver(camera: PerspectiveCamera, focusDistance: number): void {
    if (this.active) return;
    this.distance = MathUtils.clamp(focusDistance, .05, 500);
    this.rotation.copy(camera.quaternion);
    this.angles.setFromQuaternion(this.rotation);
    this.pivot.copy(camera.position);
    this.offsetFromPivot(-1);
  }
}
