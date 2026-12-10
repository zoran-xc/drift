import type { AvatarDNA } from './avatar.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ConstructKind = 'ship' | 'base';

export type PlayerMode = 'survival' | 'creative' | 'spectator';

export type CameraMode = 'first_person' | 'third_person' | 'free_cam' | 'top_down';

export interface BlockData {
  typeId: string;
  rotation: 0 | 1 | 2 | 3;
  hp: number;
  meta?: Record<string, unknown>;
}

export interface ConstructData {
  id: string;
  kind: ConstructKind;
  name: string;
  origin: Vec3;
  yaw: number;
  radius: number;
  /** key 格式为 "gx,gy,gz" 局部整数坐标 */
  blocks: Record<string, BlockData>;
}

export interface InventorySlot {
  itemId: string;
  count: number;
  durability?: number;
}

export interface PlayerSaveData {
  userId: string;
  username: string;
  position: Vec3;
  yaw: number;
  pitch: number;
  mode: PlayerMode;
  hp: number;
  selectedHotbar: number;
  inventory: (InventorySlot | null)[];
  avatarDna?: AvatarDNA;
}

export interface WorldSnapshot {
  schemaVersion: 1;
  worldId: string;
  name: string;
  worldSeed: number;
  mode: 'standard' | 'chill';
  createdAt: number;
  updatedAt: number;
  /** 昼夜进度 [0, 1)，0.25 为正午，0.75 为午夜 */
  dayTime: number;
  /** Last saved authoritative environmental time, without offline elapsed time. */
  worldTimeMs?: number;
  constructs: ConstructData[];
  players: Record<string, PlayerSaveData>;
  worldFlags: Record<string, boolean>;
}

export interface UserProfile {
  id: string;
  username: string;
  createdAt: number;
}
