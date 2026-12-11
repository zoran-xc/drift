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
  updatePlayerHookHands,
  getPlayerHookRopeOrigin,
  type PlayerLocomotionParams,
} from './player-asset.js';
import type { PlayerAnimRig } from './player-animation.js';
import { BodyHandMotion, type BodyHandAction } from './body-hand-motion.js';

const NECK_PITCH_AXIS = new Vector3(1, 0, 0);

export class FirstPersonBody {
  private readonly eye = new Vector3();
  private readonly neutralEye = new Vector3();
  private readonly rootOffset = new Vector3();
  private readonly yawRotation = new Quaternion();
  private readonly platformEuler = new Euler(0, 0, 0, 'YXZ');
  public readonly platformTilt = new Quaternion();
  private readonly targetTilt = new Quaternion();
  public readonly group = createStylizedPlayerMesh({ firstPerson: true });
  private readonly head = getPlayerHeadPivot(this.group);
  private readonly hands = new BodyHandMotion(this.group);
  private readonly rig = this.group.userData.playerRig as PlayerAnimRig;
  private lookDown = 0;
  private crouchHold = 0;
  private readonly settleHands = () => this.hands.settleRaisedArms(this.lookDown, this.hookActive, this.hookCharge, this.crouchHold);
  private swimBlend = 0;
  private deckOffset = 0;
  private departingDeckOffset = 0;
  private deckAttached = false;
  private crouchEye: number | undefined;
  public hookCharge = 0;
  public hookActive = false;

  public getHookRopeOrigin(out: Vector3, direction?: Vector3): boolean { return getPlayerHookRopeOrigin(this.group, out, direction); }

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
    const wasAttached = this.deckAttached;
    this.deckAttached = false;
    const dt = params.dtSec ?? 1 / 60;
    this.targetTilt.identity();
    if (construct && params.onRaft && !swimming && isPositionOverRaft(
      construct, feet.x, feet.z, GAME_CONFIG.PLAYER_RADIUS + 0.15,
    )) {
      const deckY = getRaftDeckOffset(
        feet.x, feet.z, construct.origin.x, construct.origin.z, construct.yaw,
        feet.y - construct.origin.y, wave,
      );
      this.deckAttached = true;
      this.deckOffset = wasAttached ? deckY : MathUtils.damp(this.deckOffset, deckY, 24, dt);
      this.departingDeckOffset = this.deckOffset;
      this.platformEuler.set(wave.pitch, construct.yaw, wave.roll);
      this.targetTilt.setFromEuler(this.platformEuler);
      this.yawRotation.setFromEuler(this.platformEuler.set(0, -construct.yaw, 0));
      this.targetTilt.multiply(this.yawRotation);
    } else {
      // Carry the rendered takeoff height, not the moving deck below the airborne player.
      this.departingDeckOffset = MathUtils.damp(this.departingDeckOffset, 0, swimming ? 14 : 2, dt);
      this.deckOffset = this.departingDeckOffset;
    }
    this.group.position.y += this.deckOffset;
    this.platformTilt.slerp(this.targetTilt, -Math.expm1(-24 * dt));
    this.yawRotation.setFromEuler(this.platformEuler.set(0, yaw, 0));
    this.group.quaternion.copy(this.platformTilt).multiply(this.yawRotation);
    updatePlayerLocomotionAnimation(this.group, params);
    const followsLook = !swimming && !blocked;
    const lookTarget = followsLook ? Math.max(0, -lookPitch) : 0;
    this.lookDown = MathUtils.damp(this.lookDown, lookTarget, 18, dt);
    this.crouchHold = MathUtils.damp(this.crouchHold, Number(followsLook && params.posture === 'crouch'), 16, dt);
    // The hips/feet stay in the locomotion pose. Fold the lowest spine pivot,
    // leaving the neck to provide the rest of the eye's look-down arc.
    if (followsLook && params.posture !== 'crouch-low') {
      this.rig.bodyPivot.rotation.x += Math.min(.34, this.lookDown * .28) * (isCrouching(params.posture) ? .5 : 1);
    }
    this.hands.update(dt, swimming, lookPitch, blocked);
    updatePlayerHookHands(this.group, dt, blocked ? 0 : this.hookCharge, this.hookActive, swimming,
      followsLook ? this.settleHands : undefined);

    // Eye aim can rotate farther than the neck; only the neck portion moves the eye socket.
    const bend = MathUtils.clamp(-lookPitch * 0.62, -0.34, 0.72) * (swimming ? 0.45 : 1);
    this.head.updateWorldMatrix(true, false);
    this.eye.set(0, 0.132, 0.098).applyAxisAngle(NECK_PITCH_AXIS, bend)
      .applyMatrix4(this.head.matrixWorld);
    this.swimBlend = MathUtils.damp(this.swimBlend, Number(swimming), 14, dt);
    if (this.swimBlend > 0.001) {
      // Align the neutral swim pose to the waterline without cancelling the neck's movement.
      this.neutralEye.set(0, 0.132, 0.098).applyMatrix4(this.head.matrixWorld);
      this.rootOffset.set(feet.x, feet.y + getPlayerEyeHeight('swim'), feet.z)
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
