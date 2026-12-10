import * as THREE from 'three';
import type { AvatarDNA } from '@drift/shared';
import { FirstPersonGrip, type FirstPersonGripPose } from './first-person-grip.js';
import { FEMALE_ANATOMY, MALE_ANATOMY } from './humanoid-anatomy.js';
import { createHeldItemVisual, type HeldItemVisual } from './player-gear.js';

const EQUIP_DURATION_SEC = 0.16;

// Contact point on the existing 3D item's surface, in its own model coordinates.
const GRIP_POINTS: Readonly<Record<string, readonly [number, number, number]>> = {
  tool_hammer: [0.012, -0.010, -0.056],
  plank: [0.057, -0.116, -0.117],
  plastic: [0.055, -0.020, -0.065],
  palm_leaf: [0.012, -0.035, -0.067],
  crate_block: [0.085, -0.095, 0.000],
  foundation_block: [0.085, -0.032, -0.020],
  pillar_block: [0.044, -0.042, -0.071],
};
const DEFAULT_GRIP_POINT = [0.012, -0.010, -0.056] as const;
const GRIP_POSES: Readonly<Record<string, FirstPersonGripPose>> = {
  tool_hammer: 'power', pillar_block: 'power',
  plastic: 'pinch', palm_leaf: 'pinch',
  plank: 'support', foundation_block: 'support', crate_block: 'support',
};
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

  private currentItemId: string | null = null;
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
    this.syncProjection();
  }

  public applyDNA(dna: AvatarDNA): void {
    const spec = dna.gender === 'female' ? FEMALE_ANATOMY : MALE_ANATOMY;
    const breadth = spec.handScale[0] * Math.sqrt(dna.proportions.shoulderWidth);
    const reach = (spec.forearmLen / MALE_ANATOMY.forearmLen) * dna.proportions.heightScale;
    this.grip.applyDNA(dna, breadth, reach);
  }

  private setGripPose(holding: boolean): void {
    this.grip.setPose(this.currentItemId ? GRIP_POSES[this.currentItemId] ?? 'power' : 'relaxed');
    if (holding) {
      this.gripFrame.position.set(0.400, -0.257, -0.610);
      this.gripFrame.rotation.set(0.14, -0.46, 0.06);
    } else {
      this.gripFrame.position.set(0.464, -0.309, -0.600);
      this.gripFrame.rotation.set(-0.04, -0.40, -0.19);
    }
  }

  public setHeldItem(itemId: string | null): void {
    if (this.disposed || this.currentItemId === itemId) return;
    this.currentItemId = itemId;

    if (this.activeVisual) {
      this.itemMount.clear();
      this.activeVisual.dispose();
      this.activeVisual = null;
    }

    if (itemId) {
      const visual = createHeldItemVisual(itemId, false);
      this.activeVisual = visual;
      const point = GRIP_POINTS[itemId] ?? DEFAULT_GRIP_POINT;
      visual.group.position.set(-point[0], -point[1], -point[2]);
      this.itemMount.add(visual.group);
    }
    this.setGripPose(Boolean(itemId));

    this.equipTimer = 0;
  }

  public syncProjection(): void {
    // Keep the view-model in the same screen corner without changing the gameplay camera.
    const focalScale = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / REFERENCE_TAN_FOV;
    this.motionRoot.scale.set(focalScale * this.camera.aspect / REFERENCE_ASPECT, focalScale, 1);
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
    const easeOut = 1 - (1 - t) * (1 - t);
    const equipDropY = this.activeVisual ? (1 - easeOut) * -0.22 : 0;
    const equipTiltX = this.activeVisual ? (1 - easeOut) * -0.32 : 0;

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
