import { t } from '../i18n/language.js';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { migrateWorldSnapshot, type WorldSnapshot } from '@drift/shared';

const DB_NAME = 'drift-worlds';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';

interface DriftWorldDB extends DBSchema {
  worlds: {
    key: string;
    value: WorldSnapshot;
  };
}

let dbPromise: Promise<IDBPDatabase<DriftWorldDB>> | null = null;

function getDb(): Promise<IDBPDatabase<DriftWorldDB>> {
  if (!dbPromise) {
    dbPromise = openDB<DriftWorldDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'worldId' });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * 读取全部本地世界存档，按 updatedAt 降序排列
 */
export async function listWorlds(): Promise<WorldSnapshot[]> {
  const db = await getDb();
  const worlds = await db.getAll(STORE_NAME);
  return worlds.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * 按 worldId 读取单个世界存档
 */
export async function getWorld(worldId: string): Promise<WorldSnapshot | undefined> {
  const db = await getDb();
  return db.get(STORE_NAME, worldId);
}

/**
 * 保存世界存档到 IndexedDB，写入前自动更新 updatedAt
 */
export async function saveWorld(snapshot: WorldSnapshot): Promise<void> {
  const db = await getDb();
  const nextSnapshot: WorldSnapshot = {
    ...snapshot,
    updatedAt: Date.now(),
  };
  await db.put(STORE_NAME, nextSnapshot);
}

/**
 * 删除指定本地世界存档
 */
export async function deleteWorld(worldId: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_NAME, worldId);
}

/**
 * 导出格式化 JSON 字符串（供保存为 .drift.json）
 */
export function exportWorldJson(snapshot: WorldSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

/**
 * 解析并迁移导入的世界 JSON，落盘后返回标准化快照
 */
export async function importWorldJson(rawText: string): Promise<WorldSnapshot> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(t("无法解析存档 JSON 文件，请确认文件内容格式正确"));
  }

  const migrated = migrateWorldSnapshot(parsed);
  const savedSnapshot: WorldSnapshot = {
    ...migrated,
    updatedAt: Date.now(),
  };
  await saveWorld(savedSnapshot);
  return savedSnapshot;
}
