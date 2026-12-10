import { GAME_CONFIG } from '../config/game-config.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { ConstructData, Vec3 } from '../types/world.js';
import { getShipFlagAnchor } from './flotsam-spawn.js';
import { getConstructGridSize, getRaftBlockDimensions, getRaftBlockGridOffsetY } from './raft-collision.js';

export const SHIP_COMPASS_ITEM = 'tool_compass';
export const COMPASS_BIND_DISTANCE = 4.8;

export type CompassObserver = Vec3 & { yaw: number; pitch: number; posture?: PlayerPosture };

export function readCompassTarget(itemId: string, value: unknown): string | undefined {
  return itemId === SHIP_COMPASS_ITEM && typeof value === 'string' && /^[\w-]{1,128}$/.test(value) ? value : undefined;
}

export function getCompassHeading(construct: ConstructData | null | undefined,
  target: string | null | undefined, observer: Vec3 & { yaw: number }): number | null {
  if (!target || construct?.id !== target || !Number.isFinite(observer.yaw)) return null;
  const anchor = getShipFlagAnchor(construct);
  if (!anchor) return null;
  const dx = anchor.x - observer.x, dz = anchor.z - observer.z;
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || Math.hypot(dx, dz) < .12) return null;
  const angle = Math.atan2(dx, -dz) + observer.yaw;
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function isFlagOccluded(raft: ConstructData, eye: Vec3, target: Vec3): boolean {
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw), size = getConstructGridSize(raft);
  const local = ({ x, y, z }: Vec3): Vec3 => ({
    x: (x - raft.origin.x) * c - (z - raft.origin.z) * s,
    y: y - raft.origin.y,
    z: (x - raft.origin.x) * s + (z - raft.origin.z) * c,
  });
  const from = local(eye), to = local(target);
  for (const [key, block] of Object.entries(raft.blocks)) {
    const [gx, gy, gz] = key.split(',').map(Number);
    if (gx === undefined || gy === undefined || gz === undefined || ![gx, gy, gz].every(Number.isSafeInteger)
        || !block || typeof block.typeId !== 'string') continue;
    const box = getRaftBlockDimensions(block.typeId, size);
    const offsetY = getRaftBlockGridOffsetY(gy, size, block);
    const bounds = [
      [from.x, to.x, gx * size - box.width / 2, gx * size + box.width / 2],
      [from.y, to.y, offsetY + box.bottom, offsetY + box.top],
      [from.z, to.z, gz * size - box.width / 2, gz * size + box.width / 2],
    ] as const;
    let enter = .003, exit = .995;
    for (const [a, b, min, max] of bounds) {
      const delta = b - a;
      if (Math.abs(delta) < 1e-7) {
        if (a < min || a > max) { enter = 1; break; }
        continue;
      }
      const u = (min - a) / delta, v = (max - a) / delta;
      enter = Math.max(enter, Math.min(u, v));
      exit = Math.min(exit, Math.max(u, v));
    }
    if (enter <= exit) return true;
  }
  return false;
}

/** Returns the nearest flag actually under the crosshair; independent of room client claims. */
export function findAimedShipFlag(rafts: readonly ConstructData[], observer: CompassObserver): ConstructData | null {
  if (![observer.x, observer.y, observer.z, observer.yaw, observer.pitch].every(Number.isFinite)) return null;
  const eye = { x: observer.x, y: observer.y + GAME_CONFIG.PLAYER_EYE_HEIGHT - (observer.posture === 'crouch' ? .34 : 0), z: observer.z };
  const cp = Math.cos(observer.pitch);
  const fx = -Math.sin(observer.yaw) * cp, fy = Math.sin(observer.pitch), fz = -Math.cos(observer.yaw) * cp;
  let nearest: ConstructData | null = null;
  let nearestDistance = COMPASS_BIND_DISTANCE;
  for (const raft of rafts) {
    if (!raft) continue;
    const anchor = getShipFlagAnchor(raft);
    if (!anchor || Math.hypot(anchor.x - eye.x, anchor.z - eye.z) > COMPASS_BIND_DISTANCE) continue;
    // Multiple points cover the upright mast as well as its near end of the cloth.
    for (const height of [.46, .76, 1.06, 1.36, 1.63, 1.9]) {
      const target = { ...anchor, y: anchor.y + height };
      const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
      const along = dx * fx + dy * fy + dz * fz;
      if (along <= .12 || along > nearestDistance) continue;
      const radius = (height > 1.55 ? .32 : .14) + along * .05;
      if (Math.hypot(dx - fx * along, dy - fy * along, dz - fz * along) > radius) continue;
      if (isFlagOccluded(raft, eye, target)) continue;
      nearest = raft;
      nearestDistance = along;
    }
  }
  return nearest;
}
