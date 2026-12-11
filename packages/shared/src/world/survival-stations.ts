import type { BlockData, ConstructData, Vec3 } from '../types/world.js';
import type { PlayerPosture } from '../protocol/messages.js';
import { getAimedRaftBlock } from './raft-building.js';
import { getPlayerEyeHeight } from './raft-collision.js';

export const CUP = { empty: 'plastic_cup', salt: 'plastic_cup_salt', fresh: 'plastic_cup_fresh' } as const;
export const PURIFIER = 'simple_purifier';
export const GRILL = 'simple_grill';
export const FUEL_SECONDS = 50;
export const PURIFY_SECONDS = 45;
export const GRILL_SECONDS = 25;
export const COOKED_FOOD = { raw_potato: 'cooked_potato', raw_beet: 'cooked_beet' } as const;
export type RawFood = keyof typeof COOKED_FOOD;
export type StationFood = RawFood | typeof COOKED_FOOD[RawFood];

export const isStation = (id: string) => id === PURIFIER || id === GRILL;
export const isRawFood = (id: unknown): id is RawFood => typeof id === 'string' && Object.hasOwn(COOKED_FOOD, id);
const isFood = (id: unknown): id is StationFood => isRawFood(id) || id === 'cooked_potato' || id === 'cooked_beet';
const bounded = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0;
export function getStationState(block: BlockData) {
  const m = block.meta;
  const water = m?.water === 'salt' || m?.water === 'fresh' ? m.water : 'empty';
  const food = isFood(m?.food) ? m.food : null;
  const fuel = bounded(m?.fuel, block.typeId === PURIFIER ? FUEL_SECONDS : 2 * FUEL_SECONDS);
  const progress = bounded(m?.progress, block.typeId === PURIFIER ? PURIFY_SECONDS : GRILL_SECONDS);
  const burning = fuel > 0 && (block.typeId === PURIFIER ? water === 'salt' : isRawFood(food));
  return { water, food, fuel, progress, burning };
}

export type SurvivalAction = 'scoop' | 'pour' | 'fill' | 'fuel' | 'load' | 'take';
export interface SurvivalTarget { action: SurvivalAction; key?: string }
export type SurvivalAim = Vec3 & { yaw: number; pitch: number; posture?: PlayerPosture };

export function getSurvivalTarget(raft: ConstructData, player: SurvivalAim, held: string | undefined): SurvivalTarget | null {
  const hit = getAimedRaftBlock(raft, player);
  const eyeY = player.y + getPlayerEyeHeight(player.posture);
  if (hit && isStation(hit.block.typeId)) {
    if (hit.distance > 3.5) return null;
    const { water, food, fuel } = getStationState(hit.block);
    const key = hit.key;
    if (hit.block.typeId === PURIFIER) {
      if (held === CUP.salt && water === 'empty') return { key, action: 'pour' };
      if (held === CUP.empty && water === 'fresh') return { key, action: 'fill' };
      if (held === 'plank' && water === 'salt' && fuel <= 5) return { key, action: 'fuel' };
    } else {
      if (held === 'plank' && fuel <= FUEL_SECONDS) return { key, action: 'fuel' };
      if (!food && isRawFood(held)) return { key, action: 'load' };
      if (food && !isRawFood(food) && held !== 'plank') return { key, action: 'take' };
    }
    return null;
  }
  if (held !== CUP.empty || Math.sin(player.pitch) >= -.01 || eyeY <= 0) return null;
  const range = eyeY / -Math.sin(player.pitch);
  const blockRange = hit ? hit.distance : Infinity;
  return range <= 3.5 && range < blockRange ? { action: 'scoop' } : null;
}
