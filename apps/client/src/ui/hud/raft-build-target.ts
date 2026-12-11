import { canMirrorRaftBuild, getAimedRaftBlock, getAimedRaftBuildTarget, getPlaceableRaftBlock, getRaftBlockMaxHp, getRaftBuildEntry, getRaftBuildPlan, OLD_WOOD_DECK, type RaftBuildKind } from '@drift/shared';
import type { AppState } from '../../stores/app-store.js';

type AimState = Pick<AppState, 'roomConstruct' | 'raftMotion' | 'inventory' | 'selectedHotbar' | 'players' | 'user'> & Partial<Pick<AppState, 'telemetry'>>;
export type HammerBuildMode = string;
export type BuildRotation = 0 | 1 | 2 | 3;

export const DEFAULT_BUILD_MODE = OLD_WOOD_DECK;
export const REFIT_MATERIALS = ['rough', 'wood', 'thatch', 'strong', 'rope'] as const;

export function heldBuildingItem(s: Pick<AimState, 'inventory' | 'selectedHotbar'>): string | null {
  const item = s.inventory[s.selectedHotbar]?.itemId;
  return item && (item === 'tool_hammer' || getPlaceableRaftBlock(item)) ? item : null;
}

export function countBuildMaterial(inventory: AimState['inventory'], id: string): number {
  return inventory.reduce((sum, slot) => sum + (slot?.itemId === id ? slot.count : 0), 0);
}

export function sight(s: AimState) {
  const serverPlayer = s.players.find(player => player.userId === s.user?.id);
  if (!s.roomConstruct || !serverPlayer) return null;
  const { x, y, z, yaw, pitch, eyeHeight } = s.telemetry ?? {};
  const player = x !== undefined && y !== undefined && z !== undefined && yaw !== undefined && pitch !== undefined
    ? { ...serverPlayer, x, y, z, yaw, pitch, eyeHeight } : serverPlayer;
  const raft = s.raftMotion ? { ...s.roomConstruct, origin: { ...s.roomConstruct.origin, x: s.raftMotion.x, z: s.raftMotion.z } } : s.roomConstruct;
  return { player, raft };
}

export function getHudRaftBuildTarget(s: AimState, mode: HammerBuildMode, rotation: BuildRotation, mirrored = false, furnitureAngle = 0, furnitureMirrored = false) {
  const item = heldBuildingItem(s);
  const view = sight(s);
  if (!view || !item) return null;
  const entry = getRaftBuildEntry(mode);
  const refitMaterial = REFIT_MATERIALS.find(material => mode === `refit:${material}`);
  const kind: RaftBuildKind = item !== 'tool_hammer' ? 'place' : refitMaterial ? 'refit'
    : mode === 'repair' || mode === 'upgrade' || mode === 'reinforce' ? mode : 'construct';
  const typeId = refitMaterial ?? entry?.id;
  const mirrorPlacement = kind === 'place' ? furnitureMirrored : kind === 'construct' && mirrored && canMirrorRaftBuild(typeId);
  const target = getAimedRaftBuildTarget(view.raft, view.player, kind, rotation, typeId, mirrorPlacement, furnitureAngle);
  if (!target) return null;
  const plan = getRaftBuildPlan(view.raft, target, view.player, item, s.players);
  const actualBlock = view.raft.blocks[target.key ?? `${target.gx},${target.gy ?? 0},${target.gz}`];
  const blockId = plan?.blockId ?? (kind === 'place' ? getPlaceableRaftBlock(item) : kind === 'construct' ? entry?.id : actualBlock?.typeId);
  if (!blockId) return null;
  const materials = plan?.costs.map(({ item: itemId, count: required }) => ({
    itemId, required, available: countBuildMaterial(s.inventory, itemId),
  })) ?? [];
  const ready = !!plan && materials.every(cost => cost.available >= cost.required);
  return {
    target, ready, blockId, materials,
    blockKey: plan?.key ?? target.key,

    gy: plan?.gy ?? target.gy ?? 0,
    blockRotation: plan?.rotation ?? (kind === 'place' || kind === 'construct' ? rotation : actualBlock?.rotation ?? 0),
    mirrored: plan?.mirrored ?? (target.mirrored ?? (actualBlock?.meta?.mirrored === true)),
    reason: ready ? null : plan ? 'materials' as const : 'position' as const,
  };
}

export function getAimedRaftSample(s: AimState) {
  const view = sight(s);
  const hit = view && getAimedRaftBlock(view.raft, view.player);
  const entry = hit && getRaftBuildEntry(hit.block.typeId);
  return entry && hit ? { mode: entry.id, rotation: hit.block.rotation, mirrored: hit.block.meta?.mirrored === true } : null;
}

export function getAimedRaftToggle(s: AimState) {
  const view = sight(s);
  if (!view) return null;
  const target = getAimedRaftBuildTarget(view.raft, view.player, 'toggle', 0);
  const plan = target && getRaftBuildPlan(view.raft, target, view.player, s.inventory[s.selectedHotbar]?.itemId, s.players);
  if (!plan || !target) return null;
  const block = view.raft.blocks[plan.key];
  return block ? { target, open: block.meta?.open === true } : null;
}

export function getAimedDurability(s: AimState): number | null {
  const view = sight(s);
  if (!view) return null;
  const hit = getAimedRaftBlock(view.raft, view.player);
  if (!hit) return null;
  const max = getRaftBlockMaxHp(hit.block);
  return hit.block.hp < max ? Math.max(0, Math.floor(100 * hit.block.hp / max)) : null;
}

export function getAimedRaftRecovery(s: AimState) {
  const view = sight(s);
  return view && getAimedRaftBuildTarget(view.raft, view.player, 'recover');
}
