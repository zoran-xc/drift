import { MathUtils, PerspectiveCamera, Plane } from 'three';
import type { AvatarDNA } from '@drift/shared';
import {
  applyAvatarDNA,
  createStylizedPlayerMesh,
  disposePlayerMesh,
  setPlayerHatVisible,
  updatePlayerLocomotionAnimation,
  type PlayerLocomotionParams,
} from './player-asset.js';

const EYE_CLEARANCE = 0.20;
const BODY_BEHIND_EYES = 0.23;
const CROUCH_BODY_BEHIND_EYES = 0.36;
const SWIM_BODY_DROP = 0.34;

export class FirstPersonBody {
  private readonly eyePlane = new Plane();
  private setback = BODY_BEHIND_EYES;
  private swimDrop = 0;
  public readonly group = createStylizedPlayerMesh({ firstPersonClipPlane: this.eyePlane });

  public constructor(private readonly camera: PerspectiveCamera) {
    this.group.name = 'first-person-body';
    this.group.visible = false;
  }

  public applyDNA(dna: AvatarDNA): void {
    applyAvatarDNA(this.group, dna);
    setPlayerHatVisible(this.group, false);
  }

  public update(feetY: number, params: PlayerLocomotionParams): void {
    const camera = this.camera;
    const yaw = camera.rotation.y;
    const swimming = params.posture === 'swim';
    const setback = swimming ? 0 : params.posture === 'crouch' ? CROUCH_BODY_BEHIND_EYES : BODY_BEHIND_EYES;
    const dt = params.dtSec ?? 1 / 60;
    // Lower the prone swim rig in the local view, and leave room for the low crouch eye.
    this.setback = MathUtils.damp(this.setback, setback, 18, dt);
    this.swimDrop = MathUtils.damp(this.swimDrop, swimming ? SWIM_BODY_DROP : 0, 18, dt);
    this.group.position.set(
      camera.position.x + Math.sin(yaw) * this.setback,
      feetY - this.swimDrop,
      camera.position.z + Math.cos(yaw) * this.setback,
    );
    this.group.rotation.y = yaw + Math.PI;
    // Clip body fragments before they can cover the view at the near plane in crouch/swim.
    camera.getWorldDirection(this.eyePlane.normal);
    this.eyePlane.constant = -this.eyePlane.normal.dot(camera.position) - EYE_CLEARANCE;
    updatePlayerLocomotionAnimation(this.group, params);
  }

  public dispose(): void {
    this.group.removeFromParent();
    disposePlayerMesh(this.group);
  }
}
