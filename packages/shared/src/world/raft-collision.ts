import { GAME_CONFIG } from '../config/game-config.js';
import { BLOCK_REGISTRY, OLD_WOOD_DECK } from '../registries/blocks.js';
import type { BlockData, ConstructData, Vec3 } from '../types/world.js';

/** 木筏甲板顶部局部高度（与客户端木筏渲染几何对齐） */
export const RAFT_DECK_TOP_Y = 0.11;
const FOUNDATION_BOTTOM_Y = -0.09;
const CONTACT_EPSILON = 0.0000001;

export function isRaftFoundation(typeId: string): boolean {
  return typeId === OLD_WOOD_DECK || typeId === 'wood_foundation' || typeId === 'foundation';
}

export function getConstructGridSize(construct: ConstructData): number {
  return construct.gridSize === 1 ? GAME_CONFIG.BLOCK_SIZE : GAME_CONFIG.LEGACY_BLOCK_SIZE;
}

export function getRaftBlockDimensions(typeId: string, size: number = GAME_CONFIG.BLOCK_SIZE): { width: number; bottom: number; top: number } {
  if (isRaftFoundation(typeId)) {
    return { width: size, bottom: FOUNDATION_BOTTOM_Y, top: RAFT_DECK_TOP_Y };
  }
  const def = BLOCK_REGISTRY[typeId];
  const height = (def?.heightScale ?? 0.6) * size;
  return {
    width: typeId === 'pillar' ? 0.28 : size * (def?.widthScale ?? 0.62),
    bottom: RAFT_DECK_TOP_Y,
    top: RAFT_DECK_TOP_Y + height,
  };
}

/** Ground-mounted furniture uses layer 1 for occupancy but rests directly on the deck. */
export function getRaftBlockGridOffsetY(gy: number, size: number, block: BlockData): number {
  return gy === 1 && !isRaftFoundation(block.typeId) && block.meta?.deckMounted === true ? 0 : gy * size;
}

function distanceToInterval(value: number, min: number, max: number): number {
  return Math.max(min - value, value - max, 0);
}

/**
 * 判断局部坐标 (x, z) 及水平碰撞半径是否位于木筏底盘上方。
 * 严格在木筏局部坐标系内计算，与海浪视觉起伏解耦。
 */
export function isPositionOverRaft(
  construct: ConstructData | null | undefined,
  x: number,
  z: number,
  radius = GAME_CONFIG.PLAYER_RADIUS * 0.75,
): boolean {
  if (!construct) return false;
  const size = getConstructGridSize(construct);
  const half = size * 0.5;
  const dx = x - construct.origin.x;
  const dz = z - construct.origin.z;
  const cos = Math.cos(construct.yaw);
  const sin = Math.sin(construct.yaw);
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;

  const minGx = Math.floor((localX - radius + half) / size);
  const maxGx = Math.floor((localX + radius + half) / size);
  const minGz = Math.floor((localZ - radius + half) / size);
  const maxGz = Math.floor((localZ + radius + half) / size);

  for (let gx = minGx; gx <= maxGx; gx++) {
    for (let gz = minGz; gz <= maxGz; gz++) {
      const key = `${gx},0,${gz}`;
      if (construct.blocks[key]) {
        const tileMinX = gx * size - half;
        const tileMaxX = gx * size + half;
        const tileMinZ = gz * size - half;
        const tileMaxZ = gz * size + half;

        const closestX = Math.max(tileMinX, Math.min(localX, tileMaxX));
        const closestZ = Math.max(tileMinZ, Math.min(localZ, tileMaxZ));
        const dx = localX - closestX;
        const dz = localZ - closestZ;
        if (dx * dx + dz * dz <= radius * radius) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Sweep a vertical cylinder against the solid volumes in the raft's unpitched local grid. */
export function resolveRaftMovement(
  construct: ConstructData | null | undefined,
  from: Vec3,
  target: Vec3,
  radius: number = GAME_CONFIG.PLAYER_RADIUS,
  height: number = GAME_CONFIG.PLAYER_HEIGHT,
): Vec3 {
  if (!construct?.origin || !construct.blocks || !Number.isFinite(construct.yaw)) return target;
  const { x: ox, y: oy, z: oz } = construct.origin;
  const cos = Math.cos(construct.yaw);
  const sin = Math.sin(construct.yaw);
  const size = getConstructGridSize(construct);
  const x = (from.x - ox) * cos - (from.z - oz) * sin;
  const z = (from.x - ox) * sin + (from.z - oz) * cos;
  const y = from.y - oy;
  let nextX = (target.x - ox) * cos - (target.z - oz) * sin;
  let nextZ = (target.x - ox) * sin + (target.z - oz) * cos;
  let nextY = target.y - oy;
  const volumes = Object.entries(construct.blocks).flatMap(([key, block]) => {
    if (!block || typeof block.typeId !== 'string' || BLOCK_REGISTRY[block.typeId]?.solid === false) return [];
    const [gridX, gridY, gridZ] = key.split(',');
    const gx = Number(gridX);
    const gy = Number(gridY);
    const gz = Number(gridZ);
    if (!Number.isFinite(gx) || !Number.isFinite(gy) || !Number.isFinite(gz)) return [];
    const cx = gx * size;
    const cy = getRaftBlockGridOffsetY(gy, size, block);
    const cz = gz * size;
    const { width, bottom, top } = getRaftBlockDimensions(block.typeId, size);
    const half = width * 0.5;
    return [{
      minX: cx - half, maxX: cx + half,
      minY: cy + bottom, maxY: cy + top,
      minZ: cz - half, maxZ: cz + half,
    }];
  });

  // Sweep upwards first so a climbing player can clear the deck lip before moving in.
  if (nextY > y) {
    for (const volume of volumes) {
      const dx = distanceToInterval(x, volume.minX, volume.maxX);
      const dz = distanceToInterval(z, volume.minZ, volume.maxZ);
      if (dx * dx + dz * dz >= radius * radius - CONTACT_EPSILON) continue;
      const ceiling = volume.minY - height;
      if (y <= ceiling + CONTACT_EPSILON && nextY > ceiling) nextY = ceiling;
    }
  }
  const sideY = Math.max(y, nextY);
  // Resolve crossings only. A legacy pose already inside a block can still move out.
  for (const volume of volumes) {
    if (sideY >= volume.maxY - CONTACT_EPSILON || sideY + height <= volume.minY + CONTACT_EPSILON) continue;
    const gap = distanceToInterval(z, volume.minZ, volume.maxZ);
    if (gap >= radius) continue;
    const reach = Math.sqrt(radius * radius - gap * gap);
    const left = volume.minX - reach;
    const right = volume.maxX + reach;
    if (x <= left + CONTACT_EPSILON && nextX > left) nextX = Math.max(x, left);
    if (x >= right - CONTACT_EPSILON && nextX < right) nextX = Math.min(x, right);
  }
  for (const volume of volumes) {
    if (sideY >= volume.maxY - CONTACT_EPSILON || sideY + height <= volume.minY + CONTACT_EPSILON) continue;
    const gap = distanceToInterval(nextX, volume.minX, volume.maxX);
    if (gap >= radius - CONTACT_EPSILON) continue;
    const reach = Math.sqrt(radius * radius - gap * gap);
    const near = volume.minZ - reach;
    const far = volume.maxZ + reach;
    if (z <= near + CONTACT_EPSILON && nextZ > near) nextZ = Math.max(z, near);
    if (z >= far - CONTACT_EPSILON && nextZ < far) nextZ = Math.min(z, far);
  }
  if (nextY < y) {
    for (const volume of volumes) {
      const dx = distanceToInterval(nextX, volume.minX, volume.maxX);
      const dz = distanceToInterval(nextZ, volume.minZ, volume.maxZ);
      if (dx * dx + dz * dz >= radius * radius - CONTACT_EPSILON) continue;
      if (y >= volume.maxY - CONTACT_EPSILON && nextY < volume.maxY) nextY = volume.maxY;
    }
  }

  return {
    x: ox + nextX * cos + nextZ * sin,
    y: oy + nextY,
    z: oz - nextX * sin + nextZ * cos,
  };
}

/**
 * 计算木筏底盘的水平中心出生点，保证玩家初次登船稳定站在木筏中央。
 */
export function getRaftSpawnPoint(construct: ConstructData | null | undefined): Vec3 {
  if (!construct) {
    return { x: 0.5, y: RAFT_DECK_TOP_Y, z: 0.5 };
  }
  const size = getConstructGridSize(construct);
  let sumX = 0;
  let sumZ = 0;
  let count = 0;
  for (const key of Object.keys(construct.blocks)) {
    const parts = key.split(',');
    const gx = Number(parts[0]);
    const gy = Number(parts[1]);
    const gz = Number(parts[2]);
    if (gy === 0 && Number.isFinite(gx) && Number.isFinite(gz)) {
      sumX += gx * size;
      sumZ += gz * size;
      count += 1;
    }
  }
  if (count === 0) {
    return { x: construct.origin.x, y: construct.origin.y + RAFT_DECK_TOP_Y, z: construct.origin.z };
  }
  return {
    x: construct.origin.x + (sumX * Math.cos(construct.yaw) + sumZ * Math.sin(construct.yaw)) / count,
    y: construct.origin.y + RAFT_DECK_TOP_Y,
    z: construct.origin.z + (-sumX * Math.sin(construct.yaw) + sumZ * Math.cos(construct.yaw)) / count,
  };
}
