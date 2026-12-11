import * as THREE from 'three';
import {
  GAME_CONFIG,
  PLASTIC_HOOK_ID,
  getRaftSpawnPoint,
  isPositionOverRaft,
  type AvatarDNA,
  type ConstructData,
  type PlayerPosture,
  type PlayerLife,
  type RaftWaveTransform,
} from '@drift/shared';
import {
  applyAvatarDNA,
  createNameplateSprite,
  createStylizedPlayerMesh,
  disposePlayerMesh,
  setPlayerHeldItem,
  updatePlayerLocomotionAnimation,
  updatePlayerHookHands,
  getPlayerHookRopeOrigin,
} from './player-asset.js';

export interface RoomPlayerVisual {
  sessionId?: string;
  userId: string;
  username: string;
  isHost: boolean;
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  pitch?: number;
  posture?: PlayerPosture;
  life?: PlayerLife;
  carriedBy?: string;
  moving?: boolean;
  sprinting?: boolean;
  heldItemId?: string | null;
  hookPhase?: 'air' | 'water' | 'deck';
  hookX?: number;
  hookY?: number;
  hookZ?: number;
  hookHasCatch?: boolean;
  avatarDna?: AvatarDNA;
}

interface ActiveRemotePlayer {
  userId: string;
  username: string;
  isHost: boolean;
  avatar: THREE.Group;
  nameplate: THREE.Sprite;
  phaseOffset: number;
  currentX: number;
  currentY: number;
  currentZ: number;
  currentYaw: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  verticalVelocity: number;
  posture: PlayerPosture;
  life: PlayerLife;
  carried: boolean;
  moving: boolean;
  sprinting: boolean;
  onRaft: boolean;
  hookActive: boolean;
  lastDnaKey: string;
}

function wrapAngleDiff(target: number, current: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function disposeSprite(sprite: THREE.Sprite): void {
  sprite.material.map?.dispose();
  sprite.material.dispose();
}

export class RemotePlayerManager {
  private readonly scene: THREE.Scene;
  private readonly raftPlayerMount: THREE.Group;
  private readonly players = new Map<string, ActiveRemotePlayer>();

  public constructor(scene: THREE.Scene, raftPlayerMount: THREE.Group) {
    this.scene = scene;
    this.raftPlayerMount = raftPlayerMount;
  }

  public sync(
    list: readonly RoomPlayerVisual[],
    localUserId: string | null,
    construct: ConstructData | null,
  ): void {
    const activeIds = new Set<string>();
    const spawn = getRaftSpawnPoint(construct);

    for (let i = 0; i < list.length; i += 1) {
      const player = list[i];
      if (!player || player.userId === localUserId) continue;
      activeIds.add(player.userId);

      const dnaKey = player.avatarDna ? JSON.stringify(player.avatarDna) : '';
      const existing = this.players.get(player.userId);
      if (existing && existing.username === player.username && existing.isHost === player.isHost) {
        if (player.x !== undefined) existing.targetX = player.x;
        if (player.y !== undefined) existing.targetY = player.y;
        if (player.z !== undefined) existing.targetZ = player.z;
        if (player.yaw !== undefined) existing.targetYaw = player.yaw;
        existing.posture = player.posture ?? 'stand';
        existing.life = player.life ?? 'alive';
        existing.carried = !!player.carriedBy;
        existing.moving = player.moving ?? false;
        existing.sprinting = player.sprinting ?? false;
        existing.hookActive = Boolean(player.hookPhase);
        if (player.hookPhase || player.heldItemId !== undefined) {
          setPlayerHeldItem(existing.avatar, player.hookPhase ? PLASTIC_HOOK_ID : player.heldItemId ?? null);
        }
        if (player.avatarDna && dnaKey !== existing.lastDnaKey) {
          applyAvatarDNA(existing.avatar, player.avatarDna);
          existing.lastDnaKey = dnaKey;
        }
        continue;
      }

      if (existing) {
        existing.avatar.parent?.remove(existing.avatar);
        disposeSprite(existing.nameplate);
        disposePlayerMesh(existing.avatar);
        this.players.delete(player.userId);
      }

      const avatar = createStylizedPlayerMesh({
        isHost: player.isHost,
        username: player.username,
        heldItemId: player.hookPhase ? PLASTIC_HOOK_ID : player.heldItemId ?? null,
        avatarDna: player.avatarDna,
      });
      const nameplate = createNameplateSprite(player.username, player.isHost);
      nameplate.position.set(0, 1.98, 0);
      avatar.add(nameplate);

      const initX = player.x ?? spawn.x;
      const initY = player.y ?? spawn.y;
      const initZ = player.z ?? spawn.z;
      const initYaw = player.yaw ?? 0;

      const created: ActiveRemotePlayer = {
        userId: player.userId,
        username: player.username,
        isHost: player.isHost,
        avatar,
        nameplate,
        phaseOffset: i * 1.45,
        currentX: initX,
        currentY: initY,
        currentZ: initZ,
        currentYaw: initYaw,
        targetX: initX,
        targetY: initY,
        targetZ: initZ,
        targetYaw: initYaw,
        verticalVelocity: 0,
        posture: player.posture ?? 'stand',
        life: player.life ?? 'alive',
        carried: !!player.carriedBy,
        moving: player.moving ?? false,
        sprinting: player.sprinting ?? false,
        onRaft: false,
        hookActive: Boolean(player.hookPhase),
        lastDnaKey: dnaKey,
      };
      this.applyTransform(created, construct);
      this.players.set(player.userId, created);
    }

    for (const [userId, entry] of this.players.entries()) {
      if (!activeIds.has(userId)) {
        entry.avatar.parent?.remove(entry.avatar);
        disposeSprite(entry.nameplate);
        disposePlayerMesh(entry.avatar);
        this.players.delete(userId);
      }
    }
  }

  public getHookRopeOrigin(userId: string, out: THREE.Vector3, direction?: THREE.Vector3): boolean {
    const avatar = this.players.get(userId)?.avatar;
    return avatar ? getPlayerHookRopeOrigin(avatar, out, direction) : false;
  }

  public update(
    dtSec: number,
    elapsedSec: number,
    construct: ConstructData | null,
    waveTransform?: RaftWaveTransform,
  ): void {
    const posAlpha = 1 - Math.exp(-14 * dtSec);
    const yawAlpha = 1 - Math.exp(-16 * dtSec);

    for (const entry of this.players.values()) {
      const prevX = entry.currentX;
      const prevY = entry.currentY;
      const prevZ = entry.currentZ;
      const dx = entry.targetX - entry.currentX;
      const dy = entry.targetY - entry.currentY;
      const dz = entry.targetZ - entry.currentZ;
      let moveDeltaX = 0;
      let moveDeltaZ = 0;
      if (dx * dx + dy * dy + dz * dz > 100) {
        entry.currentX = entry.targetX;
        entry.currentY = entry.targetY;
        entry.currentZ = entry.targetZ;
        entry.currentYaw = entry.targetYaw;
        entry.verticalVelocity = 0;
      } else {
        entry.currentX += dx * posAlpha;
        entry.currentY += dy * posAlpha;
        entry.currentZ += dz * posAlpha;
        entry.currentYaw += wrapAngleDiff(entry.targetYaw, entry.currentYaw) * yawAlpha;
        moveDeltaX = entry.currentX - prevX;
        moveDeltaZ = entry.currentZ - prevZ;
        const rawVy = (entry.currentY - prevY) / Math.max(0.004, dtSec);
        entry.verticalVelocity += (rawVy - entry.verticalVelocity) * Math.min(1, dtSec * 12);
      }

      this.applyTransform(entry, construct);
      updatePlayerLocomotionAnimation(entry.avatar, {
        dtSec,
        timeSec: elapsedSec,
        phaseOffset: entry.phaseOffset,
        moving: entry.moving,
        sprinting: entry.sprinting,
        posture: entry.posture,
        stepDistance: Math.hypot(moveDeltaX, moveDeltaZ),
        moveDeltaX,
        moveDeltaZ,
        facingYaw: entry.currentYaw + Math.PI,
        verticalVelocity: entry.verticalVelocity,
        onRaft: entry.onRaft,
        raftRoll: waveTransform?.roll ?? 0,
        raftPitch: waveTransform?.pitch ?? 0,
      });
      updatePlayerHookHands(entry.avatar, dtSec, 0, entry.hookActive, entry.posture === 'swim');
    }
  }

  private applyTransform(entry: ActiveRemotePlayer, construct: ConstructData | null): void {
    const onRaft =
      entry.posture !== 'swim' &&
      isPositionOverRaft(
        construct,
        entry.currentX,
        entry.currentZ,
        GAME_CONFIG.PLAYER_RADIUS + 0.15,
      );
    entry.onRaft = onRaft;

    const root = entry.avatar;
    root.visible = entry.life !== 'dead';
    root.rotation.order = 'YXZ';
    root.rotation.x = entry.life === 'downed' ? (entry.carried ? -1.43 : -Math.PI * .5) : 0;
    entry.nameplate.visible = entry.life === 'alive';
    if (onRaft && construct) {
      if (root.parent !== this.raftPlayerMount) {
        this.raftPlayerMount.add(root);
      }
      const dx = entry.currentX - construct.origin.x;
      const dz = entry.currentZ - construct.origin.z;
      const cos = Math.cos(construct.yaw);
      const sin = Math.sin(construct.yaw);
      root.position.set(dx * cos - dz * sin, entry.currentY - construct.origin.y, dx * sin + dz * cos);
      root.rotation.y = entry.currentYaw + Math.PI - construct.yaw;
    } else {
      if (root.parent !== this.scene) {
        this.scene.add(root);
      }
      root.position.set(entry.currentX, entry.currentY, entry.currentZ);
      root.rotation.y = entry.currentYaw + Math.PI;
    }
  }

  public clear(): void {
    for (const entry of this.players.values()) {
      entry.avatar.parent?.remove(entry.avatar);
      disposeSprite(entry.nameplate);
      disposePlayerMesh(entry.avatar);
    }
    this.players.clear();
  }
}
