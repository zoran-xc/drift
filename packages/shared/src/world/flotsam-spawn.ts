import { GAME_CONFIG } from '../config/game-config.js';
import type { ConstructData, Vec3 } from '../types/world.js';
import type { FlotsamPosition } from './flotsam.js';
import { getConstructGridSize, isRaftFoundation, RAFT_DECK_TOP_Y } from './raft-collision.js';

export const FLOTSAM_SPAWN_CONFIG = {
  spawnRadius: 150,
  retentionRadius: 190,
  shipSafeRadius: 20,
  playerSafeRadius: 18,
  visibleRadius: 40,
  cellSize: 32,
  cellCap: 6,
  minSpawnSpacing: 5,
  roomCap: 64,
  unseenMs: 12_000,
  spawnIntervalMs: 1_000,
  /** A single raft/player group cannot consume the entire room's supply of slots. */
  nearbyTarget: 24,
} as const;

type Tile = [number, number];
export interface FlotsamObserver extends Vec3 {
  yaw: number;
  pitch: number;
  eyeHeight?: number;
  /** Vertical field of view, in degrees. */
  fov?: number;
  aspect?: number;
}

export interface FlotsamSpawnContext {
  ships: readonly ConstructData[];
  observers: readonly FlotsamObserver[];
  radius?: number;
}

export type FlotsamSpawnZone = 'outside' | 'near' | 'visible' | 'candidate';

function shipTiles(construct: ConstructData): Tile[] {
  if (construct.kind !== 'ship') return [];
  const tiles: Tile[] = [];
  for (const [key, block] of Object.entries(construct.blocks)) {
    if (!block || !isRaftFoundation(block.typeId)) continue;
    const [x, y, z] = key.split(',').map(Number);
    if (typeof x === 'number' && typeof z === 'number' && y === 0
        && Number.isSafeInteger(x) && Number.isSafeInteger(z)) tiles.push([x, z]);
  }
  return tiles;
}

function flagLocal(tiles: readonly Tile[], size: number): Vec3 | null {
  let selected: Tile | undefined;
  let nearest = Infinity;
  for (const tile of tiles) {
    const distance = (tile[0] - .5) ** 2 + (tile[1] - .5) ** 2;
    if (distance < nearest || (distance === nearest && selected &&
        (tile[0] < selected[0] || (tile[0] === selected[0] && tile[1] < selected[1])))) {
      nearest = distance;
      selected = tile;
    }
  }
  if (!selected) return null;
  const [x, z] = selected;
  return {
    x: (x + (x < .5 ? .32 : -.32)) * size,
    y: RAFT_DECK_TOP_Y,
    z: (z + (z < .5 ? .32 : -.32)) * size,
  };
}

export function getShipFlagLocal(construct: ConstructData): Vec3 | null {
  return flagLocal(shipTiles(construct), getConstructGridSize(construct));
}

function worldPoint(construct: ConstructData, local: Vec3, cos: number, sin: number): Vec3 {
  return {
    x: construct.origin.x + local.x * cos + local.z * sin,
    y: construct.origin.y + local.y,
    z: construct.origin.z - local.x * sin + local.z * cos,
  };
}

export function getShipFlagAnchor(construct: ConstructData): Vec3 | null {
  const local = getShipFlagLocal(construct);
  return local && worldPoint(construct, local, Math.cos(construct.yaw), Math.sin(construct.yaw));
}

export function getFlotsamCellKey(point: FlotsamPosition): string {
  const { cellSize } = FLOTSAM_SPAWN_CONFIG;
  return `${Math.floor(point.x / cellSize)},${Math.floor(point.z / cellSize)}`;
}

function distanceSquared(a: FlotsamPosition, b: FlotsamPosition): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

function watchFrustum(observer: FlotsamObserver): (point: FlotsamPosition) => boolean {
  const cos = Math.cos(observer.yaw), sin = Math.sin(observer.yaw);
  const cp = Math.cos(observer.pitch), sp = Math.sin(observer.pitch);
  const tanY = Math.tan((observer.fov ?? 75) * Math.PI / 360);
  const tanX = tanY * (observer.aspect ?? 16 / 9);
  const y = GAME_CONFIG.SEA_LEVEL - observer.y - (observer.eyeHeight ?? GAME_CONFIG.PLAYER_EYE_HEIGHT);
  const radiusSq = FLOTSAM_SPAWN_CONFIG.visibleRadius ** 2;
  return point => {
    const x = point.x - observer.x, z = point.z - observer.z;
    if (x * x + y * y + z * z > radiusSq) return false;
    const heading = -x * sin - z * cos;
    const depth = heading * cp + y * sp;
    return depth > 0 && Math.abs(x * cos - z * sin) <= depth * tanX
      && Math.abs(y * cp - heading * sp) <= depth * tanY;
  };
}

export function createFlotsamSpawnRules(context: FlotsamSpawnContext) {
  const config = FLOTSAM_SPAWN_CONFIG;
  const radius = context.radius ?? config.spawnRadius;
  const retainRadius = radius + config.retentionRadius - config.spawnRadius;
  const ships = context.ships.flatMap(construct => {
    const tiles = shipTiles(construct);
    const size = getConstructGridSize(construct);
    const local = flagLocal(tiles, size);
    if (!local) return [];
    const cos = Math.cos(construct.yaw), sin = Math.sin(construct.yaw);
    const flag = worldPoint(construct, local, cos, sin);
    // Quick hull envelope reject, then test real deck tile edges for irregular vessels.
    const hullReach = tiles.reduce((reach, [x, z]) =>
      Math.max(reach, Math.hypot(x * size - local.x, z * size - local.z) + size * Math.SQRT1_2), 0);
    const near = (point: FlotsamPosition) => {
      if (distanceSquared(point, flag) > (hullReach + config.shipSafeRadius) ** 2) return false;
      const dx = point.x - construct.origin.x, dz = point.z - construct.origin.z;
      const px = dx * cos - dz * sin, pz = dx * sin + dz * cos;
      return tiles.some(([x, z]) => Math.max(0, Math.abs(px - x * size) - size * .5) ** 2
        + Math.max(0, Math.abs(pz - z * size) - size * .5) ** 2 < config.shipSafeRadius ** 2);
    };
    return [{ flag, near }];
  });
  const observers = context.observers.filter(observer =>
    [observer.x, observer.y, observer.z, observer.yaw, observer.pitch].every(Number.isFinite));
  const projected = observers.map(watchFrustum);
  const anchors = [...ships.map(ship => ship.flag), ...observers];
  const canSee = (point: FlotsamPosition) => projected.some(visible => visible(point));
  return {
    anchors,
    zone(point: FlotsamPosition): FlotsamSpawnZone {
      if (observers.some(o => distanceSquared(o, point) < config.playerSafeRadius ** 2)
          || ships.some(ship => ship.near(point))) return 'near';
      if (!anchors.some(anchor => distanceSquared(anchor, point) <= radius ** 2)) return 'outside';
      return canSee(point) ? 'visible' : 'candidate';
    },
    canRetain(point: FlotsamPosition): boolean {
      return anchors.some(anchor => distanceSquared(anchor, point) <= retainRadius ** 2) || canSee(point);
    },
  };
}

export function getFlotsamSpawnZone(point: FlotsamPosition, context: FlotsamSpawnContext): FlotsamSpawnZone {
  return createFlotsamSpawnRules(context).zone(point);
}
