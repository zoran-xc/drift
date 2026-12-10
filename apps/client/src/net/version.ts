import { showLoadingScreen } from '../ui/loading-screen.js';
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
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) {
    throw new Error(t("版本校验接口返回 {0}", response.status));
  }
  return (await response.json()) as ServerVersionInfo;
}

export async function verifyClientVersion(): Promise<BootVersionReport> {
  try {
    const server = await fetchServerVersion();
    const compatibility = checkVersionCompatibility(APP_VERSION, PROTOCOL_VERSION, server);
    const check = compatibility.compatible && server.assetVersion !== ASSET_VERSION
      ? { compatible: true, needsUpdate: true }
      : compatibility;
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

/** Load a fresh document without deleting saves, caches, or other apps' service workers. */
export function reloadClientForUpdate(screen = showLoadingScreen(t('正在更新…'))): void {
  screen.phase(t('正在更新…'));
  const url = new URL(window.location.href);
  url.searchParams.set('_v', String(Date.now()));
  // Give the existing page a frame to present the transition before navigation.
  window.setTimeout(() => window.location.replace(url.toString()), 180);
}
