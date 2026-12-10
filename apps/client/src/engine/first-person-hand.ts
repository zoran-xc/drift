import * as THREE from 'three';
import type { AvatarDNA } from '@drift/shared';
import { alignGripSocket, FirstPersonGrip, gripAnchorForItem, hasItemGrip, VIEW_WRIST_OFFSET } from './first-person-grip.js';
import { COMPASS_NEEDLE_NAME } from './compass-model.js';
import { FEMALE_ANATOMY, MALE_ANATOMY } from './humanoid-anatomy.js';
import { createHeldItemVisual, type HeldItemVisual } from './player-gear.js';

const EQUIP_DURATION_SEC = 0.24;

const REFERENCE_TAN_FOV = Math.tan((75 * Math.PI) / 360);
const REFERENCE_ASPECT = 1.6;

/**
 * 第一人称右下角手持物品视图：
 * 前臂和握持点共享镜头坐标；世界空间的身体独立于它渲染，
 * 附带步行/奔跑/水下呼吸晃动与切换物品抬起过渡。
 */
export class FirstPersonHand {
  public readonly group = new THREE.Group();

  private readonly motionRoot = new THREE.Group();
  private readonly itemMount = new THREE.Group();
  private readonly gripFrame = new THREE.Group();
  private readonly grip = new FirstPersonGrip();
  private readonly wristShift = new THREE.Vector3();

  private compassHeading: number | null = null;
  private compassNeedle: THREE.Object3D | undefined;
  private currentItemId: string | null = null;
  private requestedItemId: string | null = null;
  private anatomy = MALE_ANATOMY;
  private heightScale = 1;
  private activeVisual: HeldItemVisual | null = null;
  private equipTimer = EQUIP_DURATION_SEC;
  private bobPhase = 0;
  private bobWeight = 0;
  private disposed = false;

  public constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.group.name = 'first-person-held-item';
    this.group.visible = false;
    this.group.add(this.motionRoot);

    this.gripFrame.name = 'first-person-grip-frame';
    this.gripFrame.add(this.grip.group, this.itemMount);
    this.motionRoot.add(this.gripFrame);
    this.setGripPose(false);
  }

  public applyDNA(dna: AvatarDNA): void {
    this.grip.applyDNA(dna);
    this.anatomy = dna.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY;
    this.heightScale = dna.proportions.heightScale;
    alignGripSocket(this.itemMount, this.currentItemId, this.anatomy, this.heightScale);
  }

  private setGripPose(holding: boolean): void {
    this.grip.setHeldItem(this.currentItemId);
    alignGripSocket(this.itemMount, this.currentItemId, this.anatomy, this.heightScale);
    if (this.currentItemId === 'tool_hammer') {
      this.gripFrame.rotation.set(.06, -.40, -.50);
    } else if (holding) {
      this.gripFrame.rotation.set(0.14, -0.46, -.43);
    } else {
      this.gripFrame.rotation.set(-0.04, -0.40, -0.46);
    }
    this.syncProjection();
  }

  public setHeldItem(itemId: string | null): void {
    itemId = hasItemGrip(itemId) ? itemId : null;
    if (this.disposed || this.requestedItemId === itemId) return;
    this.requestedItemId = itemId;
    if (!this.group.visible) {
      this.swapHeldItem(itemId);
      this.equipTimer = EQUIP_DURATION_SEC;
    } else if (this.equipTimer >= EQUIP_DURATION_SEC / 2) {
      // Reverse a raise into a lower without jumping to another arm position.
      this.equipTimer = EQUIP_DURATION_SEC - this.equipTimer;
    }
  }

  public setCompassHeading(heading: number | null): void {
    this.compassHeading = heading;
    const needle = this.compassNeedle;
    if (!needle) return;
    needle.visible = heading !== null;
    if (heading !== null) needle.rotation.z = -heading;
  }

  private swapHeldItem(itemId: string | null): void {
    if (this.currentItemId === itemId) return;
    this.currentItemId = itemId;
    this.compassNeedle = undefined;

    if (this.activeVisual) {
      this.itemMount.clear();
      this.activeVisual.dispose();
      this.activeVisual = null;
    }

    if (itemId) {
      const visual = createHeldItemVisual(itemId, false, true);
      this.activeVisual = visual;
      this.compassNeedle = visual.group.getObjectByName(COMPASS_NEEDLE_NAME);
      this.setCompassHeading(this.compassHeading);
      const point = gripAnchorForItem(itemId);
      visual.group.position.set(-point[0], -point[1], -point[2]);
      this.itemMount.add(visual.group);
    }
    this.setGripPose(Boolean(itemId));
  }

  public syncProjection(): void {
    // Keep the view-model in the same screen corner without changing the gameplay camera.
    const focalScale = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / REFERENCE_TAN_FOV;
    const holding = Boolean(this.currentItemId);
    const [x, y, z] = holding ? [.400, -.257, -.610] : [.464, -.309, -.600];
    // Keep the wrist framed without stretching the shared hand or the object.
    this.wristShift.set(...VIEW_WRIST_OFFSET).applyEuler(this.gripFrame.rotation);
    this.gripFrame.position.set(
      (x + this.wristShift.x) * focalScale * this.camera.aspect / REFERENCE_ASPECT - this.wristShift.x,
      (y + this.wristShift.y) * focalScale - this.wristShift.y,
      z,
    );
  }

  public update(
    dtSec: number,
    elapsedSec: number,
    moving: boolean,
    sprinting: boolean,
    underwater: boolean,
  ): void {
    if (this.disposed || !this.group.visible) return;
    const clampedDt = Math.min(Math.max(dtSec, 0), 0.05);

    const targetWeight = moving ? (sprinting ? 1.0 : 0.72) : 0;
    const blend = 1 - Math.exp(-10 * clampedDt);
    this.bobWeight += (targetWeight - this.bobWeight) * blend;

    const bobFreq = underwater ? 4.8 : sprinting ? 11.2 : 8.0;
    if (this.bobWeight > 0.01) {
      this.bobPhase += clampedDt * bobFreq;
    }

    const bobX = Math.sin(this.bobPhase) * 0.022 * this.bobWeight;
    const bobY = Math.abs(Math.cos(this.bobPhase)) * 0.02 * this.bobWeight;
    const idleBreathY = Math.sin(elapsedSec * 1.9) * 0.005;
    const idleBreathRot = Math.cos(elapsedSec * 1.3) * 0.012;

    if (this.equipTimer < EQUIP_DURATION_SEC) {
      this.equipTimer = Math.min(EQUIP_DURATION_SEC, this.equipTimer + clampedDt);
    }
    const t = this.equipTimer / EQUIP_DURATION_SEC;
    // Swap the hand pose and item together at the bottom, below the viewport.
    // The shared parent carries the whole arm and the grip contact up together.
    if (t >= .5) this.swapHeldItem(this.requestedItemId);
    const lowering = Math.sin(Math.PI * t) ** 2;
    const equipDropY = lowering * -.42;
    const equipTiltX = lowering * -.27;

    this.motionRoot.position.set(bobX, idleBreathY - bobY + equipDropY, 0);
    this.motionRoot.rotation.set(equipTiltX, 0, idleBreathRot - bobX * 1.1);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.grip.dispose();
    if (this.activeVisual) {
      this.itemMount.clear();
      this.activeVisual.dispose();
      this.activeVisual = null;
    }
  }
}
