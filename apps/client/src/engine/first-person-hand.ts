import * as THREE from 'three';
import { createHeldItemVisual, type HeldItemVisual } from './player-gear.js';

const EQUIP_DURATION_SEC = 0.16;

/**
 * 第一人称右下角手持物品视图：
 * 遵循「空手不显示手/身体/脚，手持物品时仅显示物品本身」的极简清晰原则，
 * 附带步行/奔跑/水下呼吸晃动与切换物品抬起过渡。
 */
export class FirstPersonHand {
  public readonly group = new THREE.Group();

  private readonly motionRoot = new THREE.Group();
  private readonly itemMount = new THREE.Group();

  private currentItemId: string | null = null;
  private activeVisual: HeldItemVisual | null = null;
  private equipTimer = EQUIP_DURATION_SEC;
  private bobPhase = 0;
  private bobWeight = 0;
  private disposed = false;

  public constructor() {
    this.group.name = 'first-person-held-item';
    this.group.visible = false;
    this.group.add(this.motionRoot);

    this.itemMount.position.set(0.34, -0.24, -0.54);
    this.itemMount.rotation.set(0.14, -0.46, 0.06);
    this.itemMount.scale.setScalar(1.06);
    this.itemMount.visible = false;
    this.motionRoot.add(this.itemMount);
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
      this.itemMount.add(visual.group);
      this.itemMount.visible = true;
    } else {
      this.itemMount.visible = false;
    }

    this.equipTimer = 0;
  }

  public update(
    dtSec: number,
    elapsedSec: number,
    moving: boolean,
    sprinting: boolean,
    underwater: boolean,
  ): void {
    if (this.disposed || !this.group.visible || !this.activeVisual) return;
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
    const equipDropY = (1 - easeOut) * -0.22;
    const equipTiltX = (1 - easeOut) * -0.32;

    this.motionRoot.position.set(bobX, idleBreathY - bobY + equipDropY, 0);
    this.motionRoot.rotation.set(equipTiltX, 0, idleBreathRot - bobX * 1.1);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.activeVisual) {
      this.itemMount.clear();
      this.activeVisual.dispose();
      this.activeVisual = null;
    }
  }
}
