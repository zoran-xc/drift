import { t } from '../i18n/language.js';
import {
  APP_VERSION,
  ASSET_VERSION,
  PROTOCOL_VERSION,
  WORLD_SCHEMA_VERSION,
  checkVersionCompatibility,
  type ServerVersionInfo,
  type VersionCheckResult,
} from '@drift/shared';

const rawApiUrl =
  import.meta.env.VITE_API_URL !== undefined
    ? import.meta.env.VITE_API_URL
    : import.meta.env.DEV
      ? 'http://localhost:2567'
      : '';
const API_BASE = rawApiUrl.replace(/\/+$/, '');

export interface BootVersionReport {
  clientAppVersion: string;
  clientProtocolVersion: number;
  clientWorldSchemaVersion: number;
  clientAssetVersion: string;
  server: ServerVersionInfo | null;
  check: VersionCheckResult;
  offline: boolean;
}

export async function fetchServerVersion(): Promise<ServerVersionInfo> {
  const response = await fetch(`${API_BASE}/api/version?t=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(t("版本校验接口返回 {0}", response.status));
  }
  return (await response.json()) as ServerVersionInfo;
}

export async function verifyClientVersion(): Promise<BootVersionReport> {
  try {
    const server = await fetchServerVersion();
    const check = checkVersionCompatibility(APP_VERSION, PROTOCOL_VERSION, server);
    return {
      clientAppVersion: APP_VERSION,
      clientProtocolVersion: PROTOCOL_VERSION,
      clientWorldSchemaVersion: WORLD_SCHEMA_VERSION,
      clientAssetVersion: ASSET_VERSION,
      server,
      check,
      offline: false,
    };
  } catch {
    return {
      clientAppVersion: APP_VERSION,
      clientProtocolVersion: PROTOCOL_VERSION,
      clientWorldSchemaVersion: WORLD_SCHEMA_VERSION,
      clientAssetVersion: ASSET_VERSION,
      server: null,
      check: { compatible: true, needsUpdate: false },
      offline: true,
    };
  }
}

/**
 * 清理浏览器 Cache Storage 与旧资源缓存，强制拉取最新前端包体
 */
export async function clearClientCachesAndReload(): Promise<void> {
  try {
    if ('caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
  } catch {
    // 忽略清理异常，继续强制刷新
  }
  const url = new URL(window.location.href);
  url.searchParams.set('_v', String(Date.now()));
  window.location.replace(url.toString());
}
