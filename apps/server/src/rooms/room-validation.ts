import { ServerError } from '@colyseus/core';
import {
  APP_VERSION,
  GAME_CONFIG,
  PROTOCOL_VERSION,
  type WorldSnapshot,
} from '@drift/shared';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function assertCompatibleClient(options: unknown): void {
  if (
    !isRecord(options) ||
    options.clientVersion !== APP_VERSION ||
    options.protocolVersion !== PROTOCOL_VERSION
  ) {
    throw new ServerError(
      426,
      `客户端版本与服务端不一致（当前服务端 ${APP_VERSION} / 协议 v${PROTOCOL_VERSION}），请退出并更新游戏后再加入`,
    );
  }
}

export function validateInitialRaftBounds(snapshot: WorldSnapshot): void {
  for (const construct of snapshot.constructs) {
    if (construct?.kind === 'ship' && isRecord(construct.blocks)) {
      const tileCount = Object.keys(construct.blocks).length;
      if (tileCount > GAME_CONFIG.MAX_RAFT_TILES) {
        throw new ServerError(
          400,
          `初始木筏底盘数量 (${tileCount}) 超过当前上限 (${GAME_CONFIG.MAX_RAFT_TILES})`,
        );
      }
    }
  }
}
