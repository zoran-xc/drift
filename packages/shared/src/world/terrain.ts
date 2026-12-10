import { GAME_CONFIG } from '../config/game-config.js';

export type TerrainBiome = 'deep_sea' | 'shallow_sea' | 'island_shore' | 'island_highland';

export interface IslandSite {
  cellX: number;
  cellZ: number;
  centerX: number;
  centerZ: number;
  radius: number;
  peakHeight: number;
  hasBaseCoreSite: boolean;
}

const SECTOR_SIZE = 140;

function hash2D(seed: number, x: number, z: number): number {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(z, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(seed: number, x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const v00 = hash2D(seed, ix, iz);
  const v10 = hash2D(seed, ix + 1, iz);
  const v01 = hash2D(seed, ix, iz + 1);
  const v11 = hash2D(seed, ix + 1, iz + 1);

  const nx0 = v00 + (v10 - v00) * fx;
  const nx1 = v01 + (v11 - v01) * fx;
  return nx0 + (nx1 - nx0) * fz;
}

function fbm2D(seed: number, x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(seed + i * 101, x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/**
 * 计算某个海域扇区是否存在程序化岛屿。
 * 保证扇区 (0, 0) 内必定在距离原点 ~48m 处生成一座可见的新手锚岛，确保玩家出生即可望见陆地。
 */
export function getIslandAtSector(seed: number, sectorX: number, sectorZ: number): IslandSite | null {
  if (sectorX === 0 && sectorZ === 0) {
    return {
      cellX: 0,
      cellZ: 0,
      centerX: 42,
      centerZ: -44,
      radius: 26,
      peakHeight: 11,
      hasBaseCoreSite: true,
    };
  }

  const spawnChance = hash2D(seed + 17, sectorX, sectorZ);
  if (spawnChance < 0.42) return null;

  const ox = (hash2D(seed + 31, sectorX, sectorZ) - 0.5) * 0.55;
  const oz = (hash2D(seed + 53, sectorX, sectorZ) - 0.5) * 0.55;
  const radius = 18 + hash2D(seed + 71, sectorX, sectorZ) * 20;
  const peakHeight = 7 + hash2D(seed + 97, sectorX, sectorZ) * 12;

  return {
    cellX: sectorX,
    cellZ: sectorZ,
    centerX: (sectorX + 0.5 + ox) * SECTOR_SIZE,
    centerZ: (sectorZ + 0.5 + oz) * SECTOR_SIZE,
    radius,
    peakHeight,
    hasBaseCoreSite: spawnChance > 0.72,
  };
}

/**
 * 查询坐标附近的所有岛屿（3x3 扇区范围）
 */
export function getNearbyIslands(seed: number, x: number, z: number): IslandSite[] {
  const sx = Math.floor(x / SECTOR_SIZE);
  const sz = Math.floor(z / SECTOR_SIZE);
  const islands: IslandSite[] = [];

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const site = getIslandAtSector(seed, sx + dx, sz + dz);
      if (site) islands.push(site);
    }
  }
  return islands;
}

/**
 * 前后端共用的确定性地形高度函数。
 * 返回值 > SEA_LEVEL (0) 为陆地，< 0 为海底。
 */
export function getTerrainHeight(seed: number, x: number, z: number): number {
  const baseFloor = -7.5 + (fbm2D(seed + 7, x * 0.015, z * 0.015, 2) - 0.5) * 3.0;
  const islands = getNearbyIslands(seed, x, z);

  let maxIslandContribution = -999;

  for (const island of islands) {
    const dx = x - island.centerX;
    const dz = z - island.centerZ;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist > island.radius * 1.45) continue;

    const normalized = Math.min(1, dist / island.radius);
    const falloff = Math.pow(Math.max(0, 1 - normalized), 1.55);
    const detail = fbm2D(seed + 211, x * 0.055, z * 0.055, 3);
    const h = -3.0 + falloff * (island.peakHeight + 3.0) + (detail - 0.5) * 3.2 * falloff;

    if (h > maxIslandContribution) {
      maxIslandContribution = h;
    }
  }

  return Math.max(baseFloor, maxIslandContribution);
}

export function getBiomeAt(seed: number, x: number, z: number): TerrainBiome {
  const h = getTerrainHeight(seed, x, z);
  if (h >= GAME_CONFIG.SEA_LEVEL + 3.5) return 'island_highland';
  if (h >= GAME_CONFIG.SEA_LEVEL - 0.2) return 'island_shore';
  if (h >= GAME_CONFIG.SEA_LEVEL - 3.5) return 'shallow_sea';
  return 'deep_sea';
}
