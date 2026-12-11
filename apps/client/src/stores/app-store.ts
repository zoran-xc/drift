import type { RoomRecovery } from '../net/room-recovery.js';
import { create } from 'zustand';
import {
  GAME_CONFIG,
  type AvatarDNA,
  type ChatBroadcastPayload,
  type ConstructData,
  type EquipmentSlots,
  type FlotsamBody,
  type InventorySlot,
  type PickedUpItem,
  type PlayerPosture,
  type PlayerLife,
  type RoomMetaPayload,
  type RaftMotion,
  type RoomClockState,
  type UserProfile,
  type WorldDropData,
  type WorldSnapshot,
} from '@drift/shared';
import type { BootVersionReport } from '../net/version.js';

export interface RoomPlayerItem {
  sessionId: string;
  userId: string;
  username: string;
  isHost: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  posture: PlayerPosture;
  hp: number;
  hunger: number;
  thirst: number;
  oxygen: number;
  life: PlayerLife;
  carriedBy: string;
  downedSeconds?: number;
  reviveProgress?: number;
  lifeEpoch: number;
  moving: boolean;
  sprinting: boolean;
  selectedHotbar: number;
  avatarDna?: AvatarDNA;
  hookPhase?: 'air' | 'water' | 'deck';
  hookX?: number;
  hookY?: number;
  hookZ?: number;
  hookHasCatch?: boolean;
}

export interface LocalPlayerTelemetry {
  yaw?: number;
  pitch?: number;
  eyeHeight?: number;
  posture: PlayerPosture;
  onRaft: boolean;
  underwater: boolean;
  x: number;
  y: number;
  z: number;
}

export type ActiveModal = 'none' | 'auth' | 'worlds' | 'join' | 'settings' | 'studio' | 'character';

type PickupNotice = PickedUpItem & { id: number };
let nextPickupNoticeId = 0;

function createEmptyInventory(): (InventorySlot | null)[] {
  return Array.from({ length: GAME_CONFIG.INVENTORY_SIZE }, () => null);
}

export interface AppState {
  versionReport: BootVersionReport | null;

  token: string | null;
  user: UserProfile | null;
  authLoading: boolean;

  worlds: WorldSnapshot[];
  activeSnapshot: WorldSnapshot | null;

  activeModal: ActiveModal;
  paused: boolean;
  inventoryOpen: boolean;
  equipment: EquipmentSlots;
  pointerLocked: boolean;
  chatOpen: boolean;
  selectedHotbar: number;
  inventory: (InventorySlot | null)[];
  pickupNotices: PickupNotice[];
  worldDrops: WorldDropData[];
  flotsam: FlotsamBody[];
  focusedDrop: (WorldDropData & { salvageName?: string }) | null;
  telemetry: LocalPlayerTelemetry;

  inRoom: boolean;
  roomMeta: RoomMetaPayload | null;
  roomConstruct: ConstructData | null;
  setRoomConstruct: (construct: ConstructData | null) => void;
  raftMotion: RaftMotion | null;
  setRaftMotion: (motion: RaftMotion | null) => void;
  roomRecovery: RoomRecovery | null;
  setRoomRecovery: (value: RoomRecovery | null) => void;
  roomClock: RoomClockState | null;
  players: RoomPlayerItem[];
  chatMessages: ChatBroadcastPayload[];
  lastSavedAt: number | null;
  isHost: boolean;
  connecting: boolean;

  error: string | null;
  notice: string | null;

  setVersionReport: (report: BootVersionReport) => void;
  setActiveModal: (modal: ActiveModal) => void;
  setPaused: (paused: boolean) => void;
  setInventoryOpen: (open: boolean) => void;
  setPointerLocked: (locked: boolean) => void;
  setChatOpen: (open: boolean) => void;
  setSelectedHotbar: (slotIndex: number) => void;
  setInventory: (slots: (InventorySlot | null)[], selectedHotbar?: number, equipment?: EquipmentSlots, pickedUp?: PickedUpItem[]) => void;
  dismissPickupNotice: (id: number) => void;
  setFocusedDrop: (drop: WorldDropData | null) => void;
  setTelemetry: (telemetry: LocalPlayerTelemetry) => void;

  setAuth: (token: string | null, user: UserProfile | null) => void;
  setAuthLoading: (authLoading: boolean) => void;
  logout: () => void;
  setWorlds: (worlds: WorldSnapshot[]) => void;
  setActiveSnapshot: (snapshot: WorldSnapshot | null) => void;

  setConnecting: (connecting: boolean) => void;
  enterRoom: (isHost: boolean, lastSavedAt?: number | null, snapshot?: WorldSnapshot | null) => void;
  setRoomMeta: (roomMeta: RoomMetaPayload | null) => void;
  setRoomClock: (roomClock: RoomClockState | null) => void;
  appendChatMessage: (message: ChatBroadcastPayload) => void;
  setLastSavedAt: (lastSavedAt: number | null) => void;
  resetRoomState: () => void;

  setError: (error: string | null) => void;
  setNotice: (notice: string | null) => void;
  clearAlerts: () => void;
}

const MAX_CHAT_HISTORY = 200;

const DEFAULT_TELEMETRY: LocalPlayerTelemetry = {
  posture: 'stand',
  onRaft: true,
  underwater: false,
  x: 0.75,
  y: 0.11,
  z: 0.75,
};

export const useAppStore = create<AppState>()((set) => ({
  versionReport: null,

  token: null,
  user: null,
  authLoading: false,

  worlds: [],
  activeSnapshot: null,

  activeModal: 'none',
  paused: false,
  inventoryOpen: false,
  equipment: {},
  pointerLocked: false,
  chatOpen: false,
  selectedHotbar: 0,
  inventory: createEmptyInventory(),
  pickupNotices: [],
  worldDrops: [],
  flotsam: [],
  focusedDrop: null,
  telemetry: DEFAULT_TELEMETRY,

  inRoom: false,
  roomMeta: null,
  roomConstruct: null,
  raftMotion: null,
  roomRecovery: null,
  roomClock: null,
  players: [],
  chatMessages: [],
  lastSavedAt: null,
  isHost: false,
  connecting: false,

  error: null,
  notice: null,

  setVersionReport: (versionReport) => set({ versionReport }),
  setActiveModal: (activeModal) => set({ activeModal }),
  setPaused: (paused) => set({ paused }),
  setInventoryOpen: (inventoryOpen) => set({ inventoryOpen }),
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
  setChatOpen: (chatOpen) => set({ chatOpen }),
  setSelectedHotbar: (selectedHotbar) => set({ selectedHotbar }),
  setInventory: (slots, selectedHotbar, equipment, pickedUp) =>
    set((state) => ({
      inventory: slots,
      pickupNotices: pickedUp?.length
        ? [...state.pickupNotices, ...pickedUp.map((item) => ({ ...item, id: ++nextPickupNoticeId }))]
        : state.pickupNotices,
      equipment: equipment ?? state.equipment,
      selectedHotbar:
        typeof selectedHotbar === 'number' ? selectedHotbar : state.selectedHotbar,
    })),
  dismissPickupNotice: (id) => set((state) => ({ pickupNotices: state.pickupNotices.filter((notice) => notice.id !== id) })),
  setFocusedDrop: (focusedDrop) => set({ focusedDrop }),
  setTelemetry: (telemetry) => set({ telemetry }),

  setAuth: (token, user) => set({ token, user }),
  setAuthLoading: (authLoading) => set({ authLoading }),
  logout: () =>
    set({
      token: null,
      user: null,
      activeSnapshot: null,
      activeModal: 'none',
      paused: false,
      inventoryOpen: false,
      equipment: {},
      pointerLocked: false,
      chatOpen: false,
      inventory: createEmptyInventory(),
      pickupNotices: [],
      worldDrops: [],
      flotsam: [],
      focusedDrop: null,
      inRoom: false,
      roomMeta: null,
      roomConstruct: null,
      raftMotion: null,
      roomRecovery: null,
      roomClock: null,
      players: [],
      chatMessages: [],
      lastSavedAt: null,
      isHost: false,
      connecting: false,
      telemetry: DEFAULT_TELEMETRY,
      error: null,
      notice: null,
    }),

  setWorlds: (worlds) => set({ worlds }),
  setActiveSnapshot: (activeSnapshot) => set({ activeSnapshot }),
  setRoomConstruct: (roomConstruct) => set({ roomConstruct }),
  setRaftMotion: (raftMotion) => set({ raftMotion }),

  setConnecting: (connecting) => set({ connecting }),
  enterRoom: (isHost, lastSavedAt = null, snapshot = null) =>
    set({
      inRoom: true,
      isHost,
      lastSavedAt,
      activeSnapshot: snapshot,
      activeModal: 'none',
      paused: false,
      inventoryOpen: false,
      equipment: {},
      pointerLocked: false,
      chatOpen: false,
      inventory: createEmptyInventory(),
      pickupNotices: [],
      worldDrops: [],
      flotsam: [],
      focusedDrop: null,
      connecting: false,
      players: [],
      chatMessages: [],
      roomMeta: null,
      roomConstruct: null,
      raftMotion: null,
      roomClock: null,
      telemetry: DEFAULT_TELEMETRY,
    }),
  setRoomMeta: (roomMeta) => set({ roomMeta }),
  setRoomRecovery: (roomRecovery) => set({ roomRecovery }),
  setRoomClock: (roomClock) => set({ roomClock }),
  appendChatMessage: (message) =>
    set((state) => {
      const next = [...state.chatMessages, message];
      if (next.length > MAX_CHAT_HISTORY) {
        return { chatMessages: next.slice(next.length - MAX_CHAT_HISTORY) };
      }
      return { chatMessages: next };
    }),
  setLastSavedAt: (lastSavedAt) => set({ lastSavedAt }),
  resetRoomState: () =>
    set({
      inRoom: false,
      paused: false,
      inventoryOpen: false,
      equipment: {},
      pointerLocked: false,
      chatOpen: false,
      inventory: createEmptyInventory(),
      pickupNotices: [],
      worldDrops: [],
      flotsam: [],
      focusedDrop: null,
      activeSnapshot: null,
      roomMeta: null,
      roomConstruct: null,
      raftMotion: null,
      roomClock: null,
      players: [],
      chatMessages: [],
      lastSavedAt: null,
      isHost: false,
      connecting: false,
    }),

  setError: (error) => set({ error }),
  setNotice: (notice) => set({ notice }),
  clearAlerts: () => set({ error: null, notice: null }),
}));
