import {
  getConstructGridSize, getRaftBlockDimensions, getRaftBlockGridOffsetY,
  isRaftFoundation, RAFT_DECK_TOP_Y,
} from './raft-collision.js';
import { getRaftBuildEntry } from '../registries/raft-build-catalog.js';
import { getShipCoreAddress, getShipFlagLocal } from './ship-core.js';
import { GAME_CONFIG } from '../config/game-config.js';
import type { ConstructData, Vec3 } from '../types/world.js';

/** Shared local deck position for previews and new players. Occupants are in world space. */
export function findClearRaftStand(ship: ConstructData, near?: Vec3, occupants: readonly Vec3[] = []): Vec3 | null {
  const grid = getConstructGridSize(ship);
  const flag = getShipFlagLocal(ship);
  const core = getShipCoreAddress(ship);
  const tiles: Vec3[] = [];
  const occupied = new Set<string>();
  let centerX = 0, centerZ = 0;
  for (const [cell, block] of Object.entries(ship.blocks)) {
    const [gx = NaN, gy = NaN, gz = NaN] = cell.split(',').map(Number);
    if (![gx, gy, gz].every(Number.isSafeInteger)) continue;
    if (gy === 0 && isRaftFoundation(block.typeId)) {
      const x = gx * grid, z = gz * grid;
      if (getRaftBuildEntry(block.typeId)?.shape==='tri-deck') continue;
      tiles.push({ x, y: RAFT_DECK_TOP_Y, z });
      centerX += x;
      centerZ += z;
    } else if (!cell.includes(',edge-') && !cell.endsWith(',post') && !cell.includes(',beam-') && !cell.endsWith(',roof')) {
      const base = getRaftBlockGridOffsetY(gy, grid, block);
      const { bottom, top } = getRaftBlockDimensions(block.typeId, grid);
      if (base + bottom < RAFT_DECK_TOP_Y + GAME_CONFIG.PLAYER_HEIGHT && base + top > RAFT_DECK_TOP_Y) occupied.add(`${gx},${gz}`);
    }
  }
  if (!tiles.length) return null;
  const cos = Math.cos(ship.yaw), sin = Math.sin(ship.yaw);
  const x = (near?.x ?? NaN) - ship.origin.x, z = (near?.z ?? NaN) - ship.origin.z;
  const preferredX = Number.isFinite(x) && Number.isFinite(z) ? x * cos - z * sin : centerX / tiles.length;
  const preferredZ = Number.isFinite(x) && Number.isFinite(z) ? x * sin + z * cos : centerZ / tiles.length;
  const people = occupants.filter(p => Math.abs(p.y - ship.origin.y - RAFT_DECK_TOP_Y) < GAME_CONFIG.PLAYER_HEIGHT)
    .map(p => ({ x: (p.x - ship.origin.x) * cos - (p.z - ship.origin.z) * sin,
      z: (p.x - ship.origin.x) * sin + (p.z - ship.origin.z) * cos }));
  let best: Vec3 | null = null, score = Infinity, bestTight = true;
  for (const tile of tiles) {
    const gx = Math.round(tile.x / grid), gz = Math.round(tile.z / grid);
    if ((gx === core?.gx && gz === core.gz) || occupied.has(`${gx},${gz}`)) continue;
    const flagDistance = flag ? Math.hypot(tile.x - flag.x, tile.z - flag.z) : Infinity;
    if (flagDistance < .65 || people.some(p => Math.hypot(p.x - tile.x, p.z - tile.z) < 2 * GAME_CONFIG.PLAYER_RADIUS)) continue;
    // Prefer the roomier diagonal on small rafts, then the nearest other clear board.
    const tight = flagDistance < .85;
    if (tight && !bestTight) continue;
    const dist = (tile.x - preferredX) ** 2 + (tile.z - preferredZ) ** 2;
    if (tight === bestTight && (dist > score ||
        (dist === score && best && (tile.x > best.x || (tile.x === best.x && tile.z >= best.z))))) continue;
    bestTight = tight;
    score = dist;
    best = tile;
  }
  return best;
}

export function getInitialRaftSpawnPoint(ship?: ConstructData | null, occupants: readonly Vec3[] = []): Vec3 {
  if (!ship) return { x: 0, y: GAME_CONFIG.SEA_LEVEL, z: 0 };
  const cos = Math.cos(ship.yaw), sin = Math.sin(ship.yaw);
  const local = findClearRaftStand(ship, undefined, occupants);
  if (local) return {
    x: ship.origin.x + local.x * cos + local.z * sin,
    y: ship.origin.y + local.y,
    z: ship.origin.z - local.x * sin + local.z * cos,
  };
  // If an old raft is entirely obstructed, enter the water beside it, not on a prop.
  const grid = getConstructGridSize(ship);
  let outside = 0;
  for (const key of Object.keys(ship.blocks)) {
    const gx = Number(key.split(',')[0]);
    if (Number.isSafeInteger(gx)) outside = Math.min(outside, gx * grid);
  }
  outside -= grid / 2 + GAME_CONFIG.PLAYER_RADIUS * 2;
  return { x: ship.origin.x + outside * cos, y: GAME_CONFIG.SEA_LEVEL, z: ship.origin.z - outside * sin };
}
