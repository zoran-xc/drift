import { getRaftBuildEntry } from '../registries/raft-build-catalog.js';
import { parseRaftConstructionKey, RAFT_CONSTRUCTION_MAX_LAYER } from './raft-construction-geometry.js';
import { furniturePose } from './raft-furniture.js';
import { getBlockDef } from '../registries/blocks.js';
import type { BlockData, ConstructData, ShipCoreData, Vec3 } from '../types/world.js';
import { getConstructGridSize, isRaftFoundation, RAFT_DECK_TOP_Y } from './raft-collision.js';

export const SHIP_FLAG_RESERVED_LAYERS = 2;
export const STARTER_SHIP_CORE = { gx: 0, gz: 0, flagType: 'pennant' } as const satisfies ShipCoreData;

function deckMaxHp(typeId: string): number {
  return getBlockDef(typeId)?.maxHp ?? getBlockDef('foundation')!.maxHp;
}

function hasLegacyConflict(ship: ConstructData, gx: number, gz: number): boolean {
  for (let gy = 1; gy <= SHIP_FLAG_RESERVED_LAYERS; gy++) {
    if (ship.blocks[`${gx},${gy},${gz}`]) return true;
  }
  return false;
}

export function getShipCoreAddress(ship: ConstructData): ShipCoreData | null {
  if (ship.kind !== 'ship' || !ship.blocks || typeof ship.blocks !== 'object') return null;
  const saved = ship.shipCore;
  if (saved && Number.isSafeInteger(saved.gx) && Number.isSafeInteger(saved.gz)
      && Math.hypot(saved.gx, saved.gz) * getConstructGridSize(ship) <= ship.radius) {
    return { gx: saved.gx, gz: saved.gz, flagType: 'pennant' };
  }

  // Legacy worlds never saved a core. Prefer the previous near-center location, but do not move
  // or delete a saved piece of furniture to create the flag reservation when a clear deck exists.
  let best: ShipCoreData | null = null;
  let score = Infinity;
  let occupied = true;
  for (const [key, block] of Object.entries(ship.blocks)) {
    if (!block || !isRaftFoundation(block.typeId)) continue;
    const [gx, gy, gz] = key.split(',').map(Number);
    if (typeof gx !== 'number' || typeof gz !== 'number' || gy !== 0
        || !Number.isSafeInteger(gx) || !Number.isSafeInteger(gz)) continue;
    const distance = (gx - .5) ** 2 + (gz - .5) ** 2;
    const conflict = hasLegacyConflict(ship, gx, gz);
    if (!best || (occupied && !conflict) || (occupied === conflict &&
        (distance < score || (distance === score && (gx < best.gx || (gx === best.gx && gz < best.gz)))))) {
      best = { gx, gz, flagType: 'pennant' };
      score = distance;
      occupied = conflict;
    }
  }
  return best ?? { ...STARTER_SHIP_CORE };
}

export function getShipFlagLocal(ship: ConstructData): Vec3 | null {
  const core = getShipCoreAddress(ship);
  if (!core) return null;
  const size = getConstructGridSize(ship);
  return {
    x: (core.gx + (core.gx < .5 ? .32 : -.32)) * size,
    y: RAFT_DECK_TOP_Y,
    z: (core.gz + (core.gz < .5 ? .32 : -.32)) * size,
  };
}

export function isShipCoreCell(ship: ConstructData, gx: number, gy: number, gz: number): boolean {
  if (gy !== 0) return false;
  const core = getShipCoreAddress(ship);
  return core?.gx === gx && core.gz === gz;
}

export function isShipFlagReservedCell(ship: ConstructData, gx: number, gy: number, gz: number): boolean {
  return gy >= 1 && gy <= SHIP_FLAG_RESERVED_LAYERS && isShipCoreCell(ship, gx, 0, gz);
}

/** Canonical block write for authoritative placement, mutations and future damage/dismantling. */
export function setRaftBlockSafely(
  ship: ConstructData, gx: number, gy: number, gz: number, next: BlockData | null,
): boolean {
  if (![gx, gy, gz].every(Number.isSafeInteger)) return false;
  const key = `${gx},${gy},${gz}`;
  const core = getShipCoreAddress(ship);
  const onCoreColumn = core?.gx === gx && core.gz === gz;
  if (onCoreColumn) {
    if (gy === 0 && (!next || !isRaftFoundation(next.typeId) || next.hp !== Math.round(deckMaxHp(next.typeId) * (next.meta?.reinforced === true ? 1.3 : 1)))) return false;
    if (gy >= 1 && gy <= SHIP_FLAG_RESERVED_LAYERS && next) return false;
  }
  if (next) ship.blocks[key] = next;
  else delete ship.blocks[key];
  if (core && !ship.shipCore) ship.shipCore = core;
  return true;
}

export function setRaftConstructionBlockSafely(ship: ConstructData,key:string,next:BlockData|null):boolean {
  const address=parseRaftConstructionKey(key);
  if (!address) return false;
  const {gx,gy,gz,slot}=address;
  if (!slot) return setRaftBlockSafely(ship,gx,gy,gz,next);
  if (gy < 0 || gy > RAFT_CONSTRUCTION_MAX_LAYER) return false;
  if (slot.startsWith('object-')) {
    if (next && (!getBlockDef(next.typeId) || !furniturePose(next.meta?.placement))) return false;
    if (next) ship.blocks[key] = next;
    else delete ship.blocks[key];
    return true;
  }
  if (isShipFlagReservedCell(ship,gx,Math.max(1,gy),gz)) return false;
  if (next && !getRaftBuildEntry(next.typeId)) return false;
  if (next) ship.blocks[key] = next;
  else delete ship.blocks[key];
  return true;
}

/** Restore the pinned address and full core durability before the snapshot is trusted by a room. */
export function normalizeShipCore(ship: ConstructData): ConstructData {
  const core = getShipCoreAddress(ship);
  if (!core) return ship;
  const key = `${core.gx},0,${core.gz}`;
  const existing = ship.blocks[key];
  const deck = existing && isRaftFoundation(existing.typeId)
    ? existing : { typeId: 'foundation', rotation: 0 as const, hp: deckMaxHp('foundation') };
  const hp = Math.round(deckMaxHp(deck.typeId) * (deck.meta?.reinforced === true ? 1.3 : 1));
  return { ...ship, shipCore: core, blocks: { ...ship.blocks, [key]: { ...deck, hp } } };
}

export function normalizePontoonSupport(ship:ConstructData):ConstructData {
  if (ship.kind!=='ship'||ship.pontoonSupportVersion===1) return ship;
  const blocks={...ship.blocks};
  const deckKeys=Object.keys(blocks).filter(k=>parseRaftConstructionKey(k)?.gy===0&&isRaftFoundation(blocks[k]!.typeId));
  if (!deckKeys.some(k=>!!blocks[k]!.pontoons)) {
    const core=getShipCoreAddress(ship), coreKey=core?`${core.gx},0,${core.gz}`:'';
    const order=deckKeys.sort((a,b)=>Number(a===coreKey)-Number(b===coreKey)||a.localeCompare(b,'en'));
    for (const key of order.slice(0,2)) blocks[key]={...blocks[key]!,pontoons:3};
  }
  return {...ship,blocks,pontoonSupportVersion:1};
}
