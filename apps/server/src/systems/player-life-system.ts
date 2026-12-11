import { isCrouching, getInitialRaftSpawnPoint, normalizeVital, isPositionOverRaft, RAFT_DECK_TOP_Y,
  type ConstructData, type PlayerSaveData } from '@drift/shared';
import type { PlayerRoomState } from '../rooms/world-state.js';

const RESCUE_REACH = 2.2;

export function loadPlayerLife(player: PlayerRoomState, save: PlayerSaveData): void {
  player.hp = Number.isFinite(save.hp) ? Math.max(0, Math.min(save.hp, 100)) : 100;
  player.hunger = normalizeVital(save.hunger);
  player.thirst = normalizeVital(save.thirst);
  player.oxygen = normalizeVital(save.oxygen);
  player.life = player.hp > 0 ? 'alive' : save.life === 'downed' ? 'downed' : 'dead';
  const remaining = typeof save.downedSeconds === 'number' && Number.isFinite(save.downedSeconds) ? save.downedSeconds : DOWNED_SECONDS;
  player.downedSeconds = player.life === 'downed' ? Math.min(DOWNED_SECONDS, Math.max(0, remaining)) : 0;
  savePlayerLife(player, save);
}

export function savePlayerLife(player: PlayerRoomState, save?: PlayerSaveData): void {
  if (!save) return;
  save.hp = player.hp;
  save.hunger = player.hunger;
  save.thirst = player.thirst;
  save.oxygen = player.oxygen;
  save.life = player.life;
  save.downedSeconds = player.life === 'downed' ? player.downedSeconds : undefined;
  save.position = { x: player.x, y: player.y, z: player.z };
  save.yaw = player.yaw;
  save.pitch = player.pitch;
}

function restore(player: PlayerRoomState): void {
  player.hp = 100;
  player.hunger = 100;
  player.thirst = 100;
  player.oxygen = 100;
  player.headUnderwater = false;
  player.life = 'alive';
  player.downedSeconds = 0;
  player.reviveProgress = 0;
  player.carriedBy = '';
  player.pitch = 0;
  player.posture = 'stand';
  player.moving = false;
  player.sprinting = false;
  player.lifeEpoch++;
}

export function respawnPlayer(player: PlayerRoomState, ship?: ConstructData): boolean {
  if (player.life !== 'dead') return false;
  const spawn = getInitialRaftSpawnPoint(ship);
  player.x = spawn.x;
  player.y = spawn.y;
  player.z = spawn.z;
  if (ship) player.yaw = ship.yaw;
  restore(player);
  player.hp = 60;
  player.thirst = player.hunger = 50;
  return true;
}

function carryTo(player: PlayerRoomState, carrier: PlayerRoomState): void {
  player.x = carrier.x + Math.cos(carrier.yaw) * .36;
  player.y = carrier.y + .62;
  player.z = carrier.z - Math.sin(carrier.yaw) * .36;
  player.yaw = carrier.yaw;
}

export function assistPlayer(rescuer: PlayerRoomState, connectedPlayers: readonly PlayerRoomState[], ship?: ConstructData): PlayerRoomState | null {
  if (rescuer.life !== 'alive') return null;
  const carried = connectedPlayers.find(player => player.life === 'downed' && player.carriedBy === rescuer.userId);
  if (carried) {
    if (!ship || (rescuer.posture !== 'stand' && !isCrouching(rescuer.posture))
        || Math.abs(rescuer.y - ship.origin.y - RAFT_DECK_TOP_Y) > .25
        || !isPositionOverRaft(ship, rescuer.x, rescuer.z, 0)) return null;
    carried.x = rescuer.x;
    carried.y = rescuer.y;
    carried.z = rescuer.z;
    restore(carried);
    return carried;
  }
  let nearest: PlayerRoomState | null = null;
  let distance = RESCUE_REACH;
  for (const player of connectedPlayers) {
    if (player.life !== 'downed' || player.carriedBy) continue;
    const reach = Math.hypot(player.x - rescuer.x, player.y - rescuer.y, player.z - rescuer.z);
    if (reach <= distance) { nearest = player; distance = reach; }
  }
  if (nearest) {
    nearest.carriedBy = rescuer.userId;
    carryTo(nearest, rescuer);
  }
  return nearest;
}

/** Only the authority changes life status. A connected living teammate is the only rescue source. */
export function advancePlayerLife(
  players: readonly PlayerRoomState[], connected: ReadonlySet<string>, onChange: (p: PlayerRoomState) => void, seconds = 0,
): void {
  for (const player of players) {
    if (player.life === 'alive' && player.hp <= 0) {
      player.hp = 0;
      player.life = 'downed';
      player.downedSeconds = DOWNED_SECONDS;
      player.moving = false;
      player.sprinting = false;
      const partner = players.some(p => p !== player && p.life === 'alive' && p.hp > 0 && connected.has(p.userId));
      if (!partner) player.life = 'dead';
      onChange(player);
    } else if (player.life === 'downed') {
      const teammates = players.filter(p => p !== player && p.life === 'alive' && p.hp > 0 && connected.has(p.userId));
      player.downedSeconds = Math.max(0, player.downedSeconds - seconds);
      if (teammates.length === 0 || player.downedSeconds <= 0) {
        player.life = 'dead';
        player.carriedBy = '';
        onChange(player);
        continue;
      }
      if (!player.carriedBy) continue;
      const carrier = teammates.find(p => p.userId === player.carriedBy);
      if (!carrier) player.carriedBy = '';
      else carryTo(player, carrier);
      onChange(player);
    }
  }
}

export const REVIVE_SECONDS = 3;
export const REVIVE_REACH = 2.5;
export const DOWNED_SECONDS = 60;

export function findReviveTarget(rescuer: PlayerRoomState, players: readonly PlayerRoomState[]) {
  if (rescuer.life !== 'alive') return;
  let best: PlayerRoomState | undefined;
  let reach = REVIVE_REACH;
  for (const p of players) {
    if (p.life !== 'downed' || p.carriedBy) continue;
    const d = Math.hypot(p.x - rescuer.x, p.y - rescuer.y, p.z - rescuer.z);
    if (d <= reach) { best = p; reach = d; }
  }
  return best;
}

export function reviveOnSite(player: PlayerRoomState) {
  const { hunger, thirst } = player;
  restore(player);
  player.hp = 35;
  player.hunger = Math.max(20, hunger);
  player.thirst = Math.max(20, thirst);
}
