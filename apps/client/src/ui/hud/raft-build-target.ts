import { getAimedRaftBlock, getAimedRaftBuildTarget, getPlaceableRaftBlock, getRaftBlockMaxHp, getRaftBuildPlan, RAFT_BUILD_RECIPES, type RaftBuildKind } from '@drift/shared';
import type { AppState } from '../../stores/app-store.js';

type AimState = Pick<AppState, 'roomConstruct' | 'raftMotion' | 'inventory' | 'selectedHotbar' | 'players' | 'user'> & Partial<Pick<AppState, 'telemetry'>>;
export type HammerBuildMode = Exclude<RaftBuildKind, 'place'>;
export type BuildRotation = 0 | 1 | 2 | 3;

export function heldBuildingItem(s: Pick<AimState, 'inventory' | 'selectedHotbar'>): string | null {
  const item = s.inventory[s.selectedHotbar]?.itemId;
  return item && (item === 'tool_hammer' || getPlaceableRaftBlock(item)) ? item : null;
}

function sight(s: AimState) {
  const serverPlayer = s.players.find(player => player.userId === s.user?.id);
  if (!s.roomConstruct || !serverPlayer) return null;
  const { x, y, z, yaw, pitch, eyeHeight } = s.telemetry ?? {};
  const player = x !== undefined && y !== undefined && z !== undefined && yaw !== undefined && pitch !== undefined
    ? { ...serverPlayer, x, y, z, yaw, pitch, eyeHeight } : serverPlayer;
  const raft = s.raftMotion ? { ...s.roomConstruct, origin: { ...s.roomConstruct.origin, x: s.raftMotion.x, z: s.raftMotion.z } } : s.roomConstruct;
  return { player, raft };
}

export function getHudRaftBuildTarget(s: AimState, mode: HammerBuildMode, rotation: BuildRotation) {
  const item = heldBuildingItem(s);
  const view = sight(s);
  if (!view || !item) return null;
  const kind = item === 'tool_hammer' ? mode : 'place';
  const target = getAimedRaftBuildTarget(view.raft, view.player, kind, rotation);
  if (!target) return null;
  const plan = getRaftBuildPlan(view.raft, target, view.player, item, s.players);
  const materials = plan && {
    itemId: plan.item,
    required: plan.cost,
    available: s.inventory.reduce((sum, slot) => sum + (slot?.itemId === plan.item ? slot.count : 0), 0),
  };
  const actualBlock = view.raft.blocks[`${target.gx},${target.gy ?? 0},${target.gz}`];
  const blockId = plan?.blockId ?? (kind === 'place' ? getPlaceableRaftBlock(item)
    : kind === 'repair' || kind === 'upgrade' ? actualBlock?.typeId : RAFT_BUILD_RECIPES[kind].blockId);
  if (!blockId) return null;
  const ready = !!materials && materials.available >= materials.required;
  return {
    target, ready, blockId, materials,
    gy: plan?.gy ?? target.gy ?? 0,
    blockRotation: kind === 'repair' || kind === 'upgrade' ? actualBlock?.rotation ?? 0 : rotation,
    reason: ready ? null : plan ? 'materials' as const : 'position' as const,
  };
}

export function getAimedDurability(s: AimState): number | null {
  const view = sight(s);
  if (!view) return null;
  const hit = getAimedRaftBlock(view.raft, view.player);
  if (!hit) return null;
  const max = getRaftBlockMaxHp(hit.block);
  return hit.block.hp < max ? Math.max(0, Math.floor(100 * hit.block.hp / max)) : null;
}
