import type { WorldDifficulty } from '../world/survival.js';
import type { FlotsamSaveData, SurfaceDriftVelocity } from '../world/flotsam.js';
import type { AvatarDNA } from './avatar.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ConstructKind = 'ship' | 'base';

export type PlayerLife = 'alive' | 'downed' | 'dead';

export type PlayerMode = 'survival' | 'creative' | 'spectator';

export type CameraMode = 'first_person' | 'third_person' | 'free_cam' | 'top_down';

export interface BlockData {
  typeId: string;
  rotation: 0 | 1 | 2 | 3;
  hp: number;
  meta?: Record<string, unknown>;
  /** Low two bits represent the two underside mounts. */
  pontoons?: 1 | 2 | 3;
}

export interface ShipCoreData {
  gx: number;
  gz: number;
  flagType?: 'pennant';
}

export interface ConstructData {
  id: string;
  kind: ConstructKind;
  name: string;
  origin: Vec3;
  yaw: number;
  driftVelocity?: SurfaceDriftVelocity;
  radius: number;
  /** Absent on legacy saves: those worlds keep their original 1.5 m grid. */
  gridSize?: 1;
  /** Marks a ship already migrated to independent pontoon support. */
  pontoonSupportVersion?: 1;
  /** The flag-bearing deck remains at this address through every modification. */
  shipCore?: ShipCoreData;
  /** Raft-local integer cell; non-deck pieces append a canonical mount slot. */
  blocks: Record<string, BlockData>;
}

export interface InventorySlot {
  itemId: string;
  count: number;
  durability?: number;
}

export const EQUIPMENT_SLOTS = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6'] as const;
export const EQUIPMENT_CLAIMS = ['head', 'eyes', 'body', 'back'] as const;
export type EquipmentClaim = (typeof EQUIPMENT_CLAIMS)[number];
export type EquipmentSlot = (typeof EQUIPMENT_SLOTS)[number];
export type EquipmentSlots = Partial<Record<EquipmentSlot, InventorySlot>>;

export interface PlayerSaveData {
  userId: string;
  username: string;
  position: Vec3;
  yaw: number;
  pitch: number;
  mode: PlayerMode;
  hp: number;
  hunger?: number;
  thirst?: number;
  oxygen?: number;
  life?: PlayerLife;
  downedSeconds?: number;
  selectedHotbar: number;
  inventory: (InventorySlot | null)[];
  /** Optional on older saves; omitted when no items are worn. */
  equipment?: EquipmentSlots;
  avatarDna?: AvatarDNA;
}

export type DropPhase = 'air' | 'raft' | 'floating' | 'sinking' | 'settled';

export interface WorldDropSaveData extends Vec3 {
  id: string;
  itemId: string;
  count: number;
  vx: number;
  vy: number;
  vz: number;
  phase: DropPhase;
  createdAt: number;
  waterImpactAt: number;
  waterImpactSpeed: number;
  durability?: number;
  /** Absent in legacy saves, which derive packaging from item and count. */
  boxed?: boolean;
}

export interface WorldSnapshot {
  schemaVersion: 1;
  worldId: string;
  name: string;
  worldSeed: number;
  mode: WorldDifficulty;
  createdAt: number;
  updatedAt: number;
  /** 昼夜进度 [0, 1)，0.25 为正午，0.75 为午夜 */
  dayTime: number;
  /** Last saved authoritative environmental time, without offline elapsed time. */
  worldTimeMs?: number;
  /** Keeps saved daylight phase independent of the world/simulation clock. */
  dayOffsetSec?: number;
  /** Solar time at the first summer midnight, kept across saves. */
  seasonEpochSec?: number;
  constructs: ConstructData[];
  players: Record<string, PlayerSaveData>;
  /** Optional for older schema-v1 worlds. Coordinates and velocity are authoritative. */
  drops?: WorldDropSaveData[];
  flotsam?: FlotsamSaveData[];
  nextFlotsamEmergenceAt?: number;
  worldFlags: Record<string, boolean>;
}

export interface UserProfile {
  id: string;
  username: string;
  createdAt: number;
}
