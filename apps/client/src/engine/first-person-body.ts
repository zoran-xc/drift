import { Euler, MathUtils, PerspectiveCamera, Plane, Quaternion, Vector3 } from 'three';
import { GAME_CONFIG, getRaftDeckOffset, isPositionOverRaft,
  type ConstructData, type RaftWaveTransform, type AvatarDNA } from '@drift/shared';
import {
  applyAvatarDNA,
  createStylizedPlayerMesh,
  disposePlayerMesh,
  getPlayerHeadPivot,
  setPlayerHatVisible,
  updatePlayerLocomotionAnimation,
  type PlayerLocomotionParams,
} from './player-asset.js';

const EYE_CLEARANCE = 0.20;
const SWIM_EYE_HEIGHT = 1.22;

export class FirstPersonBody {
  private readonly eyePlane = new Plane();
  private readonly eye = new Vector3();
  private readonly rootOffset = new Vector3();
  private readonly yawRotation = new Quaternion();
  private readonly platformEuler = new Euler(0, 0, 0, 'YXZ');
  public readonly platformTilt = new Quaternion();
  public readonly group = createStylizedPlayerMesh({ firstPersonClipPlane: this.eyePlane });
  private readonly head = getPlayerHeadPivot(this.group);
  private swimBlend = 0;

  public constructor(private readonly camera: PerspectiveCamera) {
    this.group.name = 'first-person-body';
    this.group.visible = false;
  }

  public applyDNA(dna: AvatarDNA): void {
    applyAvatarDNA(this.group, dna);
    setPlayerHatVisible(this.group, false);
  }

  public update(
    feet: { x: number; y: number; z: number },
    params: PlayerLocomotionParams,
    construct: ConstructData | null,
    wave: RaftWaveTransform,
  ): void {
    const yaw = params.facingYaw ?? Math.PI;
    const swimming = params.posture === 'swim';
    this.group.position.set(feet.x, feet.y, feet.z);
    this.platformTilt.identity();
    if (construct && !swimming && isPositionOverRaft(
      construct, feet.x, feet.z, GAME_CONFIG.PLAYER_RADIUS + 0.15,
    )) {
      this.group.position.y += getRaftDeckOffset(
        feet.x, feet.z, construct.origin.x, construct.origin.z, construct.yaw,
        feet.y - construct.origin.y, wave,
      );
      if (params.onRaft) {
        this.platformEuler.set(wave.pitch, construct.yaw, wave.roll);
        this.platformTilt.setFromEuler(this.platformEuler);
        this.yawRotation.setFromEuler(this.platformEuler.set(0, -construct.yaw, 0));
        this.platformTilt.multiply(this.yawRotation);
      }
    }
    this.yawRotation.setFromEuler(this.platformEuler.set(0, yaw, 0));
    this.group.quaternion.copy(this.platformTilt).multiply(this.yawRotation);
    updatePlayerLocomotionAnimation(this.group, params);

    // The eyes are at the sculpted eye ring, measured from the animated neck pivot.
    this.head.localToWorld(this.eye.set(0, 0.132, 0.098));
    const dt = params.dtSec ?? 1 / 60;
    this.swimBlend = MathUtils.damp(this.swimBlend, Number(swimming), 14, dt);
    if (this.swimBlend > 0.001) {
      // The physics capsule stays vertical; align the prone rig to its established swim waterline.
      this.rootOffset.set(feet.x, feet.y + SWIM_EYE_HEIGHT, feet.z)
        .sub(this.eye).multiplyScalar(this.swimBlend);
      this.group.position.add(this.rootOffset);
      this.eye.add(this.rootOffset);
    }
    this.camera.position.copy(this.eye);
    // Leave only hands/held items in the local swim view, including while changing strokes.
    this.group.visible = !swimming && this.swimBlend < 0.5;
  }

  public updateClipPlane(): void {
    this.camera.getWorldDirection(this.eyePlane.normal);
    this.eyePlane.constant = -this.eyePlane.normal.dot(this.camera.position) - EYE_CLEARANCE;
  }

  public dispose(): void {
    this.group.removeFromParent();
    disposePlayerMesh(this.group);
  }
}
