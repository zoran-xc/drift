import { BLOCK_REGISTRY } from '../registries/blocks.js';
import { RAFT_DECK_TOP_Y, type RaftSolidVolume } from './raft-construction-geometry.js';
import type { BlockData } from '../types/world.js';

export interface FurniturePose { x: number; y: number; z: number; angle: number }
export interface FurnitureBox extends FurniturePose { halfX: number; halfZ: number; top: number }

export function furniturePose(value: unknown): FurniturePose | undefined {
  if (!value || typeof value !== 'object') return;
  const { x, y, z, angle } = value as FurniturePose;
  if (![x, y, z, angle].every(Number.isFinite) || Math.abs(angle) > Math.PI) return;
  return { x, y, z, angle };
}

export function furnitureBox(type: string, pose: FurniturePose, size: number): FurnitureBox {
  const def = BLOCK_REGISTRY[type];
  const halfX = (def?.widthScale ?? .62) * size / 2;
  return { ...pose, halfX, halfZ: (def?.depthScale ?? def?.widthScale ?? .62) * size / 2, top: pose.y + (def?.heightScale ?? .6) * size };
}

export function furnitureLocal(box: FurniturePose, x: number, z: number): [number, number] {
  const c = Math.cos(box.angle), s = Math.sin(box.angle);
  return [(x - box.x) * c - (z - box.z) * s, (x - box.x) * s + (z - box.z) * c];
}

export function furnitureWorld(box: FurniturePose, x: number, z: number): [number, number] {
  const c = Math.cos(box.angle), s = Math.sin(box.angle);
  return [box.x + x * c + z * s, box.z - x * s + z * c];
}

export function furnitureDistance(box: FurnitureBox, x: number, z: number) {
  const [a, b] = furnitureLocal(box, x, z);
  return Math.hypot(Math.max(0, Math.abs(a) - box.halfX), Math.max(0, Math.abs(b) - box.halfZ));
}

export function furnitureOverlaps(a: FurnitureBox, b: FurnitureBox) {
  if (a.top <= b.y + .001 || b.top <= a.y + .001) return false;
  // Four separating axes, in raft space; touching is allowed.
  const h = (box: FurnitureBox, angle: number) => Math.abs(Math.cos(angle - box.angle)) * box.halfX +
    Math.abs(Math.sin(angle - box.angle)) * box.halfZ;
  return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].every(angle =>
    Math.abs((a.x - b.x) * Math.cos(angle) - (a.z - b.z) * Math.sin(angle)) < h(a, angle) + h(b, angle) - .001);
}

export function furnitureFromVolume(v: RaftSolidVolume): FurnitureBox {
  return { x: (v.minX + v.maxX) / 2, z: (v.minZ + v.maxZ) / 2, y: v.minY, top: v.maxY,
    angle: 0, halfX: (v.maxX - v.minX) / 2, halfZ: (v.maxZ - v.minZ) / 2 };
}

export function mountedFurniture(key: string, block: BlockData, size: number): FurnitureBox | undefined {
  if (!block.meta?.placement && block.meta?.deckMounted !== true) return;
  const [gx, gy, gz, slot] = key.split(',');
  if (slot?.startsWith('object-')) {
    const pose = furniturePose(block.meta?.placement);
    return pose && furnitureBox(block.typeId, pose, size);
  }
  if (block.meta?.deckMounted === true && gy === '1') {
    return furnitureBox(block.typeId, { x: Number(gx) * size, y: RAFT_DECK_TOP_Y, z: Number(gz) * size,
      angle: block.rotation * Math.PI / 2 }, size);
  }
}
