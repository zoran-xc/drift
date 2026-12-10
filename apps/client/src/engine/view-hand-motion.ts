import * as THREE from 'three';
import motion from '../assets/first-person-motion.json';

type Movement = 'idle' | 'walk' | 'carry' | 'sprint';
export type ViewHandAction = 'pickup' | 'interact';

function clip(name: Movement | ViewHandAction): THREE.AnimationClip {
  const { time, position, quaternion } = motion[name];
  return new THREE.AnimationClip(name, -1, [
    new THREE.VectorKeyframeTrack('.position', time, position),
    new THREE.QuaternionKeyframeTrack('.quaternion', time, quaternion),
  ]);
}

const CLIPS = {
  idle: clip('idle'), walk: clip('walk'), carry: clip('carry'), sprint: clip('sprint'),
  pickup: clip('pickup'), interact: clip('interact'),
};

/** Imported wrist motion lives above the fixed hand/item socket in both mixer layers. */
export class ViewHandMotion {
  public readonly group = new THREE.Group();
  public readonly actionMount = new THREE.Group();
  private readonly movementMixer = new THREE.AnimationMixer(this.group);
  private readonly actionMixer = new THREE.AnimationMixer(this.actionMount);
  private movement: Movement = 'idle';
  private movementAction: THREE.AnimationAction;
  private currentAction: THREE.AnimationAction | null = null;

  public constructor() {
    this.group.name = 'view-hand-authored-motion';
    this.actionMount.name = 'view-hand-authored-action';
    this.group.add(this.actionMount);
    this.movementAction = this.movementMixer.clipAction(CLIPS.idle).play();
  }

  public play(action: ViewHandAction): void {
    if (this.currentAction?.isRunning()) return;
    const next = this.actionMixer.clipAction(CLIPS[action]);
    next.reset().setLoop(THREE.LoopOnce, 1).setEffectiveWeight(1).setEffectiveTimeScale(action === 'interact' ? 2.6 : 1).play();
    this.currentAction = next;
  }

  public get pickupGrasp(): number {
    const reach = this.currentAction;
    if (reach?.getClip() !== CLIPS.pickup || !reach.isRunning()) return 0;
    const progress = reach.time / CLIPS.pickup.duration;
    return THREE.MathUtils.smoothstep(progress, .10, .52) * (1 - THREE.MathUtils.smoothstep(progress, .72, .98));
  }

  public update(dt: number, moving: boolean, sprinting: boolean, holding: boolean, underwater: boolean): void {
    // No fabricated swim strokes; the imported idle breath is slowed in water.
    const next = !moving || underwater ? 'idle' : sprinting ? 'sprint' : holding ? 'carry' : 'walk';
    if (next !== this.movement) {
      const step = this.movementMixer.clipAction(CLIPS[next]).reset().setEffectiveWeight(1).play();
      const formerPhase = this.movementAction.time / this.movementAction.getClip().duration;
      if (this.movement !== 'idle' && next !== 'idle') step.time = step.getClip().duration * formerPhase;
      step.crossFadeFrom(this.movementAction, .14, false);
      this.movementAction = step;
      this.movement = next;
    }
    this.movementMixer.update(dt * (underwater ? .65 : 1));
    this.actionMixer.update(dt);
  }

  public dispose(): void {
    this.movementMixer.stopAllAction();
    this.movementMixer.uncacheRoot(this.group);
    this.actionMixer.stopAllAction();
    this.actionMixer.uncacheRoot(this.actionMount);
  }
}
