import { normalizeVital, normalizeWorldDifficulty, type WorldDifficulty } from './survival.js';
import { OLD_WOOD_DECK } from '../registries/blocks.js';
import { GAME_CONFIG } from '../config/game-config.js';
import { isParcelResource, isWearableItem, ITEM_REGISTRY, LEGACY_RESOURCE_STACK_LIMIT, RESOURCE_STACK_LIMIT } from '../registries/items.js';
import type { ConstructData, Vec3, PlayerSaveData, WorldDropSaveData, WorldSnapshot } from '../types/world.js';

import { getInitialRaftSpawnPoint } from './raft-stand.js';
import { normalizePontoonSupport, normalizeShipCore, STARTER_SHIP_CORE } from './ship-core.js';
import { getWorldDropBody, splitWorldDropCount } from './world-drop.js';
import { FLOTSAM_SPAWN_CONFIG } from './flotsam-spawn.js';
import { FLOTSAM_SEEDS, isFlotsamKind, STARTER_FLOTSAM_PENDING, type FlotsamSaveData } from './flotsam.js';

export const WORLD_SCHEMA_VERSION = 1 as const;
export const MAX_WORLD_DROPS = 80;

function normalizeWorldDrops(raw: unknown): WorldDropSaveData[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const maxMigratedDrops = MAX_WORLD_DROPS * Math.ceil(LEGACY_RESOURCE_STACK_LIMIT / RESOURCE_STACK_LIMIT);
  const drops: WorldDropSaveData[] = [];
  for (const entry of raw.slice(0, maxMigratedDrops)) {
    if (!entry || typeof entry !== 'object') continue;
    const d = entry as WorldDropSaveData;
    if (typeof d.id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(d.id) || seen.has(d.id)
      || typeof d.itemId !== 'string' || !Object.hasOwn(ITEM_REGISTRY, d.itemId)
      || !Number.isInteger(d.count) || d.count < 1 || d.count > (isParcelResource(d.itemId) ? LEGACY_RESOURCE_STACK_LIMIT : ITEM_REGISTRY[d.itemId]!.maxStack)
      || !['air', 'raft', 'floating', 'sinking', 'settled'].includes(d.phase)
      || ![d.x, d.y, d.z].every((n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000)
      || ![d.vx, d.vy, d.vz].every((n) => Number.isFinite(n) && Math.abs(n) <= 150)
      || !Number.isFinite(d.createdAt) || d.createdAt < 0) continue;
    seen.add(d.id);
    const { id, itemId, count, x, y, z, vx, vy, vz, phase, createdAt } = d;
    const waterImpactAt = Number.isFinite(d.waterImpactAt) && d.waterImpactAt >= createdAt ? d.waterImpactAt : 0;
    const waterImpactSpeed = waterImpactAt && Number.isFinite(d.waterImpactSpeed)
      ? Math.min(150, Math.max(0, d.waterImpactSpeed)) : 0;
    drops.push({ id, itemId, count, x, y, z, vx, vy, vz, phase, createdAt, waterImpactAt, waterImpactSpeed,
      ...(typeof d.boxed === 'boolean' ? { boxed: d.boxed } : {}),
      ...(typeof d.durability === 'number' && Number.isFinite(d.durability) && (ITEM_REGISTRY[itemId]?.maxDurability !== undefined || isWearableItem(itemId)) ? { durability: d.durability } : {}) });
  }
  return drops.flatMap(drop => {
    const counts = splitWorldDropCount(drop.itemId, drop.count);
    if (counts.length === 1) return [drop];
    const originalHalfHeight = getWorldDropBody(drop.itemId, 1, drop.boxed).halfHeight;
    return counts.map((count, index) => {
      let id = drop.id;
      if (index > 0) {
        let suffix = index;
        do { id = `${drop.id.slice(0, 68)}-parcel-${suffix++}`; } while (seen.has(id));
        seen.add(id);
      }
      const body = getWorldDropBody(drop.itemId, count, drop.boxed);
      return { ...drop, id, count, y: drop.y + body.halfHeight - originalHalfHeight };
    });
  });
}

function normalizeFlotsam(raw: unknown): FlotsamSaveData[] | undefined {
  if (!Array.isArray(raw) || ![6, FLOTSAM_SEEDS.length, FLOTSAM_SPAWN_CONFIG.roomCap].includes(raw.length)) return undefined;
  const bodies: FlotsamSaveData[] = [];
  for (const body of raw) {
    if (!body || typeof body !== 'object') return undefined;
    const { x, z, vx, vz, kind, active, generation, respawnAt, surfaceOffset, emerging, passingShipId } = body as Partial<FlotsamSaveData>;
    if (typeof x !== 'number' || typeof z !== 'number' || typeof vx !== 'number' || typeof vz !== 'number'
        || ![x, z].every((n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000)
        || ![vx, vz].every((n) => Number.isFinite(n) && Math.abs(n) <= 10)) return undefined;
    bodies.push({
      x, z, vx, vz,
      ...(isFlotsamKind(kind) ? { kind } : {}),
      ...(typeof active === 'boolean' ? { active } : {}),
      ...(typeof generation === 'number' && Number.isSafeInteger(generation) && generation >= 0 ? { generation } : {}),
      ...(typeof respawnAt === 'number' && Number.isFinite(respawnAt) && respawnAt >= 0 ? { respawnAt } : {}),
      ...(typeof passingShipId === 'string' && passingShipId.length > 0 && passingShipId.length <= 120 ? { passingShipId } : {}),
      ...(emerging === true && typeof surfaceOffset === 'number' && Number.isFinite(surfaceOffset)
        && surfaceOffset < 0 ? { emerging: true, surfaceOffset: Math.max(-18, surfaceOffset) } : {}),
    });
  }
  return bodies;
}

export function generateWorldId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `w_${Date.now().toString(36)}_${rand}`;
}

export function generateWorldSeed(): number {
  return Math.floor(Math.random() * 2_000_000_000) + 1;
}

/**
 * 创建初始 2x2 浮木核心骨架
 */
export function createStarterShipConstruct(): ConstructData {
  return {
    id: 'ship_starter',
    kind: 'ship',
    shipCore: { ...STARTER_SHIP_CORE },
    gridSize: 1,
    pontoonSupportVersion: 1,
    name: '初始浮木',
    origin: { x: 0, y: GAME_CONFIG.SEA_LEVEL, z: 0 },
    yaw: 0,
    radius: GAME_CONFIG.DEFAULT_SHIP_RADIUS,
    blocks: {
      '0,0,0': { typeId: OLD_WOOD_DECK, rotation: 0, hp: 100 },
      '1,0,0': { typeId: OLD_WOOD_DECK, rotation: 0, hp: 100 },
      '0,0,1': { typeId: OLD_WOOD_DECK, rotation: 0, hp: 100, pontoons: 3 },
      '1,0,1': { typeId: OLD_WOOD_DECK, rotation: 0, hp: 100, pontoons: 3 },
    },
  };
}

export function createInitialPlayerSave(userId: string, username: string, ship = createStarterShipConstruct(), occupants: readonly Vec3[] = []): PlayerSaveData {
  const inventory: (PlayerSaveData['inventory'][number])[] = Array.from(
    { length: GAME_CONFIG.INVENTORY_SIZE },
    () => null,
  );
  inventory[0] = { itemId: 'plank', count: 8 };
  inventory[1] = { itemId: 'plastic', count: 8 };
  inventory[2] = { itemId: 'palm_leaf', count: 8 };

  return {
    userId,
    username,
    position: getInitialRaftSpawnPoint(ship, occupants),
    yaw: 0,
    pitch: 0,
    mode: 'survival',
    hp: 100,
    hunger: 100,
    thirst: 100,
    oxygen: 100,
    selectedHotbar: 0,
    inventory,
  };
}

export function createInitialWorldSnapshot(params: {
  name: string;
  worldSeed?: number;
  mode?: WorldDifficulty;
}): WorldSnapshot {
  const now = Date.now();
  const trimmedName = params.name.trim() || '未命名海域';
  return {
    schemaVersion: WORLD_SCHEMA_VERSION,
    worldId: generateWorldId(),
    name: trimmedName,
    worldSeed: params.worldSeed ?? generateWorldSeed(),
    mode: normalizeWorldDifficulty(params.mode),
    createdAt: now,
    updatedAt: now,
    dayTime: (9 - 6) / 24, // Stored day phase starts at 06:00.
    constructs: [createStarterShipConstruct()],
    players: {},
    worldFlags: { [STARTER_FLOTSAM_PENDING]: true },
  };
}

/**
 * 校验并迁移世界存档（V1 仅校验基础结构，后续版本在此追加无损迁移）
 */
export function migrateWorldSnapshot(raw: unknown): WorldSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的世界存档格式');
  }
  const data = raw as Partial<WorldSnapshot>;
  if (data.schemaVersion !== WORLD_SCHEMA_VERSION) {
    throw new Error(`不支持的存档版本: ${String(data.schemaVersion)}`);
  }
  if (typeof data.worldId !== 'string' || typeof data.name !== 'string' || typeof data.worldSeed !== 'number') {
    throw new Error('世界存档缺少关键字段 (worldId / name / worldSeed)');
  }
  const drops = normalizeWorldDrops(data.drops);
  const flotsam = normalizeFlotsam(data.flotsam);
  const players = Object.fromEntries(Object.entries(data.players ?? {}).map(([id, player]) => [id, {
    ...player,
    hunger: normalizeVital(player?.hunger),
    thirst: normalizeVital(player?.thirst),
    oxygen: normalizeVital(player?.oxygen),
    inventory: Array.isArray(player?.inventory)
      ? player.inventory.map(slot => slot && Object.hasOwn(ITEM_REGISTRY, slot.itemId) ? slot : null) : [],
    equipment: Object.fromEntries(Object.entries(player?.equipment ?? {})
      .filter(([, item]) => item?.count === 1 && isWearableItem(item.itemId))),
  }]));
  return {
    schemaVersion: WORLD_SCHEMA_VERSION,
    worldId: data.worldId,
    name: data.name,
    worldSeed: data.worldSeed,
    mode: normalizeWorldDifficulty(data.mode),
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
    ...(typeof data.seasonEpochSec === 'number' && Number.isFinite(data.seasonEpochSec) ? { seasonEpochSec: data.seasonEpochSec } : {}),
    ...(typeof data.dayOffsetSec === 'number' && Number.isFinite(data.dayOffsetSec) ? { dayOffsetSec: data.dayOffsetSec } : {}),
    dayTime: typeof data.dayTime === 'number' && Number.isFinite(data.dayTime) ? data.dayTime : 0.25,
    ...(typeof data.worldTimeMs === 'number' && Number.isFinite(data.worldTimeMs) && data.worldTimeMs >= 0
      ? { worldTimeMs: data.worldTimeMs } : {}),
    constructs: Array.isArray(data.constructs) ? data.constructs.map(ship => ship ? normalizePontoonSupport(normalizeShipCore({
      ...ship, blocks: Object.fromEntries(Object.entries(ship.blocks ?? {}).filter(([, block]) => block?.typeId !== 'deck_lantern')),
    })) : ship) : [createStarterShipConstruct()],
    ...(drops ? { drops } : {}),
    ...(flotsam ? { flotsam } : {}),
    ...(typeof data.nextFlotsamEmergenceAt === 'number' && Number.isFinite(data.nextFlotsamEmergenceAt)
      && data.nextFlotsamEmergenceAt >= 0 ? { nextFlotsamEmergenceAt: data.nextFlotsamEmergenceAt } : {}),
    players,
    worldFlags: data.worldFlags && typeof data.worldFlags === 'object' ? data.worldFlags : {},
  };
}
