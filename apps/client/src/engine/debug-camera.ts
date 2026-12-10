import { Euler, MathUtils, Vector3, type PerspectiveCamera } from 'three';

type MoveKey = 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD';

export function isDebugMoveKey(code: string): code is MoveKey {
  return code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD';
}

export class DebugCamera {
  private readonly keys = new Set<MoveKey>();
  private readonly center = new Vector3();
  private readonly move = new Vector3();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private distance = 0;

  public get active(): boolean { return this.distance > 0; }

  public key(code: MoveKey, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public releaseKeys(): void { this.keys.clear(); }

  public reset(): void {
    this.keys.clear();
    this.distance = 0;
  }

  public rotate(camera: PerspectiveCamera, focusDistance: number, dx: number, dy: number): void {
    this.takeOver(camera, focusDistance);
    this.angles.y -= dx * .005;
    this.angles.x = MathUtils.clamp(this.angles.x - dy * .005, -1.52, 1.52);
  }

  public scroll(camera: PerspectiveCamera, focusDistance: number, pixels: number): void {
    this.takeOver(camera, focusDistance);
    this.distance = MathUtils.clamp(this.distance * Math.exp(pixels * .002), .65, 100);
  }

  public update(camera: PerspectiveCamera, focusDistance: number, dt: number): boolean {
    if (!this.active && this.keys.size === 0) return false;
    this.takeOver(camera, focusDistance);
    const side = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
    const forward = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    this.move.set(side, 0, -forward).normalize();
    const { x, z } = this.move;
    const cos = Math.cos(this.angles.y), sin = Math.sin(this.angles.y);
    this.move.set(x * cos + z * sin, 0, z * cos - x * sin);
    this.center.addScaledVector(this.move, dt * 5);
    camera.quaternion.setFromEuler(this.angles);
    this.move.set(0, 0, this.distance).applyQuaternion(camera.quaternion);
    camera.position.copy(this.center).add(this.move);
    return true;
  }

  private takeOver(camera: PerspectiveCamera, focusDistance: number): void {
    if (this.active) return;
    this.distance = MathUtils.clamp(focusDistance, .65, 100);
    camera.getWorldDirection(this.move);
    this.center.copy(camera.position).addScaledVector(this.move, this.distance);
    this.angles.setFromQuaternion(camera.quaternion);
    this.angles.x = MathUtils.clamp(this.angles.x, -1.52, 1.52);
    this.angles.z = 0;
  }
}
