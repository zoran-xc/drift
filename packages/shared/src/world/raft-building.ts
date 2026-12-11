import { GAME_CONFIG } from '../config/game-config.js';
import { getBlockDef, OLD_WOOD_DECK } from '../registries/blocks.js';
import { canMirrorRaftBuild, getRaftBuildEntry, RAFT_BUILD_CATALOG, RAFT_REINFORCEMENT_COSTS, type RaftBuildCost } from '../registries/raft-build-catalog.js';
import { getRaftConstructionKey, getRaftConstructionPose, getRaftStructureVolumes, isDeckShape, parseRaftConstructionKey,
  RAFT_CONSTRUCTION_MAX_LAYER, type RaftSolidVolume } from './raft-construction-geometry.js';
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

export type RaftBuildKind = keyof typeof RAFT_BUILD_RECIPES | 'place' | 'construct' | 'refit' | 'reinforce' | 'toggle';
export type RaftBuildRotation = BlockData['rotation'];
export interface RaftBuildTarget {
  kind: RaftBuildKind;
  gx: number;
  gz: number;
  rotation: RaftBuildRotation;
  gy?: number;
  blockId?: string;
  mirrored?: boolean;
  key?: string;
  /** Explicit downgrade (0) is supported by the authority; the current hammer UI only upgrades. */
  pontoonTarget?: 0 | 3;
}
export interface RaftBuildPlan {
  blockId: string; gy: number; key: string; item: string; cost: number; costs: readonly RaftBuildCost[];
  rotation?: RaftBuildRotation; mirrored?: boolean;
}

function legacyPlan(blockId:string,gx:number,gy:number,gz:number,item:string,cost:number): RaftBuildPlan {
  return {blockId,gy,key:`${gx},${gy},${gz}`,item,cost,costs:cost ? [{item,count:cost}] : []};
}

function configuredPlan(blockId:string,key:string,gy:number,costs:readonly RaftBuildCost[],
  rotation: RaftBuildRotation, mirrored = false): RaftBuildPlan {
  return {blockId,key,gy,costs,item:costs[0]?.item??'plank',cost:costs[0]?.count??0,rotation,mirrored};
}

export function pontoonMask(block: BlockData): number {
  return block.pontoons === 1 || block.pontoons === 2 || block.pontoons === 3 ? block.pontoons : 0;
}

export function getRaftBlockMaxHp(block: BlockData): number {
  return Math.round((getBlockDef(block.typeId)?.maxHp ?? 100) * (block.meta?.reinforced === true ? 1.3 : 1));
}

export function getPlaceableRaftBlock(itemId: string | null | undefined): string | null {
  const item = itemId ? getItemDef(itemId) : undefined;
  const block = item?.placeBlockId;
  return block && !isRaftFoundation(block) && getBlockDef(block) && !getBlockDef(block)?.isCore ? block : null;
}

const adjacentCells = [[-1,0],[1,0],[0,-1],[0,1]] as const;
const deckAt = (raft:ConstructData,x:number,z:number) => isRaftFoundation(raft.blocks[`${x},0,${z}`]?.typeId ?? '');

function hasSupport(raft:ConstructData,key:string,blockId:string,rotation:RaftBuildRotation): boolean {
  const address = parseRaftConstructionKey(key);
  const entry = getRaftBuildEntry(blockId);
  if (!address || !entry) return false;
  const {gx,gy,gz,slot}=address;
  if (isDeckShape(entry.shape)) return adjacentCells.some(([dx,dz])=>deckAt(raft,gx+dx,gz+dz));
  const cells = slot === 'edge-x' ? [[gx,gz],[gx,gz-1]] : slot === 'edge-z' ? [[gx,gz],[gx-1,gz]]
    : slot === 'post' ? [[gx,gz],[gx-1,gz],[gx,gz-1],[gx-1,gz-1]] : [[gx,gz]];
  const grounded = gy===0 && cells.some(([x,z])=>deckAt(raft,x!,z!));
  const onFloor = cells.some(([x,z])=>{
    const f=raft.blocks[`${x},${gy},${z},surface`];
    return f && !getRaftBuildEntry(f.typeId)?.shape.includes('platform');
  });
  if (entry.shape.includes('platform') || entry.category === 'access') return grounded || onFloor;
  if (grounded && entry.category!=='roof' && entry.category!=='foundation' && slot!=='beam-x' && slot!=='beam-z') return true;
  if (onFloor && entry.category!=='roof' && entry.category!=='foundation' && slot!=='beam-x' && slot!=='beam-z') return true;
  const anchors = [[0,0],...adjacentCells,[1,1]] as const;
  for (const [dx,dz] of anchors) {
    const x=gx+dx,z=gz+dz;
    for (const lower of [gy-2,gy-1,gy]) for (const mount of ['post','edge-x','edge-z','beam-x','beam-z','roof'] as const) {
      if (lower<0) continue;
      const support = getRaftBuildEntry(raft.blocks[`${x},${lower},${z},${mount}`]?.typeId);
      if (!support) continue;
      const h = ['post','wall','window','door'].includes(support.shape) ? 2
        : ['half-post','half-wall','half-window','triangle-wall','inverse-wall','pyramid-wall','gate'].includes(support.shape) ? 1
        : support.shape.startsWith('roof-') || support.shape.includes('beam') ? 0 : -4;
      if (lower+h!==gy) continue;
      const wantedBeam=entry.shape.includes('beam');
      if (support.shape.startsWith('roof-') && (entry.category!=='roof'||dx===0&&dz===0)) continue;
      if (wantedBeam && support.shape.includes('beam')) continue;
      if (entry.category==='supports' && !wantedBeam && (dx!==0||dz!==0||support.shape.includes('beam'))) continue;
      if (wantedBeam && dx!==0 && dz!==0) continue;
      if (wantedBeam && (rotation%2===0 ? dz!==0 : dx!==0)) continue;
      return true;
    }
  }
  return false;
}

function intersectsPlayer(raft:ConstructData,volume:RaftSolidVolume,player:Vec3): boolean {
  const c=Math.cos(raft.yaw),s=Math.sin(raft.yaw),dx=player.x-raft.origin.x,dz=player.z-raft.origin.z;
  const x=dx*c-dz*s,y=player.y-raft.origin.y,z=dx*s+dz*c;
  if (y>=volume.maxY-.024 || y+GAME_CONFIG.PLAYER_HEIGHT<=volume.minY+.024) return false;
  return Math.hypot(Math.max(0,volume.minX-x,x-volume.maxX),Math.max(0,volume.minZ-z,z-volume.maxZ)) < GAME_CONFIG.PLAYER_RADIUS;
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
  if (Math.hypot(x,z)>raft.radius) return null;
  const gy=target.gy??0;
  if (!Number.isSafeInteger(gy)||gy<0||gy>RAFT_CONSTRUCTION_MAX_LAYER) return null;
  if (Math.abs(player.y - (raft.origin.y + gy * size + RAFT_DECK_TOP_Y)) > (kind==='construct' || kind==='toggle' || kind==='refit' || kind==='repair' ? 3.2:2)) return null;
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  const worldX = raft.origin.x + c * x + s * z, worldZ = raft.origin.z - s * x + c * z;
  if (Math.hypot(worldX - player.x, worldZ - player.z) > 4.2) return null;
  const tile = raft.blocks[`${gx},0,${gz}`];
  const supported = tile && isRaftFoundation(tile.typeId);
  const full = () => Object.keys(raft.blocks).length >= GAME_CONFIG.MAX_RAFT_TILES;

  if (kind === 'construct') {
    const entry = getRaftBuildEntry(target.blockId);
    if (!entry || heldItemId !== RAFT_HAMMER_ITEM || full()
      || (target.mirrored && !canMirrorRaftBuild(entry.id)) || (isDeckShape(entry.shape)&&gy!==0)) return null;
    const key = getRaftConstructionKey(entry,gx,gy,gz,rotation);
    const address = parseRaftConstructionKey(key)!;
    if (target.key && target.key!==key || raft.blocks[key] || !hasSupport(raft,key,entry.id,rotation)
      || isShipFlagReservedCell(raft,address.gx,Math.max(1,gy),address.gz) && !isDeckShape(entry.shape)) return null;
    if (!isDeckShape(entry.shape) && !getRaftBuildEntry(raft.blocks[`${address.gx},${gy+1},${address.gz}`]?.typeId)
      && raft.blocks[`${address.gx},${gy+1},${address.gz}`]) return null;
    const unique = ['edge-x','edge-z','post'] as const;
    if (address.slot && unique.some(slot=>slot===address.slot)) {
      const startsAt = (block:BlockData|undefined) => {
        const shape=getRaftBuildEntry(block?.typeId)?.shape;
        return shape && ['wall','window','door','post'].includes(shape);
      };
      if (gy>0 && startsAt(raft.blocks[`${address.gx},${gy-1},${address.gz},${address.slot}`])) return null;
      if (startsAt({typeId:entry.id,rotation,hp:1}) && raft.blocks[`${address.gx},${gy+1},${address.gz},${address.slot}`]) return null;
    }
    const block:BlockData = {typeId:entry.id,rotation,hp:1,meta:{mirrored:target.mirrored===true}};
    const volumes = getRaftStructureVolumes(key,block,size);
    if (volumes?.some(v=>occupants.some(p=>intersectsPlayer(raft,v,p)))) return null;
    return configuredPlan(entry.id,key,gy,entry.costs,rotation,target.mirrored===true);
  }
  if (kind==='refit'||kind==='reinforce'||kind==='toggle'||(kind==='repair'&&target.key!==undefined)) {
    const key=target.key??`${gx},${gy},${gz}`;
    const address=parseRaftConstructionKey(key), block=raft.blocks[key];
    if (!address||address.gx!==gx||address.gy!==gy||address.gz!==gz||!block) return null;
    const entry=getRaftBuildEntry(block.typeId);
    if (kind==='toggle') {
      if (entry?.shape!=='door'&&entry?.shape!=='gate') return null;
      if (block.meta?.open===true && getRaftStructureVolumes(key,{...block,meta:{...block.meta,open:false}},size)
        ?.some(v=>occupants.some(p=>intersectsPlayer(raft,v,p)))) return null;
      return configuredPlan(block.typeId,key,gy,[],block.rotation,block.meta?.mirrored===true);
    }
    if (heldItemId!==RAFT_HAMMER_ITEM) return null;
    if (kind==='reinforce') {
      if (!isRaftFoundation(block.typeId)||block.meta?.reinforced===true||gy!==0) return null;
      return configuredPlan(block.typeId,key,gy,RAFT_REINFORCEMENT_COSTS,block.rotation);
    }
    if (kind==='refit') {
      const replacement=entry && RAFT_BUILD_CATALOG.find(b=>b.shape===entry.shape&&(b.material===target.blockId||b.id===target.blockId));
      if (!replacement || entry?.id===replacement.id) return null;
      return configuredPlan(replacement.id,key,gy,replacement.costs,block.rotation,block.meta?.mirrored===true);
    }
    if (isShipCoreCell(raft,gx,gy,gz) || block.hp>=getRaftBlockMaxHp(block) || !Number.isFinite(block.hp) || (!entry && block.typeId!=='crate' && block.typeId!=='pillar')) return null;
    return configuredPlan(block.typeId,key,gy,[{item:'plank',count:1}],block.rotation,block.meta?.mirrored===true);
  }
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
    return legacyPlan(blockId,gx,1,gz,heldItemId,1);
  }
  if (heldItemId !== RAFT_HAMMER_ITEM) return null;
  if (kind === 'repair') {
    const gy = target.gy ?? 0;
    if (!Number.isSafeInteger(gy) || Math.abs(gy) > 2 || isShipCoreCell(raft, gx, gy, gz)) return null;
    const block = raft.blocks[`${gx},${gy},${gz}`];
    const isWood = block && (isRaftFoundation(block.typeId) || block.typeId === 'crate' || block.typeId === 'pillar');
    return isWood && Number.isFinite(block.hp) && block.hp < getRaftBlockMaxHp(block)
      ? legacyPlan(block.typeId,gx,gy,gz,'plank',1) : null;
  }
  if (kind === 'upgrade') {
    if (!supported || (target.gy ?? 0) !== 0) return null;
    const mask = pontoonMask(tile);
    const desired = target.pontoonTarget ?? 3;
    if ((desired !== 0 && desired !== 3) || mask === desired) return null;
    return legacyPlan(tile.typeId,gx,0,gz,'plastic',desired===0?0:2*(mask===0?2:1));
  }
  if ((kind !== 'deck' && kind !== 'deck_standard') || tile || full()) return null;
  const adjacent = [[gx-1,gz],[gx+1,gz],[gx,gz-1],[gx,gz+1]].some(([nx,nz]) => {
    const neighbor = raft.blocks[`${nx},0,${nz}`];
    return neighbor && isRaftFoundation(neighbor.typeId);
  });
  return adjacent ? legacyPlan(RAFT_BUILD_RECIPES[kind].blockId,gx,0,gz,'plank',RAFT_BUILD_RECIPES[kind].cost) : null;
}

export interface AimedRaftBlock { block: BlockData; gx: number; gy: number; gz: number; key: string; distance:number; x:number;y:number;z:number }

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
    const shapes = getRaftStructureVolumes(key,block,size,true) ??
      [{minX:gx*size-half,maxX:gx*size+half,minY:y+bottom,maxY:y+top,minZ:gz*size-half,maxZ:gz*size+half}];
    for (const bounds of shapes) {
    const low = [bounds.minX,bounds.minY,bounds.minZ];
    const high = [bounds.maxX,bounds.maxY,bounds.maxZ];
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
      result = {block,gx,gy,gz,key,distance:enter,x:origin[0]!+direction[0]!*enter,y:origin[1]!+direction[1]!*enter,z:origin[2]!+direction[2]!*enter};
    }
  }
    }
  return result;
}

/** Geometric aim stays available when the action fails, for the invalid silhouette. */
export function getAimedRaftBuildTarget(
  raft: ConstructData, player: Vec3 & { yaw: number; pitch: number; posture?: PlayerPosture }, kind: RaftBuildKind,
  rotation: RaftBuildRotation = 0, blockId?:string, mirrored = false,
): RaftBuildTarget | null {
  if (kind==='repair'||kind==='upgrade'||kind==='refit'||kind==='reinforce'||kind==='toggle') {
    const hit=getAimedRaftBlock(raft,player);
    if (hit) return {kind,gx:hit.gx,gy:kind==='upgrade'?0:hit.gy,gz:hit.gz,rotation,
      ...(kind==='upgrade'?{}:{key:hit.key}),...(blockId?{blockId}:{})};
    if (kind!=='upgrade') return null;
  }
  if (kind==='construct') {
    const entry=getRaftBuildEntry(blockId);
    if (!entry) return null;
    if (isDeckShape(entry.shape)) {
      const base=getAimedRaftBuildTarget(raft,player,'deck',rotation);
      if (!base) return null;
      return {...base,kind,blockId,mirrored,key:getRaftConstructionKey(entry,base.gx,0,base.gz,rotation)};
    }
    const hit=getAimedRaftBlock(raft,player);
    if (!hit) return null;
    const size=getConstructGridSize(raft);
    const layer = Math.max(0,Math.min(RAFT_CONSTRUCTION_MAX_LAYER,Math.round((hit.y-RAFT_DECK_TOP_Y)/size)));
    const ax=Math.floor(hit.x/size+.5),az=Math.floor(hit.z/size+.5);
    const candidates = [[ax,az],[hit.gx,hit.gz],...adjacentCells.map(([x,z])=>[ax+x,az+z])];
    let best:RaftBuildTarget|undefined, fallback:RaftBuildTarget|undefined, score=Infinity;
    for (const gy of [...new Set([layer,hit.gy,layer-1,layer+1,layer+2])]) {
      if (gy<0||gy>RAFT_CONSTRUCTION_MAX_LAYER) continue;
      for (const [gx,gz] of candidates) {
        const key=getRaftConstructionKey(entry,gx!,gy,gz!,rotation);
        const attempt:RaftBuildTarget={kind,gx:gx!,gy,gz:gz!,rotation,key,blockId,mirrored};
        fallback??=attempt;
        if (!getRaftBuildPlan(raft,attempt,player,RAFT_HAMMER_ITEM)) continue;
        const pose=getRaftConstructionPose(key,{typeId:entry.id,hp:1,rotation},size)!;
        const d=Math.hypot(pose.x-hit.x,pose.z-hit.z,.85*(pose.y-hit.y));
        if (d<score) {score=d;best=attempt;}
      }
    }
    return best??fallback??null;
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
