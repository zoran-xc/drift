import { GAME_CONFIG } from '../config/game-config.js';
import { getBlockDef, OLD_WOOD_DECK } from '../registries/blocks.js';
import { getItemDef } from '../registries/items.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { BlockData, ConstructData, Vec3 } from '../types/world.js';
import { getPlayerEyeHeight, getConstructGridSize, getRaftBlockDimensions, getRaftBlockGridOffsetY, isRaftFoundation, RAFT_DECK_TOP_Y } from './raft-collision.js';
import { isShipCoreCell, isShipFlagReservedCell } from './ship-core.js';

export const RAFT_HAMMER_ITEM = 'tool_hammer';
export const RAFT_BUILD_RECIPES = {
  deck: { item: 'plank', cost: 2, blockId: OLD_WOOD_DECK },
  deck_standard: { item: 'plank', cost: 4, blockId: 'foundation' },
  repair: { item: 'plank', cost: 1 },
  upgrade: { item: 'plastic', cost: 2 },
} as const;

export type RaftBuildKind = keyof typeof RAFT_BUILD_RECIPES | 'place';
export type RaftBuildRotation = BlockData['rotation'];
export interface RaftBuildTarget {
  kind: RaftBuildKind;
  gx: number;
  gz: number;
  rotation: RaftBuildRotation;
  gy?: number;
  /** Explicit downgrade (0) is supported by the authority; the current hammer UI only upgrades. */
  pontoonTarget?: 0 | 3;
}
export interface RaftBuildPlan { blockId: string; gy: number; item: string; cost: number }

export function pontoonMask(block: BlockData): number {
  return block.pontoons === 1 || block.pontoons === 2 || block.pontoons === 3 ? block.pontoons : 0;
}

export function getRaftBlockMaxHp(block: BlockData): number {
  return getBlockDef(block.typeId)?.maxHp ?? (isRaftFoundation(block.typeId) ? getBlockDef('foundation')!.maxHp : 100);
}

export function getPlaceableRaftBlock(itemId: string | null | undefined): string | null {
  const item = itemId ? getItemDef(itemId) : undefined;
  const block = item?.placeBlockId;
  return block && !isRaftFoundation(block) && getBlockDef(block) && !getBlockDef(block)?.isCore ? block : null;
}

export function getRaftBuildPlan(
  raft: ConstructData, target: RaftBuildTarget, player: Vec3, heldItemId?: string | null,
  occupants: readonly Vec3[] = [player],
): RaftBuildPlan | null {
  const { kind, gx, gz, rotation } = target;
  if (raft.kind !== 'ship' || !Number.isSafeInteger(gx) || !Number.isSafeInteger(gz)
    || ![0, 1, 2, 3].includes(rotation) || ![player.x, player.y, player.z].every(Number.isFinite)) return null;
  const size = getConstructGridSize(raft);
  const x = gx * size, z = gz * size;
  if (Math.hypot(x, z) > raft.radius || Math.abs(player.y - (raft.origin.y + RAFT_DECK_TOP_Y)) > 2) return null;
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  const worldX = raft.origin.x + c * x + s * z, worldZ = raft.origin.z - s * x + c * z;
  if (Math.hypot(worldX - player.x, worldZ - player.z) > 4.2) return null;
  const tile = raft.blocks[`${gx},0,${gz}`];
  const supported = tile && isRaftFoundation(tile.typeId);
  const full = () => Object.keys(raft.blocks).length >= GAME_CONFIG.MAX_RAFT_TILES;

  if (kind === 'place') {
    const blockId = getPlaceableRaftBlock(heldItemId);
    if (!heldItemId || !blockId || !supported || isShipFlagReservedCell(raft, gx, 1, gz) || raft.blocks[`${gx},1,${gz}`] || full()) return null;
    const { width, bottom, top } = getRaftBlockDimensions(blockId, size);
    if (occupants.some(p => {
      if (p.y >= raft.origin.y + top || p.y + GAME_CONFIG.PLAYER_HEIGHT <= raft.origin.y + bottom) return false;
      const dx = p.x - worldX, dz = p.z - worldZ;
      const distanceX = Math.max(0, Math.abs(dx * c - dz * s) - width / 2);
      const distanceZ = Math.max(0, Math.abs(dx * s + dz * c) - width / 2);
      return Math.hypot(distanceX, distanceZ) < GAME_CONFIG.PLAYER_RADIUS;
    })) return null;
    return { blockId, gy: 1, item: heldItemId, cost: 1 };
  }
  if (heldItemId !== RAFT_HAMMER_ITEM) return null;
  if (kind === 'repair') {
    const gy = target.gy ?? 0;
    if (!Number.isSafeInteger(gy) || Math.abs(gy) > 2 || isShipCoreCell(raft, gx, gy, gz)) return null;
    const block = raft.blocks[`${gx},${gy},${gz}`];
    const isWood = block && (isRaftFoundation(block.typeId) || block.typeId === 'crate' || block.typeId === 'pillar');
    return isWood && Number.isFinite(block.hp) && block.hp < getRaftBlockMaxHp(block)
      ? { blockId: block.typeId, gy, ...RAFT_BUILD_RECIPES.repair } : null;
  }
  if (kind === 'upgrade') {
    if (!supported || (target.gy ?? 0) !== 0) return null;
    const mask = pontoonMask(tile);
    const desired = target.pontoonTarget ?? 3;
    if ((desired !== 0 && desired !== 3) || mask === desired) return null;
    return { blockId: tile.typeId, gy: 0, item: RAFT_BUILD_RECIPES.upgrade.item,
      cost: desired === 0 ? 0 : RAFT_BUILD_RECIPES.upgrade.cost * (mask === 0 ? 2 : 1) };
  }
  if ((kind !== 'deck' && kind !== 'deck_standard') || tile || full()) return null;
  const adjacent = [[gx-1,gz],[gx+1,gz],[gx,gz-1],[gx,gz+1]].some(([nx,nz]) => {
    const neighbor = raft.blocks[`${nx},0,${nz}`];
    return neighbor && isRaftFoundation(neighbor.typeId);
  });
  return adjacent ? { gy: 0, ...RAFT_BUILD_RECIPES[kind] } : null;
}

export interface AimedRaftBlock { block: BlockData; gx: number; gy: number; gz: number }

/** Pick the first solid collision shape, including furniture that sits above the deck. */
export function getAimedRaftBlock(
  raft: ConstructData, player: Vec3 & { yaw: number; pitch: number; posture?: PlayerPosture },
): AimedRaftBlock | null {
  if (![player.x, player.y, player.z, player.yaw, player.pitch].every(Number.isFinite)) return null;
  const size = getConstructGridSize(raft), c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  const dx = player.x - raft.origin.x, dz = player.z - raft.origin.z;
  const origin = [dx * c - dz * s, player.y + getPlayerEyeHeight(player.posture) - raft.origin.y, dx * s + dz * c];
  const h = Math.cos(player.pitch), fx = -Math.sin(player.yaw) * h, fz = -Math.cos(player.yaw) * h;
  const direction = [fx * c - fz * s, Math.sin(player.pitch), fx * s + fz * c];
  let distance = 5.5, result: AimedRaftBlock | null = null;
  for (const [key, block] of Object.entries(raft.blocks)) {
    const [gx, gy, gz] = key.split(',').map(Number);
    if (gx === undefined || gy === undefined || gz === undefined || ![gx, gy, gz].every(Number.isSafeInteger)) continue;
    const {width, bottom, top} = getRaftBlockDimensions(block.typeId, size);
    const y = getRaftBlockGridOffsetY(gy, size, block);
    const half = width / 2;
    const low = [gx * size - half, y + bottom, gz * size - half];
    const high = [gx * size + half, y + top, gz * size + half];
    let enter = 0, leave = distance;
    for (let axis = 0; axis < 3; axis++) {
      const o = origin[axis]!, d = direction[axis]!, min = low[axis]!, max = high[axis]!;
      if (Math.abs(d) < 1e-8) {
        if (o < min || o > max) { leave = -1; break; }
      } else {
        const a = (min - o) / d, b = (max - o) / d;
        enter = Math.max(enter, Math.min(a, b));
        leave = Math.min(leave, Math.max(a, b));
      }
    }
    if (enter <= leave && enter < distance) {
      distance = enter;
      result = { block, gx, gy, gz };
    }
  }
  return result;
}

/** Geometric aim stays available when the action fails, for the invalid silhouette. */
export function getAimedRaftBuildTarget(
  raft: ConstructData, player: Vec3 & { yaw: number; pitch: number; posture?: PlayerPosture }, kind: RaftBuildKind,
  rotation: RaftBuildRotation = 0,
): RaftBuildTarget | null {
  if (kind === 'repair' || kind === 'upgrade') {
    const hit = getAimedRaftBlock(raft, player);
    if (hit) return { kind, gx: hit.gx, gy: kind === 'repair' ? hit.gy : 0, gz: hit.gz, rotation };
  }
  const down = -Math.sin(player.pitch);
  if (down < .16) return null;
  const distance = (player.y + getPlayerEyeHeight(player.posture) - raft.origin.y - RAFT_DECK_TOP_Y) / down;
  if (!Number.isFinite(distance) || distance <= 0 || distance > 5.5) return null;
  const flat = Math.cos(player.pitch) * distance;
  const relX = player.x - Math.sin(player.yaw) * flat - raft.origin.x;
  const relZ = player.z - Math.cos(player.yaw) * flat - raft.origin.z;
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  const size = getConstructGridSize(raft);
  const localX = (relX * c - relZ * s) / size;
  const localZ = (relX * s + relZ * c) / size;
  const gx = Math.floor(localX + .5), gz = Math.floor(localZ + .5);
  if (!Number.isFinite(gx) || !Number.isFinite(gz)) return null;
  const exact = { kind, gx, gz, rotation };
  if (kind !== 'deck' && kind !== 'deck_standard') return exact;
  if (getRaftBuildPlan(raft, exact, player, RAFT_HAMMER_ITEM)) return exact;

  // Aim can overlap a neighboring empty grid cell even when the center ray hits the deck.
  // Measure the distance to the cell edge, not the center, and keep the normal build rules.
  let best = exact, bestGap = .46;
  for (let x = gx - 1; x <= gx + 1; x++) {
    for (let z = gz - 1; z <= gz + 1; z++) {
      const gap = Math.hypot(Math.max(0, Math.abs(x-localX)-.5),
        Math.max(0, Math.abs(z-localZ)-.5));
      if (gap >= bestGap || (x === gx && z === gz)) continue;
      const candidate = { kind, gx: x, gz: z, rotation };
      if (!getRaftBuildPlan(raft, candidate, player, RAFT_HAMMER_ITEM)) continue;
      best = candidate;
      bestGap = gap;
    }
  }
  return best;
}
