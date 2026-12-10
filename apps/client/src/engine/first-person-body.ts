import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { GAME_CONFIG, getPlayerEyeHeight, getRaftDeckOffset, getRaftHeadroom, isCrouching, isPositionOverRaft,
  type ConstructData, type RaftWaveTransform, type AvatarDNA } from '@drift/shared';
import {
  applyAvatarDNA,
  createStylizedPlayerMesh,
  disposePlayerMesh,
  getPlayerHeadPivot,
  setPlayerHatVisible,
  setLocalAvatarTrunkVisible,
  updatePlayerLocomotionAnimation,
  type PlayerLocomotionParams,
} from './player-asset.js';
import { BodyHandMotion, type BodyHandAction } from './body-hand-motion.js';
import { COMPASS_NEEDLE_NAME } from './compass-model.js';

const SWIM_EYE_HEIGHT = 1.22;
const NECK_PITCH_AXIS = new Vector3(1, 0, 0);

export class FirstPersonBody {
  private readonly eye = new Vector3();
  private readonly neutralEye = new Vector3();
  private readonly rootOffset = new Vector3();
  private readonly yawRotation = new Quaternion();
  private readonly platformEuler = new Euler(0, 0, 0, 'YXZ');
  public readonly platformTilt = new Quaternion();
  public readonly group = createStylizedPlayerMesh({ firstPerson: true });
  private readonly head = getPlayerHeadPivot(this.group);
  private readonly hands = new BodyHandMotion(this.group);
  private swimBlend = 0;
  private crouchEye: number | undefined;

  public constructor(private readonly camera: PerspectiveCamera) {
    this.group.name = 'first-person-body';
    this.group.visible = false;
  }

  public applyDNA(dna: AvatarDNA): void {
    applyAvatarDNA(this.group, dna);
    setPlayerHatVisible(this.group, false);
  }

  public setHeldItem(itemId: string | null, immediately = false): void {
    this.hands.select(itemId, immediately);
  }

  public playAction(action: BodyHandAction, onContact?: () => void): boolean {
    return this.hands.play(action, onContact);
  }

  public setCompassHeading(heading: number | null): void {
    const needle = this.group.getObjectByName(COMPASS_NEEDLE_NAME);
    if (!needle) return;
    needle.visible = heading !== null;
    if (heading !== null) needle.rotation.z = -heading;
  }

  public update(
    feet: { x: number; y: number; z: number },
    params: PlayerLocomotionParams,
    construct: ConstructData | null,
    wave: RaftWaveTransform,
    lookPitch = 0,
    blocked = false,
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
    this.hands.update(params.dtSec ?? 1 / 60, swimming, lookPitch, blocked);

    // Eye aim can rotate farther than the neck; only the neck portion moves the eye socket.
    const bend = MathUtils.clamp(-lookPitch * 0.62, -0.34, 0.72) * (swimming ? 0.45 : 1);
    this.head.updateWorldMatrix(true, false);
    this.eye.set(0, 0.132, 0.098).applyAxisAngle(NECK_PITCH_AXIS, bend)
      .applyMatrix4(this.head.matrixWorld);
    const dt = params.dtSec ?? 1 / 60;
    this.swimBlend = MathUtils.damp(this.swimBlend, Number(swimming), 14, dt);
    if (this.swimBlend > 0.001) {
      // Align the neutral swim pose to the waterline without cancelling the neck's movement.
      this.neutralEye.set(0, 0.132, 0.098).applyMatrix4(this.head.matrixWorld);
      this.rootOffset.set(feet.x, feet.y + SWIM_EYE_HEIGHT, feet.z)
        .sub(this.neutralEye).multiplyScalar(this.swimBlend);
      this.group.position.add(this.rootOffset);
      this.eye.add(this.rootOffset);
    }
    if (!swimming && this.swimBlend < .01) {
      const rootY = this.group.position.y;
      const headEye = this.eye.y - rootY;
      const crouching = isCrouching(params.posture);
      const desired = crouching ? getPlayerEyeHeight(params.posture) : headEye;
      if (crouching || this.crouchEye !== undefined) {
        const limit = getRaftHeadroom(construct, feet) - .09;
        this.crouchEye = Math.min(limit, MathUtils.damp(this.crouchEye ?? headEye, desired,
          desired < (this.crouchEye ?? headEye) ? 19 : 12, dt));
        this.eye.y = rootY + this.crouchEye;
        if (!crouching && Math.abs(this.crouchEye - headEye) < .004) this.crouchEye = undefined;
      }
    } else {
      this.crouchEye = undefined;
    }
    this.camera.position.copy(this.eye);
    setLocalAvatarTrunkVisible(this.group, !swimming && this.swimBlend < 0.5);
    this.group.visible = true;
  }

  public dispose(): void {
    this.group.removeFromParent();
    disposePlayerMesh(this.group);
  }
}
