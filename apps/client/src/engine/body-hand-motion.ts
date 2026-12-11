import { MathUtils } from 'three';
import { PLASTIC_HOOK_ID } from '@drift/shared';
import { hasItemGrip } from './first-person-grip.js';
import { setPlayerEmptyFist, setPlayerHeldItem, setPlayerPickupGrasp } from './player-asset.js';
import type { PlayerAnimRig } from './player-animation.js';
import type { Group } from 'three';

export type BodyHandAction = 'pickup' | 'interact';

type State =
  | { phase: 'ready' }
  | { phase: 'stow' | 'draw' | 'raise'; time: number }
  | { phase: 'pickup' | 'interact'; time: number; left: boolean; onContact?: () => void };

const REACH_STORAGE = .19;
const RAISE = .16;
const PICKUP = .52;
const USE = .46;
const HAMMER = 'tool_hammer';
const ease = (t: number) => MathUtils.smoothstep(t, 0, 1);
const envelope = (t: number, peak: number) => t < peak ? ease(t / peak) : 1 - ease((t - peak) / (1 - peak));

/** One rendered item, one latest selection and one upper-body action. Inventory remains authoritative. */
export class BodyHandMotion {
  private current: string | null = null;
  private wanted: string | null = null;
  private state: State = { phase: 'ready' };
  private readonly rig: PlayerAnimRig;

  public constructor(private readonly body: Group) {
    this.rig = body.userData.playerRig as PlayerAnimRig;
  }

  public select(item: string | null, immediate = false): void {
    this.wanted = hasItemGrip(item) ? item : null;
    if (immediate) {
      this.attach(this.wanted);
      this.state = { phase: 'ready' };
    }
  }

  public play(action: BodyHandAction, onContact?: () => void): boolean {
    if (this.state.phase !== 'ready' || this.wanted !== this.current) return false;
    this.state = { phase: action, time: 0, left: action === 'pickup' && this.current !== null, onContact };
    return true;
  }

  public update(dt: number, swimming: boolean, lookPitch: number, blocked = false): void {
    let state = this.state;
    setPlayerEmptyFist(this.body, !blocked && !swimming && !this.current && state.phase === 'interact');
    // Stay on the current stroke/locomotion while water or incapacitation blocks gestures.
    if (blocked || swimming) {
      this.attach(this.wanted);
      this.state = { phase: 'ready' };
      setPlayerPickupGrasp(this.body, false, 0);
      return;
    }
    if (state.phase === 'ready' && this.wanted !== this.current) {
      state = this.state = { phase: this.current ? 'stow' : 'draw', time: 0 };
    }
    if (state.phase === 'ready') return;
    const step = MathUtils.clamp(dt, 0, .08);
    const previousTime = state.time;
    state.time += step;
    const { phase, time } = state;
    if (phase === 'pickup' || phase === 'interact') {
      if (!('left' in state)) return;
      if (phase === 'interact' && this.wanted !== this.current) {
        // Stop a swing with the selected prop no longer matching the inventory.
        this.state = { phase: this.current ? 'stow' : 'draw', time: 0 };
        return;
      }
      const pickup = phase === 'pickup';
      const strike = !pickup && this.current === HAMMER;
      const duration = pickup ? PICKUP : USE;
      const t = Math.min(1, time / duration);
      const left = state.left;
      const contactTime = duration * (strike ? .61 : pickup ? .53 : .46);
      if (previousTime < contactTime && time >= contactTime) state.onContact?.();
      const arm = left ? this.rig.leftArmPivot : this.rig.rightArmPivot;
      const forearm = left ? this.rig.leftForearmPivot : this.rig.rightForearmPivot;
      const lift = MathUtils.clamp(lookPitch, -.95, .95);
      if (strike) {
        const recoil = .38;
        const hit = .61;
        const backswing = -1.20 + lift * -.36;
        const contact = -.78 - lift * .64;
        const base = arm.rotation.x;
        arm.rotation.x = t < recoil ? MathUtils.lerp(base, backswing, ease(t / recoil))
          : t < hit ? MathUtils.lerp(backswing, contact, ease((t - recoil) / (hit - recoil)))
            : MathUtils.lerp(contact, base, ease((t - hit) / (1 - hit)));
        const swing = envelope(t, recoil);
        arm.rotation.z -= .15 * swing;
        forearm.rotation.x = MathUtils.lerp(forearm.rotation.x, -.21 - .85 * (1 - ease((t - recoil) / (hit - recoil))), envelope(t, hit));
      } else {
        const reach = envelope(t, pickup ? .53 : .46);
        arm.rotation.x = MathUtils.lerp(arm.rotation.x, (pickup ? -1.17 : -1.00) - lift * .68, reach);
        arm.rotation.y += (left ? -.18 : .18) * reach;
        forearm.rotation.x = MathUtils.lerp(forearm.rotation.x, -.24, reach);
        if (pickup) setPlayerPickupGrasp(this.body, left, envelope(t, .58));
      }
      if (t >= 1) {
        this.state = { phase: 'ready' };
        setPlayerPickupGrasp(this.body, false, 0);
      }
      return;
    }

    const rear = phase === 'raise' ? 1 - ease(time / RAISE) : ease(time / REACH_STORAGE);
    const arm = this.rig.rightArmPivot;
    arm.rotation.x = MathUtils.lerp(arm.rotation.x, .55, rear);
    arm.rotation.z = MathUtils.lerp(arm.rotation.z, -.22, rear);
    const forearm = this.rig.rightForearmPivot;
    forearm.rotation.x = MathUtils.lerp(forearm.rotation.x, -.90, rear);
    if (phase !== 'raise' && time >= REACH_STORAGE) {
      this.attach(phase === 'stow' ? null : this.wanted);
      this.state = phase === 'stow' && this.wanted
        ? { phase: 'draw', time: REACH_STORAGE }
        : { phase: 'raise', time: 0 };
    } else if (phase === 'raise' && time >= RAISE) {
      this.state = { phase: 'ready' };
    }
  }

  private get holdsHook(): boolean { return this.current === PLASTIC_HOOK_ID; }

  public settleRaisedArms(lookDown: number, hookActive: boolean, hookCharge: number, crouchHold: number): void {
    if (this.holdsHook && crouchHold > 0) {
      // The folded torso pitches the arms toward the deck. Lift the elbows
      // into a close carry before applying the same look-down follow.
      this.rig.leftArmPivot.rotation.x -= .38 * crouchHold;
      this.rig.leftForearmPivot.rotation.x -= .10 * crouchHold;
      if (!hookActive) {
        const ready = crouchHold * (1 - Math.min(1, hookCharge));
        this.rig.rightArmPivot.rotation.x -= .50 * ready;
        this.rig.rightForearmPivot.rotation.x -= .12 * ready;
      }
    }
    if (lookDown <= 0) return;
    // Cancel the torso/camera lift in screen space without folding the elbow backwards.
    const lower = (left: boolean, weight: number) => {
      const shoulder = left ? this.rig.leftArmPivot : this.rig.rightArmPivot;
      const elbow = left ? this.rig.leftForearmPivot : this.rig.rightForearmPivot;
      shoulder.rotation.x += Math.min(lookDown * .99 * weight, Math.max(0, .26 - shoulder.rotation.x));
      elbow.rotation.x += Math.min(lookDown * .24 * weight, Math.max(0, -.06 - elbow.rotation.x));
    };
    if (this.holdsHook) {
      lower(true, 1);
      // The released hook's follow-through and charged backswing stay authored.
      if (!hookActive) lower(false, 1.38 * (1 - Math.min(1, hookCharge)));
    } else {
      const action = this.state.phase === 'pickup' || this.state.phase === 'interact' ? this.state : null;
      if (this.current || action) {
        lower(false, action ? action.left ? 1 : .24 : this.state.phase === 'ready' ? 1 : .36);
      }
      if (action?.left) lower(true, .24);
    }
  }

  private attach(item: string | null): void {
    if (this.current === item) return;
    this.current = item;
    setPlayerHeldItem(this.body, item);
  }
}
