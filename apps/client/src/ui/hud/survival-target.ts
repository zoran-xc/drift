import { getStationState, getSurvivalTarget, isStation, type SurvivalAction } from '@drift/shared';
import { getAimedRaftBlock } from '@drift/shared';
import type { AppState } from '../../stores/app-store.js';
import { sight } from './raft-build-target.js';

export const SURVIVAL_PROMPT: Record<SurvivalAction, string> = {
  scoop: '盛取海水', pour: '倒入海水', fill: '取淡水', fuel: '添加木板燃料', load: '放入生食', take: '取出熟食',
};
export function survivalHint(s: AppState) {
  if (!s.inRoom || !s.pointerLocked || s.paused || s.roomRecovery || s.inventoryOpen || s.chatOpen || s.activeModal !== 'none') return null;
  const view = sight(s);
  if (!view || view.player.life !== 'alive') return null;
  const target = getSurvivalTarget(view.raft, view.player, s.inventory[s.selectedHotbar]?.itemId, s.inventory.some(slot => slot?.itemId === 'plank' && slot.count > 0));
  if (target) return { action: target.action, key: target.key, status: undefined };
  const hit = getAimedRaftBlock(view.raft, view.player);
  if (!hit || hit.distance > 3.5 || !isStation(hit.block.typeId)) return null;
  const station = getStationState(hit.block);
  const status = station.burning ? station.water === 'salt' ? '正在蒸馏' : '正在烧烤'
    : station.water === 'fresh' ? '淡水已就绪' : station.food?.startsWith('cooked_') ? '熟食已就绪'
    : station.water === 'salt' || station.food ? '需要木板燃料' : undefined;
  return status ? { status, action: undefined, key: hit.key } : null;
}
