/**
 * 前后端共享的版本与协议契约。
 * 客户端显示版本与联机兼容性独立；只有协议变更阻止联机。
 */
export const APP_VERSION = '0.7.1';
export const PROTOCOL_VERSION = 11;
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
  return { compatible: true, needsUpdate: clientAppVersion !== server.appVersion };
}
