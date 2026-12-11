import { DAY_LENGTH_SEC, getPlayerEyeHeight, isSurvivalWeakened, SURVIVAL_DIFFICULTIES, type WorldDifficulty } from '@drift/shared';
import type { PlayerRoomState } from '../rooms/world-state.js';

const THIRST_PER_SEC = 100 / DAY_LENGTH_SEC;
const HUNGER_PER_SEC = THIRST_PER_SEC / 1.5;
const OXYGEN_PER_SEC = 100 / 60;
const OXYGEN_RECOVERY_PER_SEC = 100 / 4;

function damageAfterEmpty(amount: number, drain: number, seconds: number, damagePerSec: number): number {
  const exposed = seconds - amount / drain;
  // Treat roundoff at the exact expiry as zero, not a phantom first hit.
  return exposed > 1e-8 ? exposed * damagePerSec : 0;
}

export function advancePlayerSurvival(
  player: PlayerRoomState, difficulty: WorldDifficulty, seconds: number, waterHeight: number,
): void {
  if (player.life !== 'alive' || player.hp <= 0 || seconds <= 0) return;
  const multiplier = SURVIVAL_DIFFICULTIES[difficulty];
  if (!multiplier) {
    player.hunger = 100;
    player.thirst = 100;
    player.oxygen = 100;
    player.headUnderwater = false;
    return;
  }

  const effort = player.moving && player.posture === 'swim' ? 1.35 : 1;
  const sprint = player.moving && player.sprinting && player.posture !== 'swim';
  const hungerDrain = HUNGER_PER_SEC * multiplier * (sprint ? 1.5 : effort);
  const thirstDrain = THIRST_PER_SEC * multiplier * (sprint ? 1.7 : effort);
  let damage = damageAfterEmpty(player.hunger, hungerDrain, seconds, .5 * multiplier)
    + damageAfterEmpty(player.thirst, thirstDrain, seconds, .5 * multiplier);
  player.hunger = Math.max(0, player.hunger - hungerDrain * seconds);
  player.thirst = Math.max(0, player.thirst - thirstDrain * seconds);

  const headHeight = player.y + getPlayerEyeHeight(player.posture);
  player.headUnderwater = headHeight < waterHeight + (player.headUnderwater ? .05 : -.06);
  if (player.headUnderwater) {
    damage += damageAfterEmpty(player.oxygen, OXYGEN_PER_SEC, seconds, 1.5 * multiplier);
    player.oxygen = Math.max(0, player.oxygen - OXYGEN_PER_SEC * seconds);
  } else {
    player.oxygen = Math.min(100, player.oxygen + OXYGEN_RECOVERY_PER_SEC * seconds);
  }

  if (damage > 0) player.hp = Math.max(0, player.hp - damage);
  if (isSurvivalWeakened(player.hunger, player.thirst)) player.sprinting = false;
}
