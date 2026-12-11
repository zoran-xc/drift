import { GAME_CONFIG } from '../config/game-config.js';
import { getBlockDef, OLD_WOOD_DECK } from '../registries/blocks.js';
import { canMirrorRaftBuild, getRaftBuildEntry, RAFT_BUILD_CATALOG, RAFT_REINFORCEMENT_COSTS, type RaftBuildCost } from '../registries/raft-build-catalog.js';
import { getRaftConstructionKey, getRaftConstructionPose, getRaftStructureVolumes, isDeckShape, parseRaftConstructionKey,
  RAFT_CONSTRUCTION_MAX_LAYER, type RaftSolidVolume } from './raft-construction-geometry.js';
import { getItemDef, ITEM_REGISTRY } from '../registries/items.js';
import type { PlayerPosture } from '../protocol/messages.js';
import type { BlockData, ConstructData, Vec3 } from '../types/world.js';
import { getPlayerEyeHeight, getConstructGridSize, getRaftBlockDimensions, getRaftBlockGridOffsetY, isRaftFoundation, RAFT_DECK_TOP_Y } from './raft-collision.js';
import { furnitureBox, furnitureDistance, furnitureFromVolume, furnitureLocal, furnitureOverlaps, furniturePose, furnitureWorld, mountedFurniture, type FurniturePose } from './raft-furniture.js';
import { getShipFlagLocal, isShipCoreCell, isShipFlagReservedCell } from './ship-core.js';

export const RAFT_HAMMER_ITEM = 'tool_hammer';
export const RAFT_BUILD_RECIPES = {
  deck: { item: 'plank', cost: 2, blockId: OLD_WOOD_DECK },
  deck_standard: { item: 'plank', cost: 4, blockId: 'foundation' },
  repair: { item: 'plank', cost: 1 },
  upgrade: { item: 'plastic', cost: 2 },
} as const;

export type RaftBuildKind = keyof typeof RAFT_BUILD_RECIPES | 'place' | 'construct' | 'refit' | 'reinforce' | 'toggle' | 'recover';
export type RaftBuildRotation = BlockData['rotation'];
export interface RaftBuildTarget {
  kind: RaftBuildKind;
  gx: number;
  gz: number;
  rotation: RaftBuildRotation;
  gy?: number;
  blockId?: string;
  mirrored?: boolean;
  placement?: FurniturePose;
  key?: string;
  /** Explicit downgrade (0) is supported by the authority; the current hammer UI only upgrades. */
  pontoonTarget?: 0 | 3;
}
export interface RaftBuildPlan {
  blockId: string; gy: number; key: string; item: string; cost: number; costs: readonly RaftBuildCost[];
  rotation?: RaftBuildRotation; mirrored?: boolean; placement?: FurniturePose;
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


function solidBounds(key: string, block: BlockData, size: number): RaftSolidVolume[] {
  const cell = parseRaftConstructionKey(key);
  if (!cell) return [];
  const { gx, gy, gz } = cell;
  const shapes = getRaftStructureVolumes(key, block, size);
  if (shapes) return shapes;
  const { width, bottom, top } = getRaftBlockDimensions(block.typeId, size);
  const y = getRaftBlockGridOffsetY(gy,size,block);
  return [{ minX:gx*size-width/2,maxX:gx*size+width/2,minZ:gz*size-width/2,maxZ:gz*size+width/2,minY:y+bottom,maxY:y+top }];
}

function isFurnitureSupport(id: string) {
  const shape = getRaftBuildEntry(id)?.shape;
  return isRaftFoundation(id) || shape === 'floor' || shape === 'tri-floor' || shape === 'platform' || shape === 'tri-platform';
}

function planFurniture(raft: ConstructData, target: RaftBuildTarget, blockId: string, item: string, player: Vec3, occupants: readonly Vec3[], size: number) {
  const pose = furniturePose(target.placement);
  if (!pose || Math.hypot(pose.x, pose.z) > raft.radius
    || Math.floor(pose.x/size+.5) !== target.gx || Math.floor(pose.z/size+.5) !== target.gz
    || target.gy !== Math.round((pose.y - RAFT_DECK_TOP_Y) / size) + 1
    || Math.abs(player.y - raft.origin.y - pose.y) > 3.2) return null;
  const c = Math.cos(raft.yaw), s = Math.sin(raft.yaw);
  const local = (p: Vec3) => {
    const x = p.x-raft.origin.x, z = p.z-raft.origin.z;
    return { x: x*c-z*s, y: p.y-raft.origin.y, z: x*s+z*c };
  };
  const here = local(player);
  if (Math.hypot(pose.x-here.x,pose.z-here.z) > 4.2) return null;
  const box = furnitureBox(blockId, pose, size);
  const flag = getShipFlagLocal(raft);
  if (flag && pose.y < flag.y + 2 && furnitureDistance(box, flag.x, flag.z) < .09) return null;
  if (occupants.map(local).some(p => p.y < box.top && p.y + GAME_CONFIG.PLAYER_HEIGHT > box.y
    && furnitureDistance(box,p.x,p.z) < GAME_CONFIG.PLAYER_RADIUS)) return null;

  const support: RaftSolidVolume[] = [];
  for (const [key, block] of Object.entries(raft.blocks)) {
    const cell = parseRaftConstructionKey(key);
    if (!cell || Math.abs(cell.gx-target.gx)>2 || Math.abs(cell.gz-target.gz)>2) continue;
    const furniture = mountedFurniture(key,block,size);
    if (furniture) {
      if (furnitureOverlaps(box,furniture)) return null;
      continue;
    }
    for (const bounds of solidBounds(key,block,size)) {
      if (Math.abs(bounds.maxY - pose.y) < .005 && isFurnitureSupport(block.typeId)) support.push(bounds);
      else if (furnitureOverlaps(box,furnitureFromVolume(bounds))) return null;
    }
  }
  for (const a of [-1,0,1]) for (const b of [-1,0,1]) {
    const [x,z] = furnitureWorld(box, a*box.halfX,b*box.halfZ);
    if (!support.some(v => x >= v.minX-.002 && x <= v.maxX+.002 && z >= v.minZ-.002 && z <= v.maxZ+.002)) return null;
  }
  const prefix = `${target.gx},${target.gy},${target.gz},object-`;
  let i=0;
  while (raft.blocks[prefix+i]) i++;
  return { ...legacyPlan(blockId,target.gx,target.gy,target.gz,item,1), key:prefix+i, placement:pose, mirrored:target.mirrored === true };
}

export function getRaftBuildPlan(
  raft: ConstructData, target: RaftBuildTarget, player: Vec3, heldItemId?: string | null,
  occupants: readonly Vec3[] = [player],
): RaftBuildPlan | null {
  const { kind, gx, gz, rotation } = target;
  if (kind === 'recover') return null; // Pickup is validated by exact aim, not the build grid.
  if (raft.kind !== 'ship' || !Number.isSafeInteger(gx) || !Number.isSafeInteger(gz)
    || ![0, 1, 2, 3].includes(rotation) || ![player.x, player.y, player.z].every(Number.isFinite)) return null;
  const size = getConstructGridSize(raft);
  const x = gx * size, z = gz * size;
  if (Math.hypot(x,z)>raft.radius) return null;
  const gy=target.gy??0;
  if (!Number.isSafeInteger(gy)||gy<0||gy>RAFT_CONSTRUCTION_MAX_LAYER) return null;
  if (kind === 'place' && target.placement !== undefined) {
    const blockId = getPlaceableRaftBlock(heldItemId);
    return heldItemId && blockId && Object.keys(raft.blocks).length < GAME_CONFIG.MAX_RAFT_TILES
      ? planFurniture(raft,target,blockId,heldItemId,player,occupants,size) : null;
  }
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
    if (volumes?.length && Object.entries(raft.blocks).some(([key,block]) => {
      const box = mountedFurniture(key,block,size);
      return box && volumes.some(v=>furnitureOverlaps(box,furnitureFromVolume(v)));
    })) return null;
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
    const pose = { x,z,y:RAFT_DECK_TOP_Y,angle:Math.atan2(Math.sin(rotation*Math.PI/2),Math.cos(rotation*Math.PI/2)) };
    if (!planFurniture(raft,{...target,gy:1,placement:pose},blockId,heldItemId,player,occupants,size)) return null;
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
  const rayOrigin = [dx * c - dz * s, player.y + getPlayerEyeHeight(player.posture) - raft.origin.y, dx * s + dz * c];
  const h = Math.cos(player.pitch), fx = -Math.sin(player.yaw) * h, fz = -Math.cos(player.yaw) * h;
  const rayDirection = [fx * c - fz * s, Math.sin(player.pitch), fx * s + fz * c];
  let distance = 5.5, result: AimedRaftBlock | null = null;
  for (const [key, block] of Object.entries(raft.blocks)) {
    const [gx, gy, gz] = key.split(',').map(Number);
    if (gx === undefined || gy === undefined || gz === undefined || ![gx, gy, gz].every(Number.isSafeInteger)) continue;
    const {width, bottom, top} = getRaftBlockDimensions(block.typeId, size);
    const y = getRaftBlockGridOffsetY(gy, size, block);
    const half = width / 2;
    const furniture = mountedFurniture(key,block,size);
    const origin = furniture ? [0,rayOrigin[1]!,0] : rayOrigin;
    const direction = furniture ? [0,rayDirection[1]!,0] : rayDirection;
    if (furniture) {
      [origin[0],origin[2]] = furnitureLocal(furniture,rayOrigin[0]!,rayOrigin[2]!);
      [direction[0],direction[2]] = furnitureLocal({...furniture,x:0,z:0},rayDirection[0]!,rayDirection[2]!);
    }
    const shapes = furniture ? [{ minX:-furniture.halfX,maxX:furniture.halfX,minY:furniture.y,maxY:furniture.top,minZ:-furniture.halfZ,maxZ:furniture.halfZ }]
      : getRaftStructureVolumes(key,block,size,true) ??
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
      result = {block,gx,gy,gz,key,distance:enter,x:rayOrigin[0]!+rayDirection[0]!*enter,y:rayOrigin[1]!+rayDirection[1]!*enter,z:rayOrigin[2]!+rayDirection[2]!*enter};
    }
  }
    }
  return result;
}

export function getRecoverableRaftItem(key: string, block: BlockData, size: number): string | undefined {
  if (!mountedFurniture(key, block, size)) return;
  return Object.values(ITEM_REGISTRY).find(item => item.placeBlockId === block.typeId
    && getPlaceableRaftBlock(item.id))?.id;
}

/** Geometric aim stays available when the action fails, for the invalid silhouette. */
export function getAimedRaftBuildTarget(
  raft: ConstructData, player: Vec3 & { yaw: number; pitch: number; posture?: PlayerPosture }, kind: RaftBuildKind,
  rotation: RaftBuildRotation = 0, blockId?:string, mirrored = false, angle = 0,
): RaftBuildTarget | null {
  if (kind === 'recover') {
    const hit = getAimedRaftBlock(raft, player);
    if (!hit || hit.distance > 3.5 || !getRecoverableRaftItem(hit.key, hit.block, getConstructGridSize(raft))) return null;
    return { kind, gx: hit.gx, gy: hit.gy, gz: hit.gz, key: hit.key, rotation: 0 };
  }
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
  if (kind === 'place') {
    const hit = getAimedRaftBlock(raft,player);
    if (!hit || !isFurnitureSupport(hit.block.typeId) || player.pitch >= 0) return null;
    const size = getConstructGridSize(raft);
    const top = solidBounds(hit.key,hit.block,size).find(v => Math.abs(v.maxY-hit.y)<.005);
    if (!top) return null;
    return { kind, rotation:0, mirrored, gx:Math.floor(hit.x/size+.5), gz:Math.floor(hit.z/size+.5),
      gy:Math.round((top.maxY-RAFT_DECK_TOP_Y)/size)+1, placement:{x:hit.x,y:top.maxY,z:hit.z,angle} };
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
