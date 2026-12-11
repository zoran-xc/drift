import { GAME_CONFIG } from '../config/game-config.js';
import { BLOCK_REGISTRY, OLD_WOOD_DECK } from '../registries/blocks.js';
import { getRaftBuildEntry } from '../registries/raft-build-catalog.js';
import { getRaftStructureVolumes, isDeckShape, parseRaftConstructionKey, RAFT_DECK_TOP_Y } from './raft-construction-geometry.js';
import { furnitureDistance, furnitureLocal, furnitureWorld, mountedFurniture, type FurnitureBox } from './raft-furniture.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { BlockData, ConstructData, Vec3 } from '../types/world.js';

/** 木筏甲板顶部局部高度（与客户端木筏渲染几何对齐） */
export { RAFT_DECK_TOP_Y } from './raft-construction-geometry.js';
const FOUNDATION_BOTTOM_Y = -0.09;
const CONTACT_EPSILON = 0.0000001;
const CROUCH_HEIGHT = 1.25;
const LOW_CROUCH_HEIGHT = .97;
const LOW_CROUCH_EXIT_MARGIN = .48;

export const isCrouching = (p: PlayerPosture | undefined): p is 'crouch' | 'crouch-low' => p === 'crouch' || p === 'crouch-low';
export const getPlayerCollisionHeight = (p?: PlayerPosture) =>
  p === 'crouch-low' ? LOW_CROUCH_HEIGHT : p === 'crouch' ? CROUCH_HEIGHT : GAME_CONFIG.PLAYER_HEIGHT;
export const getPlayerEyeHeight = (p?: PlayerPosture) =>
  p === 'swim' ? GAME_CONFIG.PLAYER_SWIM_EYE_HEIGHT
    : p === 'crouch-low' ? .81 : p === 'crouch' ? 1.15 : GAME_CONFIG.PLAYER_EYE_HEIGHT;

export function isRaftFoundation(typeId: string): boolean {
  return typeId === OLD_WOOD_DECK || isDeckShape(getRaftBuildEntry(typeId)?.shape);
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
      const block = construct.blocks[key];
      if (block && isRaftFoundation(block.typeId)) {
        if (getRaftBuildEntry(block.typeId)?.shape==='tri-deck') {
          const boxes=getRaftStructureVolumes(key,block,size)??[];
          if(boxes.some(v=>Math.hypot(distanceToInterval(localX,v.minX,v.maxX),distanceToInterval(localZ,v.minZ,v.maxZ))<=radius)) return true;
          continue;
        }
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

/** Lowest solid underside above the feet inside the player's horizontal footprint. */
export function getRaftHeadroom(construct: ConstructData | null | undefined, feet: Vec3, padding = 0): number {
  if (!construct) return Infinity;
  const size = getConstructGridSize(construct);
  const dx = feet.x - construct.origin.x, dz = feet.z - construct.origin.z;
  const x = dx * Math.cos(construct.yaw) - dz * Math.sin(construct.yaw);
  const z = dx * Math.sin(construct.yaw) + dz * Math.cos(construct.yaw);
  const y = feet.y - construct.origin.y;
  const radius = GAME_CONFIG.PLAYER_RADIUS + padding;
  const minX = Math.floor((x - radius) / size + .5), maxX = Math.floor((x + radius) / size + .5);
  const minZ = Math.floor((z - radius) / size + .5), maxZ = Math.floor((z + radius) / size + .5);
  let headroom = Infinity;
  for (let gx = minX; gx <= maxX; gx++) for (let gz = minZ; gz <= maxZ; gz++) {
    for (let gy = Math.floor(y / size) - 1; gy <= Math.ceil((y + GAME_CONFIG.PLAYER_HEIGHT) / size); gy++) {
      const block = construct.blocks[`${gx},${gy},${gz}`];
      if (!block || mountedFurniture(`${gx},${gy},${gz}`,block,size) || block.typeId.startsWith('build_') || BLOCK_REGISTRY[block.typeId]?.solid === false) continue;
      const { width, bottom } = getRaftBlockDimensions(block.typeId, size);
      const gap = getRaftBlockGridOffsetY(gy, size, block) + bottom - y;
      if (gap <= .05 || gap >= headroom) continue; // A wall or the floor isn't a ceiling.
      const half = width / 2;
      const nx = distanceToInterval(x, gx * size - half, gx * size + half);
      const nz = distanceToInterval(z, gz * size - half, gz * size + half);
      if (nx * nx + nz * nz < radius * radius - CONTACT_EPSILON) headroom = gap;
    }
  }
  for (const [key,block] of Object.entries(construct.blocks)) {
    const box=mountedFurniture(key,block,size);
    if (box) {
      const gap=box.y-y;
      if (gap>.05 && gap<headroom && furnitureDistance(box,x,z)<radius) headroom=gap;
      continue;
    }
    if(!block.typeId.startsWith('build_')) continue;
    const cell=parseRaftConstructionKey(key);
    if(!cell||Math.abs(cell.gx*size-x)>size*2+radius||Math.abs(cell.gz*size-z)>size*2+radius||
      cell.gy*size>y+GAME_CONFIG.PLAYER_HEIGHT+size) continue;
    for (const v of getRaftStructureVolumes(key,block,size)??[]) {
      const gap=v.minY-y;
      if(gap<=.05||gap>=headroom) continue;
      const a=distanceToInterval(x,v.minX,v.maxX),b=distanceToInterval(z,v.minZ,v.maxZ);
      if(a*a+b*b<radius*radius-CONTACT_EPSILON) headroom=gap;
    }
  }
  return headroom;
}

export function getRaftGroundPosture(
  raft: ConstructData | null | undefined, feet: Vec3, destination: Vec3, crouchRequested: boolean, wasLow = false,
): 'stand' | 'crouch' | 'crouch-low' {
  const here = getRaftHeadroom(raft, feet);
  // Lean in early and stay folded until the whole pose (not just its feet) clears the lip.
  if (wasLow) {
    const nearby = getRaftHeadroom(raft, feet, LOW_CROUCH_EXIT_MARGIN);
    if (nearby >= LOW_CROUCH_HEIGHT && nearby < CROUCH_HEIGHT) return 'crouch-low';
  }
  if (!crouchRequested && here >= GAME_CONFIG.PLAYER_HEIGHT) return 'stand';
  const ahead = crouchRequested ? getRaftHeadroom(raft, destination, .17) : here;
  const gap = Math.min(here, ahead);
  return gap < CROUCH_HEIGHT && (here < CROUCH_HEIGHT || gap >= LOW_CROUCH_HEIGHT) ? 'crouch-low' : 'crouch';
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
  const furniture: FurnitureBox[] = [];
  const volumes = Object.entries(construct.blocks).flatMap(([key, block]) => {
    if (!block || typeof block.typeId !== 'string' || BLOCK_REGISTRY[block.typeId]?.solid === false) return [];
    const cell = parseRaftConstructionKey(key);
    if (!cell) return [];
    const {gx,gy,gz}=cell;
    const cx=gx*size,cz=gz*size,reach=2*size+radius;
    if(cx<Math.min(x,nextX)-reach||cx>Math.max(x,nextX)+reach||cz<Math.min(z,nextZ)-reach||cz>Math.max(z,nextZ)+reach) return [];
    const box=mountedFurniture(key,block,size);
    if (box) { furniture.push(box); return []; }
    const modeled=getRaftStructureVolumes(key,block,size);
    if (modeled) return modeled;
    const cy = getRaftBlockGridOffsetY(gy, size, block);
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
    for (const b of furniture) {
      const ceiling = b.y-height;
      if (y<=ceiling+CONTACT_EPSILON && nextY>ceiling && furnitureDistance(b,x,z)<radius) nextY=ceiling;
    }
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
  for (const box of furniture) {
    if (sideY>=box.top-CONTACT_EPSILON || sideY+height<=box.y+CONTACT_EPSILON) continue;
    const [a,b]=furnitureLocal(box,x,z);
    let [u,v]=furnitureLocal(box,nextX,nextZ);
    const stop=(start:number,end:number,across:number,half:number,depth:number) => {
      const gap=Math.max(0,Math.abs(across)-depth);
      if (gap>=radius) return end;
      const edge=half+Math.sqrt(radius*radius-gap*gap);
      return start<=-edge+CONTACT_EPSILON ? Math.min(end,-edge) : start>=edge-CONTACT_EPSILON ? Math.max(end,edge) : end;
    };
    u=stop(a,u,b,box.halfX,box.halfZ);
    v=stop(b,v,u,box.halfZ,box.halfX);
    [nextX,nextZ]=furnitureWorld(box,u,v);
  }
  if (nextY < y) {
    for (const b of furniture) {
      if (y>=b.top-CONTACT_EPSILON && nextY<b.top && furnitureDistance(b,nextX,nextZ)<radius) nextY=b.top;
    }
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
    if (parts.length===3 && gy === 0 && Number.isFinite(gx) && Number.isFinite(gz) && isRaftFoundation(construct.blocks[key]?.typeId??'')) {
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

/** Grounded occupants on roof, floor, or stairs travel with the hull too. */
export function isSupportedByRaft(raft:ConstructData, feet:Vec3, padding=.12):boolean {
  const deck=raft.origin.y+RAFT_DECK_TOP_Y;
  if (Math.abs(feet.y-deck)<=padding && isPositionOverRaft(raft,feet.x,feet.z,.06)) return true;
  if (feet.y<deck+padding) return false;
  const below={...feet,y:feet.y-padding};
  return resolveRaftMovement(raft,feet,below,.12).y>below.y+CONTACT_EPSILON;
}
