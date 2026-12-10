import {
  getConstructGridSize, getRaftBlockDimensions, getRaftBlockGridOffsetY,
  getShipCoreAddress, getShipFlagLocal, isRaftFoundation, RAFT_DECK_TOP_Y,
  type ConstructData, type Vec3,
} from '@drift/shared';

/** For the portrait only: a real flat deck tile, clear of the fixed flag and furniture. */
export function findRaftPreviewStand(ship: ConstructData, near?: Vec3): Vec3 | null {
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
      tiles.push({ x, y: RAFT_DECK_TOP_Y, z });
      centerX += x;
      centerZ += z;
    } else {
      const base = getRaftBlockGridOffsetY(gy, grid, block);
      const { bottom, top } = getRaftBlockDimensions(block.typeId, grid);
      if (base + bottom < RAFT_DECK_TOP_Y + 2 && base + top > RAFT_DECK_TOP_Y) occupied.add(`${gx},${gz}`);
    }
  }
  if (!tiles.length) return null;
  const cos = Math.cos(ship.yaw), sin = Math.sin(ship.yaw);
  const x = (near?.x ?? NaN) - ship.origin.x, z = (near?.z ?? NaN) - ship.origin.z;
  const preferredX = Number.isFinite(x) && Number.isFinite(z) ? x * cos - z * sin : centerX / tiles.length;
  const preferredZ = Number.isFinite(x) && Number.isFinite(z) ? x * sin + z * cos : centerZ / tiles.length;
  let best: Vec3 | null = null, score = Infinity;
  for (const tile of tiles) {
    const gx = Math.round(tile.x / grid), gz = Math.round(tile.z / grid);
    if ((gx === core?.gx && gz === core.gz) || occupied.has(`${gx},${gz}`)) continue;
    if (flag && Math.hypot(tile.x - flag.x, tile.z - flag.z) < .85) continue;
    const dist = (tile.x - preferredX) ** 2 + (tile.z - preferredZ) ** 2;
    if (dist >= score) continue;
    score = dist;
    best = tile;
  }
  return best;
}
