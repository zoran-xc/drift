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
  availableBuildId?: string;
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

async function checkStaticBuild(): Promise<string | undefined> {
  const current = document.querySelector<HTMLMetaElement>('meta[name="drift-build"]')?.content;
  if (!current || !/^[a-f0-9]{64}$/.test(current)) return undefined;
  try {
    const response = await fetch('/build-version.json', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (!response.ok) return undefined;
    const report: unknown = await response.json();
    if (!report || typeof report !== 'object' || !('buildId' in report)) return undefined;
    const id = report.buildId;
    return typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) && id !== current ? id : undefined;
  } catch {
    return undefined;
  }
}

export async function verifyClientVersion(): Promise<BootVersionReport> {
  const [server, availableBuildId] = await Promise.all([
    fetchServerVersion().catch(() => null),
    checkStaticBuild(),
  ]);
  const compatibility = server ? checkVersionCompatibility(APP_VERSION, PROTOCOL_VERSION, server)
    : { compatible: true, needsUpdate: false };
  const needsAssets = Boolean(availableBuildId || (server && server.assetVersion !== ASSET_VERSION));
  return {
    clientAppVersion: APP_VERSION,
    clientProtocolVersion: PROTOCOL_VERSION,
    clientWorldSchemaVersion: WORLD_SCHEMA_VERSION,
    clientAssetVersion: ASSET_VERSION,
    server,
    check: { ...compatibility, needsUpdate: compatibility.needsUpdate || needsAssets },
    offline: server === null,
    availableBuildId,
  };
}

/** Load a fresh document without deleting saves, caches, or other apps' service workers. */
export function reloadClientForUpdate(screen = showLoadingScreen(t('正在更新…'))): void {
  screen.phase(t('正在更新…'));
  const url = new URL(window.location.href);
  url.searchParams.set('_v', String(Date.now()));
  // Give the existing page a frame to present the transition before navigation.
  window.setTimeout(() => window.location.replace(url.toString()), 180);
}
