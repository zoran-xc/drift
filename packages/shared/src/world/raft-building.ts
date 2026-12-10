import { GAME_CONFIG } from '../config/game-config.js';
import type { BlockData, ConstructData, Vec3 } from '../types/world.js';
import { getConstructGridSize, isRaftFoundation, RAFT_DECK_TOP_Y } from './raft-collision.js';

export const RAFT_BUILD_RECIPES = {
  deck: { item: 'plank', cost: 4 },
  pontoon: { item: 'plastic', cost: 2 },
} as const;

export type RaftBuildKind = keyof typeof RAFT_BUILD_RECIPES;
export interface RaftBuildTarget { kind: RaftBuildKind; gx: number; gz: number; side: 0 | 1 }

export function pontoonMask(block: BlockData): number {
  return block.pontoons === 1 || block.pontoons === 2 || block.pontoons === 3 ? block.pontoons : 0;
}

export function canBuildRaftPart(raft: ConstructData, target: RaftBuildTarget, player: Vec3): boolean {
  const { kind, gx, gz, side } = target;
  if (raft.kind !== 'ship' || !Number.isSafeInteger(gx) || !Number.isSafeInteger(gz)
    || (side !== 0 && side !== 1) || (kind !== 'deck' && kind !== 'pontoon')) return false;
  const size = getConstructGridSize(raft);
  const x = gx * size, z = gz * size;
  if (Math.hypot(x, z) > raft.radius || Math.abs(player.y - (raft.origin.y + RAFT_DECK_TOP_Y)) > 2) return false;
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  if (Math.hypot(raft.origin.x + c * x + s * z - player.x, raft.origin.z - s * x + c * z - player.z) > 4.2) return false;
  const tile = raft.blocks[`${gx},0,${gz}`];
  if (kind === 'pontoon') return !!tile && isRaftFoundation(tile.typeId) && !(pontoonMask(tile) & (1 << side));
  if (tile || Object.keys(raft.blocks).length >= GAME_CONFIG.MAX_RAFT_TILES) return false;
  return [[gx-1,gz],[gx+1,gz],[gx,gz-1],[gx,gz+1]].some(([x,z]) => {
    const neighbor = raft.blocks[`${x},0,${z}`];
    return !!neighbor && isRaftFoundation(neighbor.typeId);
  });
}

export function getAimedRaftBuildTarget(
  raft: ConstructData, player: Vec3 & { yaw: number; pitch: number }, kind: RaftBuildKind,
): RaftBuildTarget | null {
  const down = -Math.sin(player.pitch);
  if (down < .16) return null;
  const distance = (player.y + GAME_CONFIG.PLAYER_EYE_HEIGHT - raft.origin.y - RAFT_DECK_TOP_Y) / down;
  if (distance <= 0 || distance > 5.5) return null;
  const flat = Math.cos(player.pitch) * distance;
  const relX = player.x - Math.sin(player.yaw) * flat - raft.origin.x;
  const relZ = player.z - Math.cos(player.yaw) * flat - raft.origin.z;
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  const size = getConstructGridSize(raft);
  const x = (relX * c - relZ * s) / size;
  const gx = Math.floor(x + .5);
  const gz = Math.floor((relX * s + relZ * c) / size + .5);
  const target: RaftBuildTarget = { kind, gx, gz, side: x < gx ? 0 : 1 };
  return canBuildRaftPart(raft, target, player) ? target : null;
}
