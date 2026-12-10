import { getLanguage, t } from './language.js';

const dynamicMessages: readonly (readonly [RegExp, string])[] = [
  [/^联机协议版本不匹配（本地 v(.+) \/ 服务端 v(.+)），请更新客户端$/, '联机协议版本不匹配（本地 v{0} / 服务端 v{1}），请更新客户端'],
  [/^发现新版本 (.+)（当前 (.+)），请更新后进入游戏$/, '发现新版本 {0}（当前 {1}），请更新后进入游戏'],
  [/^客户端版本与服务端不一致（当前服务端 (.+) \/ 协议 v(.+)），请退出并更新游戏后再加入$/, '客户端版本与服务端不一致（当前服务端 {0} / 协议 v{1}），请退出并更新游戏后再加入'],
  [/^初始木筏底盘数量 \((\d+)\) 超过当前上限 \((\d+)\)$/, '初始木筏底盘数量 ({0}) 超过当前上限 ({1})'],
  [/^密码长度需为 (\d+)-(\d+) 位$/, '密码长度需为 {0}-{1} 位'],
  [/^房主 (.+) 已离开，房间已关闭$/, '房主 {0} 已离开，房间已关闭'],
  [/^(.+) 加入了海域$/, '{0} 加入了海域'],
  [/^(.+) 离开了海域$/, '{0} 离开了海域'],
];

/** Matches built-in text from current/older servers. Never call on player chat. */
export function localizeServerText(text: string): string {
  if (getLanguage() !== 'en') return text;
  for (const [pattern, source] of dynamicMessages) {
    const parts = text.match(pattern);
    if (parts) return t(source, ...parts.slice(1));
  }
  return t(text);
}
