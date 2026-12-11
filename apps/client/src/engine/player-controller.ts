import * as THREE from 'three';
import {
  getWaveHeight,
  resolveRaftMovement,
  RAFT_DECK_TOP_Y,
  type ConstructData,
  type PlayerMovePayload,
  type PlayerPosture,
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
  yaw: number;
  pitch: number;
}

const PITCH_LIMIT = 1.5;
const MOUSE_BASE_SENS = 0.0022;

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

  private pendingRaftContact: PlayerMovePayload['raftContact'];
  private pitch = 0;
  private underwater = false;
  private seq = 0;
  private readonly look = new THREE.Euler(0, 0, 0, 'YXZ');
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

  public setSurvivalWeakened(weakened: boolean): void { this.moveInput.survivalWeakened = weakened; }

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
    this.phys.airRaftVx = this.phys.airRaftVz = undefined;
    this.phys.leapingOutOfWater = false;
    this.phys.surfaceTreading = false;
    this.phys.climbNeedsRelease = false;
    this.phys.returnToCrouch = false;
    this.phys.swimSpaceHeld = false;
    this.phys.swimKickCooldownS = 0;
    this.phys.ladderKey = undefined;
    this.pendingRaftContact = undefined;
    this.phys.swimming = pose.y <= WATER_SURFACE_Y;
    this.phys.onRaft = !this.phys.swimming && pose.y >= RAFT_DECK_TOP_Y - 0.08;
    this.phys.posture = this.phys.swimming ? 'swim' : this.phys.onRaft ? 'stand' : 'jump';
    this.pitch = clampPitch(pose.pitch);
  }

  public getNetworkPose(construct: ConstructData | null): PlayerMovePayload {
    this.seq += 1;
    const raftContact = this.pendingRaftContact;
    this.pendingRaftContact = undefined;
    const origin = this.phys.onRaft ? construct?.origin : undefined;
    return {
      ...(origin ? { raftOrigin: { x: origin.x, z: origin.z } } : {}),
      x: this.phys.x,
      y: this.phys.y,
      z: this.phys.z,
      yaw: this.phys.yaw,
      pitch: this.pitch,
      posture: this.phys.posture,
      moving: this.phys.moving,
      sprinting: this.phys.sprinting,
      seq: this.seq,
      ...(raftContact ? { raftContact } : {}),
    };
  }

  public carryWithRaft(dx: number, dz: number): boolean {
    if (!this.phys.onRaft && !this.phys.ladderKey) return false;
    this.phys.x += dx;
    this.phys.z += dz;
    return true;
  }

  public getHudState(): LocalPlayerHudState {
    return {
      posture: this.phys.posture,
      onRaft: this.phys.onRaft,
      underwater: this.underwater,
      yaw: this.phys.yaw,
      pitch: this.pitch,
      x: this.phys.x,
      y: this.phys.y,
      z: this.phys.z,
    };
  }

  public update(dtSec: number, construct: ConstructData | null, raftVelocity?: { x: number; z: number }): void {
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
    this.moveInput.lookPitch = this.pitch;
    this.moveInput.crouchActive = this.inputEnabled && this.isCrouchActive();
    this.moveInput.sprintRequested = this.inputEnabled && this.isSprintActive();

    if (this.poseNeedsGroundCheck) {
      const support = resolveRaftMovement(construct, this.phys, { ...this.phys, y: this.phys.y - 0.01 });
      this.phys.onRaft = !this.phys.swimming && support.y > this.phys.y - 0.01;
      this.poseNeedsGroundCheck = false;
    }
    stepPlayerPhysics(this.phys, this.moveInput, dt, construct, raftVelocity);
    const hit = this.phys.raftContact;
    const old = this.pendingRaftContact;
    if (hit && (!old || Math.hypot(hit.x, hit.y, hit.z) > Math.hypot(old.x, old.y, old.z))) this.pendingRaftContact = hit;
  }

  public updateCamera(platformTilt: THREE.Quaternion, waveTime: number, waveScale: number): void {
    this.look.set(this.pitch, this.phys.yaw, 0);
    this.camera.quaternion.setFromEuler(this.look);
    if (!this.settings.controls.lockHorizon) this.camera.quaternion.premultiply(platformTilt);

    const eye = this.camera.position;
    const surfaceY = getWaveHeight(eye.x, eye.z, waveTime, waveScale);
    this.underwater = eye.y < surfaceY + (this.underwater ? 0.05 : -0.06);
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
        if (this.phys.returnToCrouch && this.phys.posture === 'crouch') {
          this.phys.returnToCrouch = false;
          this.crouchToggled = false;
        } else {
          this.crouchToggled = !this.crouchToggled;
        }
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
