import type { AvatarDNA } from '../types/avatar.js';
import type { ConstructData, DropPhase, EquipmentSlot, EquipmentSlots, InventorySlot, Vec3, WorldSnapshot } from '../types/world.js';
import type { RoomClockState } from '../world/room-clock.js';

export const WORLD_ROOM_NAME = 'world' as const;

export type PlayerPosture = 'stand' | 'crouch' | 'crouch-low' | 'jump' | 'swim';

/** 客户端 -> 服务端消息 */
export const ClientMessage = {
  /** 房主主动请求服务端立刻回传一份最新快照用于落盘 */
  REQUEST_SNAPSHOT: 'request_snapshot',
  ACK_SNAPSHOT: 'ack_snapshot',
  /** 联机聊天消息 */
  CHAT_MESSAGE: 'chat_message',
  /** 玩家位姿与动作状态同步（20Hz） */
  PLAYER_MOVE: 'player_move',
  PLAYER_LIFE: 'player_life',
  SET_WORLD_PAUSED: 'set_world_paused',
  /** 快捷栏切换同步 */
  SELECT_HOTBAR: 'select_hotbar',
  /** 背包格子交换 / 合并 / 拆分 */
  INVENTORY_MOVE: 'inventory_move',
  INVENTORY_EQUIPMENT_MOVE: 'inventory_equipment_move',
  CRAFT_RECIPE: 'craft_recipe',
  EAT_HELD_ITEM: 'eat_held_item',
  SURVIVAL_INTERACT: 'survival_interact',
  /** 丢弃背包某格物品到世界中 */
  INVENTORY_DROP: 'inventory_drop',
  /** 拾取世界中的掉落物 */
  PICKUP_DROP: 'pickup_drop',
  PLASTIC_HOOK: 'plastic_hook',
  BUILD_RAFT_PART: 'build_raft_part',
  /** 地基测试用：发放占位测试物品 */
  /** 更新玩家自定义形象 DNA 并广播全房间 */
  UPDATE_AVATAR_DNA: 'update_avatar_dna',
} as const;

/** 服务端 -> 客户端消息 */
export const ServerMessage = {
  /** 服务端定期或在关键时机下发最新 WorldSnapshot 给房主落盘 */
  SNAPSHOT_SYNC: 'snapshot_sync',
  /** 房间元信息（房间码、房主 ID、世界名、种子、版本） */
  ROOM_META: 'room_meta',
  ROOM_CLOCK: 'room_clock',
  RAFT_CONSTRUCT: 'raft_construct',
  RAFT_MOTION: 'raft_motion',
  /** 聊天/系统通知广播 */
  CHAT_BROADCAST: 'chat_broadcast',
  /** 服务端单发给本人的权威背包状态 */
  INVENTORY_SYNC: 'inventory_sync',
  CRAFT_REJECTED: 'craft_rejected',
  /** 服务端版本更新停机/要求退房升级通知 */
  SERVER_UPDATING: 'server_updating',
} as const;

export type PlasticHookInput =
  | { kind: 'cast'; charge: number }
  | { kind: 'reel'; active: boolean }
  | { kind: 'cancel' };

export type CraftRecipeRejection = 'paused' | 'unavailable' | 'recipe' | 'materials' | 'space';

export interface PlayerMovePayload {
  /** Origin the grounded pose was measured against; omitted for swimmers and older clients. */
  raftOrigin?: { x: number; z: number };
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  posture: PlayerPosture;
  moving: boolean;
  sprinting: boolean;
  seq: number;
  /** Prevent any pre-respawn move from overwriting the new authoritative location. */
  lifeEpoch?: number;
  /** Velocity rejected by the local swept hull collider; server verifies contact independently. */
  raftContact?: Vec3;
  /** Camera geometry for spawn visibility only; never used as player position. */
  fov?: number;
  aspect?: number;
  eyeHeight?: number;
}

export interface SelectHotbarPayload {
  slot: number;
}

export interface InventoryMovePayload {
  fromSlot: number;
  toSlot: number;
  splitHalf?: boolean;
}

export interface InventoryEquipmentMovePayload {
  inventorySlot: number;
  equipmentSlot: EquipmentSlot;
  direction: 'equip' | 'unequip';
}

export type DropChargeLevel = 1 | 2 | 3 | 4;

export interface InventoryDropPayload {
  slot: number;
  count?: number;
  /** The charge affects speed only. Omitted or dragged drops use the lowest tier. */
  chargeLevel?: DropChargeLevel;
  /** Explicit raw throw: discard the item itself instead of enclosing it in a crate. */
  raw?: boolean;
}

export interface PickupDropPayload {
  dropId: string;
}

export type PickedUpItem = Pick<InventorySlot, 'itemId' | 'count'>;

export interface InventorySyncPayload {
  slots: (InventorySlot | null)[];
  selectedHotbar: number;
  equipment?: EquipmentSlots;
  pickedUp?: PickedUpItem[];
}

export interface WorldDropData {
  id: string;
  itemId: string;
  count: number;
  boxed?: boolean;
  x: number;
  y: number;
  z: number;
  onRaft: boolean;
  createdAt: number;
  phase?: DropPhase;
  /** Authoritative room clock, or 0 when no water impact occurred. */
  waterImpactAt?: number;
  waterImpactSpeed?: number;
}

export interface RaftMotion { x: number; z: number; heave: number; pitch: number; roll: number }

export interface RoomMetaPayload {
  roomCode: string;
  roomId: string;
  hostUserId: string;
  worldId: string;
  worldName: string;
  worldSeed: number;
  clock?: RoomClockState;
  raftConstruct?: ConstructData;
  raftMotion?: RaftMotion;
  serverVersion: string;
  protocolVersion: number;
}

export interface ChatBroadcastPayload {
  id: string;
  userId: string;
  username: string;
  text: string;
  timestamp: number;
}

export interface SnapshotRequestPayload {
  requestId: string;
}

export interface SnapshotAckPayload extends SnapshotRequestPayload {
  roomGeneration: string;
  revision: number;
}

export interface SnapshotSyncPayload {
  reason: 'interval' | 'manual' | 'player_change' | 'host_leave' | 'shutdown';
  roomGeneration: string;
  revision: number;
  requestId?: string;
  snapshot: WorldSnapshot;
}

export interface ServerUpdatingPayload {
  reason: 'restart';
  hostCheckpoint: 'saved' | 'unconfirmed';
}

export interface CreateWorldRoomOptions {
  token: string;
  action: 'create';
  clientVersion: string;
  protocolVersion: number;
  snapshot: WorldSnapshot;
  avatarDna?: AvatarDNA;
}

export interface JoinWorldRoomOptions {
  token: string;
  action: 'join';
  clientVersion: string;
  protocolVersion: number;
  roomCode: string;
  avatarDna?: AvatarDNA;
}

export type WorldRoomJoinOptions = CreateWorldRoomOptions | JoinWorldRoomOptions;

export interface RoomResolveResponse {
  roomId: string;
  roomCode: string;
  worldName: string;
  hostUsername: string;
  playerCount: number;
  serverVersion: string;
  protocolVersion: number;
}

export type PlayerLifePayload = { kind: 'respawn' | 'rescue' | 'revive_start' | 'revive_stop' | 'give_up' | 'debug_zero_health' };
