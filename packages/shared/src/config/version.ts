/**
 * 前后端共享的版本与协议契约。
 * 每次破坏性发版时递增 APP_VERSION / PROTOCOL_VERSION，强制客户端更新后方可联机。
 */
export const APP_VERSION = '0.7.1';
export const PROTOCOL_VERSION = 5;
export const ASSET_VERSION = '0.7.1';

export interface ServerVersionInfo {
  appVersion: string;
  protocolVersion: number;
  worldSchemaVersion: number;
  assetVersion: string;
  serverTime: number;
}

export interface VersionCheckResult {
  compatible: boolean;
  needsUpdate: boolean;
  reason?: string;
}

export function checkVersionCompatibility(
  clientAppVersion: string,
  clientProtocolVersion: number,
  server: ServerVersionInfo,
): VersionCheckResult {
  if (clientProtocolVersion !== server.protocolVersion) {
    return {
      compatible: false,
      needsUpdate: true,
      reason: `联机协议版本不匹配（本地 v${clientProtocolVersion} / 服务端 v${server.protocolVersion}），请更新客户端`,
    };
  }
  if (clientAppVersion !== server.appVersion) {
    return {
      compatible: false,
      needsUpdate: true,
      reason: `发现新版本 ${server.appVersion}（当前 ${clientAppVersion}），请更新后进入游戏`,
    };
  }
  return { compatible: true, needsUpdate: false };
}
