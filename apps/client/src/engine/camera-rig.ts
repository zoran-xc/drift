import * as THREE from 'three';

export class CameraRig {
  private readonly currentPos = new THREE.Vector3(4.55, 1.82, 5.25);
  private readonly currentLookAt = new THREE.Vector3(-0.92, 1.05, 1.9);
  private readonly targetPos = new THREE.Vector3();
  private readonly targetLookAt = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  public syncInitial(camera: THREE.PerspectiveCamera): void {
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLookAt);
  }

  public updateMenu(
    camera: THREE.PerspectiveCamera,
    dtSec: number,
    elapsedSec: number,
  ): void {
    const swayX = Math.sin(elapsedSec * 0.34) * 0.22;
    const swayY = Math.cos(elapsedSec * 0.46) * 0.09;
    const swayZ = Math.sin(elapsedSec * 0.27) * 0.18;

    this.targetPos.set(4.55 + swayX, 1.82 + swayY, 5.25 + swayZ);
    this.targetLookAt.set(-0.92 + swayX * 0.3, 1.05 + swayY * 0.25, 1.9);

    const alpha = 1 - Math.exp(-3.5 * dtSec);
    this.currentPos.lerp(this.targetPos, alpha);
    this.currentLookAt.lerp(this.targetLookAt, alpha);

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLookAt);
  }

  /**
   * 360° 动作预览室轨道相机：围绕角色脚底上方躯干中心环绕，同时将视角微微左偏，
   * 让角色稳稳落在画面偏右侧，完全不被左侧动作控制面板遮挡。
   */
  public updateStudioOrbit(
    camera: THREE.PerspectiveCamera,
    focusWorldPos: THREE.Vector3,
    characterYaw: number,
    orbitYaw: number,
    orbitPitch: number,
    distance: number,
    dtSec: number,
  ): void {
    const worldAngle = characterYaw + orbitYaw;
    const cosPitch = Math.cos(orbitPitch);
    const sinPitch = Math.sin(orbitPitch);

    const dirX = Math.sin(worldAngle) * cosPitch;
    const dirY = sinPitch;
    const dirZ = Math.cos(worldAngle) * cosPitch;

    this.targetPos.set(
      focusWorldPos.x + dirX * distance,
      focusWorldPos.y + dirY * distance,
      focusWorldPos.z + dirZ * distance,
    );

    // 计算相机右向量，使 lookAt 略向左偏移，从而把角色排布在画面黄金右侧
    this.rightVec.set(dirZ, 0, -dirX);
    if (this.rightVec.lengthSq() > 1e-6) {
      this.rightVec.normalize();
    } else {
      this.rightVec.set(1, 0, 0);
    }
    const horizontalShift = distance * 0.17;
    this.targetLookAt.set(
      focusWorldPos.x - this.rightVec.x * horizontalShift,
      focusWorldPos.y,
      focusWorldPos.z - this.rightVec.z * horizontalShift,
    );

    const alpha = 1 - Math.exp(-8.5 * dtSec);
    this.currentPos.lerp(this.targetPos, alpha);
    this.currentLookAt.lerp(this.targetLookAt, alpha);

    camera.up.copy(this.upVec);
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLookAt);
  }

  public updateSavedWorld(
    camera: THREE.PerspectiveCamera,
    center: THREE.Vector3,
    radius: number,
    dtSec: number,
    elapsedSec: number,
  ): void {
    const angle = 0.7 + Math.sin(elapsedSec * 0.25) * 0.07;
    const distance = Math.max(5.8, radius * 2.7) * Math.max(1, 1.35 / camera.aspect);
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const offset = camera.aspect >= 1.1 ? distance * 0.31 : 0;
    this.targetPos.set(center.x + sin * distance, center.y + Math.max(2.9, radius * 1.35), center.z + cos * distance);
    // Shift the framing, rather than moving the actual saved raft.
    this.targetLookAt.set(center.x - cos * offset, center.y + 0.45, center.z + sin * offset);
    const alpha = 1 - Math.exp(-5 * dtSec);
    this.currentPos.lerp(this.targetPos, alpha);
    this.currentLookAt.lerp(this.targetLookAt, alpha);
    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLookAt);
  }

  public updateRoom(
    camera: THREE.PerspectiveCamera,
    raftCenter: THREE.Vector3,
    raftRadius: number,
    dtSec: number,
    elapsedSec: number,
  ): void {
    const orbitDrift = Math.sin(elapsedSec * 0.22) * 0.14;
    const dist = Math.max(4.6, raftRadius * 2.35);

    this.targetPos.set(
      raftCenter.x + Math.sin(0.68 + orbitDrift) * dist,
      raftCenter.y + Math.max(3.2, raftRadius * 1.45),
      raftCenter.z + Math.cos(0.68 + orbitDrift) * dist,
    );
    this.targetLookAt.set(raftCenter.x, raftCenter.y + 0.55, raftCenter.z);

    const alpha = 1 - Math.exp(-4.5 * dtSec);
    this.currentPos.lerp(this.targetPos, alpha);
    this.currentLookAt.lerp(this.targetLookAt, alpha);

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLookAt);
  }
}
