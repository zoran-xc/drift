import { getAimedRaftBuildTarget, RAFT_BUILD_RECIPES } from '@drift/shared';
import type { AppState } from '../../stores/app-store.js';

export function getHudRaftBuildTarget(s: Pick<AppState, 'roomConstruct' | 'raftMotion' | 'inventory' | 'selectedHotbar' | 'players' | 'user'>) {
  const from = s.players.find(player => player.userId === s.user?.id);
  const item = s.inventory[s.selectedHotbar]?.itemId;
  if (!s.roomConstruct || !from || !item) return null;
  if (item !== RAFT_BUILD_RECIPES.deck.item && item !== RAFT_BUILD_RECIPES.pontoon.item) return null;
  const kind = item === RAFT_BUILD_RECIPES.deck.item ? 'deck' : 'pontoon';
  const raft = s.raftMotion ? { ...s.roomConstruct, origin: { ...s.roomConstruct.origin, x: s.raftMotion.x, z: s.raftMotion.z } } : s.roomConstruct;
  const target = getAimedRaftBuildTarget(raft, from, kind);
  if (!target) return null;
  const recipe = RAFT_BUILD_RECIPES[kind];
  const ready = s.inventory.reduce((sum, slot) => sum + (slot?.itemId === recipe.item ? slot.count : 0), 0) >= recipe.cost;
  return { target, ready, cost: recipe.cost, label: kind === 'deck' ? '铺木甲板' : '加装浮筒' };
}
