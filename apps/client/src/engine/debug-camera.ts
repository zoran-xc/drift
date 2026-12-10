import { Euler, MathUtils, Vector3, type PerspectiveCamera } from 'three';

type MoveKey = 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD';

export function isDebugMoveKey(code: string): code is MoveKey {
  return code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD';
}

export class DebugCamera {
  private readonly keys = new Set<MoveKey>();
  private readonly eye = new Vector3();
  private readonly move = new Vector3();
  private readonly angles = new Euler(0, 0, 0, 'YXZ');
  private baseZoom: number | null = null;
  private zoom = 1;

  public get active(): boolean { return this.baseZoom !== null; }

  public key(code: MoveKey, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public releaseKeys(): void { this.keys.clear(); }

  public reset(camera: PerspectiveCamera): void {
    this.keys.clear();
    if (this.baseZoom === null) return;
    camera.zoom = this.baseZoom;
    camera.updateProjectionMatrix();
    this.baseZoom = null;
  }

  public rotate(camera: PerspectiveCamera, dx: number, dy: number): void {
    this.takeOver(camera);
    this.angles.y -= dx * .005;
    this.angles.x = MathUtils.clamp(this.angles.x - dy * .005, -1.52, 1.52);
  }

  public scroll(camera: PerspectiveCamera, pixels: number): void {
    this.takeOver(camera);
    this.zoom = MathUtils.clamp(this.zoom * Math.exp(-pixels * .0018), .45, 3.5);
  }

  public update(camera: PerspectiveCamera, dt: number): boolean {
    if (!this.active && this.keys.size === 0) return false;
    this.takeOver(camera);
    const side = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA'));
    const forward = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS'));
    this.move.set(side, 0, -forward).normalize();
    const { x, z } = this.move;
    const cos = Math.cos(this.angles.y), sin = Math.sin(this.angles.y);
    this.move.set(x * cos + z * sin, 0, z * cos - x * sin);
    this.eye.addScaledVector(this.move, dt * 5);
    camera.position.copy(this.eye);
    camera.quaternion.setFromEuler(this.angles);
    if (camera.zoom !== this.zoom) {
      camera.zoom = this.zoom;
      camera.updateProjectionMatrix();
    }
    return true;
  }

  private takeOver(camera: PerspectiveCamera): void {
    if (this.active) return;
    this.baseZoom = this.zoom = camera.zoom;
    this.eye.copy(camera.position);
    this.angles.setFromQuaternion(camera.quaternion);
    this.angles.z = 0;
  }
}
