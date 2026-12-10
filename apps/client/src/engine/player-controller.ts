import * as THREE from 'three';
import {
  GAME_CONFIG,
  getWaveHeight,
  getRaftDeckOffset,
  resolveRaftMovement,
  isPositionOverRaft,
  RAFT_DECK_TOP_Y,
  type ConstructData,
  type PlayerMovePayload,
  type PlayerPosture,
  type RaftWaveTransform,
  type UserSettings,
  stepPlayerPhysics,
  WATER_SURFACE_Y,
  type PlayerMoveInput,
  type PlayerPhysicsState,
} from '@drift/shared';

export interface LocalPlayerHudState {
  posture: PlayerPosture;
  onRaft: boolean;
  underwater: boolean;
  x: number;
  y: number;
  z: number;
}

const PITCH_LIMIT = 1.5;
const MOUSE_BASE_SENS = 0.0022;
const SWIM_EYE_HEIGHT = 1.22;
const CROUCH_EYE_OFFSET = 0.44;
const LAND_EYE_HEIGHT: number = GAME_CONFIG.PLAYER_EYE_HEIGHT;

function clampPitch(pitch: number): number {
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class FirstPersonController {
  private readonly domElement: HTMLElement;
  private readonly camera: THREE.PerspectiveCamera;
  private settings: UserSettings;

  private readonly heldCodes = new Set<string>();
  private inputEnabled = false;
  private sprintToggled = false;
  private crouchToggled = false;

  private readonly phys: PlayerPhysicsState = {
    x: 0.75,
    y: RAFT_DECK_TOP_Y,
    z: 0.75,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    onRaft: true,
    swimming: false,
    leapingOutOfWater: false,
    posture: 'stand',
    moving: false,
    sprinting: false,
  };
  private readonly moveInput: PlayerMoveInput = {
    forward: 0,
    strafe: 0,
    jumpHeld: false,
    crouchActive: false,
    sprintRequested: false,
  };

  private pitch = 0;
  private underwater = false;
  private seq = 0;
  private currentEyeHeight = LAND_EYE_HEIGHT;
  private currentCamRoll = 0;
  private poseNeedsGroundCheck = true;

  private onPointerLockChangeCb: ((locked: boolean) => void) | null = null;
  private disposed = false;

  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onPointerLockChangeBound: () => void;
  private readonly onWindowBlurBound: () => void;

  public constructor(
    domElement: HTMLElement,
    camera: THREE.PerspectiveCamera,
    initialSettings: UserSettings,
  ) {
    this.domElement = domElement;
    this.camera = camera;
    this.settings = initialSettings;

    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.handleKeyUp(e);
    this.onMouseMoveBound = (e) => this.handleMouseMove(e);
    this.onPointerLockChangeBound = () => {
      this.onPointerLockChangeCb?.(this.isPointerLocked());
    };
    this.onWindowBlurBound = () => {
      this.heldCodes.clear();
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onWindowBlurBound);
    document.addEventListener('mousemove', this.onMouseMoveBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
  }

  public applySettings(settings: UserSettings): void {
    this.settings = settings;
    if (!settings.controls.toggleSprint) this.sprintToggled = false;
    if (!settings.controls.toggleCrouch) this.crouchToggled = false;
  }

  public setInputEnabled(enabled: boolean): void {
    if (this.inputEnabled === enabled) return;
    this.inputEnabled = enabled;
    if (!enabled) {
      this.heldCodes.clear();
    }
  }

  public requestPointerLock(): void {
    if (this.disposed || this.isPointerLocked()) return;
    try {
      const result: unknown = this.domElement.requestPointerLock?.();
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        void (result as Promise<unknown>).catch(() => {});
      }
    } catch {
      // 忽略浏览器拒绝指针锁定的异常
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock?.();
    }
  }

  public isPointerLocked(): boolean {
    return document.pointerLockElement === this.domElement;
  }

  public setOnPointerLockChange(cb: (locked: boolean) => void): void {
    this.onPointerLockChangeCb = cb;
  }

  public setPose(pose: { x: number; y: number; z: number; yaw: number; pitch: number }): void {
    this.poseNeedsGroundCheck = true;
    this.phys.x = pose.x;
    this.phys.y = pose.y;
    this.phys.z = pose.z;
    this.phys.yaw = pose.yaw;
    this.phys.vx = 0;
    this.phys.vy = 0;
    this.phys.vz = 0;
    this.phys.leapingOutOfWater = false;
    this.phys.swimming = pose.y <= WATER_SURFACE_Y;
    this.phys.onRaft = !this.phys.swimming && pose.y >= RAFT_DECK_TOP_Y - 0.08;
    this.phys.posture = this.phys.swimming ? 'swim' : this.phys.onRaft ? 'stand' : 'jump';
    this.pitch = clampPitch(pose.pitch);
    this.currentEyeHeight = this.phys.swimming ? SWIM_EYE_HEIGHT : LAND_EYE_HEIGHT;
    this.currentCamRoll = 0;
  }

  public getNetworkPose(): PlayerMovePayload {
    this.seq += 1;
    return {
      x: this.phys.x,
      y: this.phys.y,
      z: this.phys.z,
      yaw: this.phys.yaw,
      pitch: this.pitch,
      posture: this.phys.posture,
      moving: this.phys.moving,
      sprinting: this.phys.sprinting,
      seq: this.seq,
    };
  }

  public getHudState(): LocalPlayerHudState {
    return {
      posture: this.phys.posture,
      onRaft: this.phys.onRaft,
      underwater: this.underwater,
      x: this.phys.x,
      y: this.phys.y,
      z: this.phys.z,
    };
  }

  public update(
    dtSec: number,
    elapsedSec: number,
    construct: ConstructData | null,
    waveTransform: RaftWaveTransform,
    waveTime = elapsedSec,
    waveScale = 1,
  ): number {
    const dt = Math.min(0.05, Math.max(0.0001, dtSec));
    const kb = this.settings.keyBindings;

    this.moveInput.forward = 0;
    this.moveInput.strafe = 0;
    this.moveInput.jumpHeld = false;
    if (this.inputEnabled) {
      if (this.heldCodes.has(kb.moveForward)) this.moveInput.forward += 1;
      if (this.heldCodes.has(kb.moveBackward)) this.moveInput.forward -= 1;
      if (this.heldCodes.has(kb.moveRight)) this.moveInput.strafe += 1;
      if (this.heldCodes.has(kb.moveLeft)) this.moveInput.strafe -= 1;
      this.moveInput.jumpHeld = this.heldCodes.has(kb.jumpSwimUp);
    }
    this.moveInput.crouchActive = this.inputEnabled && this.isCrouchActive();
    this.moveInput.sprintRequested = this.inputEnabled && this.isSprintActive();

    if (this.poseNeedsGroundCheck) {
      const support = resolveRaftMovement(construct, this.phys, { ...this.phys, y: this.phys.y - 0.01 });
      this.phys.onRaft = !this.phys.swimming && support.y > this.phys.y - 0.01;
      this.poseNeedsGroundCheck = false;
    }
    stepPlayerPhysics(this.phys, this.moveInput, dt, construct);
    const deckOffset = construct && !this.phys.swimming && isPositionOverRaft(
      construct, this.phys.x, this.phys.z, GAME_CONFIG.PLAYER_RADIUS + 0.15,
    ) ? getRaftDeckOffset(
      this.phys.x, this.phys.z, construct.origin.x, construct.origin.z, construct.yaw,
      this.phys.y - construct.origin.y, waveTransform,
    ) : 0;

    const targetEyeHeight =
      this.phys.posture === 'swim'
        ? SWIM_EYE_HEIGHT
        : this.phys.posture === 'crouch'
          ? LAND_EYE_HEIGHT - CROUCH_EYE_OFFSET
          : LAND_EYE_HEIGHT;
    this.currentEyeHeight += (targetEyeHeight - this.currentEyeHeight) * (1 - Math.exp(-14 * dt));

    const targetRoll = this.phys.onRaft ? waveTransform.roll * 0.35 : 0;
    this.currentCamRoll += (targetRoll - this.currentCamRoll) * (1 - Math.exp(-10 * dt));

    const camY = this.phys.y + this.currentEyeHeight + deckOffset;
    const surfaceY = getWaveHeight(this.phys.x, this.phys.z, waveTime, waveScale);
    this.underwater = camY < surfaceY + (this.underwater ? 0.05 : -0.06);

    this.camera.position.set(this.phys.x, camY, this.phys.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.phys.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = this.currentCamRoll;
    return this.phys.y + deckOffset;
  }

  private isSprintActive(): boolean {
    if (this.settings.controls.toggleSprint) return this.sprintToggled;
    return this.heldCodes.has(this.settings.keyBindings.sprint);
  }

  private isCrouchActive(): boolean {
    if (this.settings.controls.toggleCrouch) return this.crouchToggled;
    return this.heldCodes.has(this.settings.keyBindings.crouchDive);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.inputEnabled || isEditableTarget(e.target)) return;
    const kb = this.settings.keyBindings;

    if (!e.repeat && !this.heldCodes.has(e.code)) {
      if (e.code === kb.sprint && this.settings.controls.toggleSprint) {
        this.sprintToggled = !this.sprintToggled;
      }
      if (e.code === kb.crouchDive && this.settings.controls.toggleCrouch) {
        this.crouchToggled = !this.crouchToggled;
      }
    }

    this.heldCodes.add(e.code);
    if (e.code === kb.jumpSwimUp) {
      e.preventDefault();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.heldCodes.delete(e.code);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.inputEnabled || document.pointerLockElement !== this.domElement) return;
    const sens =
      MOUSE_BASE_SENS *
      this.settings.controls.mouseSensitivity *
      this.settings.controls.lookSensitivity;
    this.phys.yaw -= e.movementX * sens;
    this.pitch = clampPitch(this.pitch - e.movementY * sens);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.heldCodes.clear();
    this.exitPointerLock();

    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    document.removeEventListener('mousemove', this.onMouseMoveBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
  }
}
