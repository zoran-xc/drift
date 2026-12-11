import { normalizeVital } from '@drift/shared';
import { localizeServerText } from '../i18n/server-text.js';
import { t } from '../i18n/language.js';
import { Client, type Room } from 'colyseus.js';
import {
  APP_VERSION,
  isFlotsamKind,
  ClientMessage,
  type ConstructData,
  type RaftBuildTarget,
  type RaftMotion,
  PROTOCOL_VERSION,
  ROOM_HOST_RECONNECTING,
  ROOM_RESUME_TICKET,
  type HostReconnectStatus,
  RAFT_DECK_TOP_Y,
  ServerMessage,
  WORLD_ROOM_NAME,
  migrateWorldSnapshot,
  sanitizeAvatarDNA,
  type AvatarDNA,
  type ChatBroadcastPayload,
  type CraftRecipeRejection,
  type CreateWorldRoomOptions,
  type FlotsamBody,
  type InventoryDropPayload,
  type InventoryMovePayload,
  type InventorySyncPayload,
  type InventoryEquipmentMovePayload,
  type JoinWorldRoomOptions,
  type PickupDropPayload,
  type PlasticHookInput,
  type PlayerMovePayload,
  type PlayerPosture,
  type PlayerLifePayload,
  type RoomMetaPayload,
  type RoomClockState,
  type SelectHotbarPayload,
  type SnapshotSyncPayload,
  type WorldDropData,
  type WorldSnapshot,
} from '@drift/shared';
import { rememberRecentPlay } from '../storage/recent-play.js';
import { getWorld, listWorlds, saveWorld } from '../storage/world-db.js';
import { RoomCheckpoints, type CheckpointResult } from './checkpoint.js';
import { useAppStore, type RoomPlayerItem } from '../stores/app-store.js';
import { resolveRoomCode } from './api.js';
import {
  readResumeIdentity, reserveResumeSeat, retryRoomResume, RoomResumeHttpError, storeResumeIdentity,
  type RoomResumeDescriptor, type RoomResumeIdentity,
} from './room-recovery.js';

function resolveDefaultWsUrl(): string {
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  if (import.meta.env.DEV) {
    return 'ws://localhost:2567';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

export const WS_BASE_URL = resolveDefaultWsUrl().replace(/\/+$/, '');

interface RemotePlayerLike {
  sessionId?: unknown;
  userId?: unknown;
  username?: unknown;
  isHost?: unknown;
  x?: unknown;
  y?: unknown;
  z?: unknown;
  yaw?: unknown;
  pitch?: unknown;
  posture?: unknown;
  moving?: unknown;
  sprinting?: unknown;
  selectedHotbar?: unknown;
  avatarDnaJson?: unknown;
  hookPhase?: unknown;
  hookX?: unknown;
  hookY?: unknown;
  hookZ?: unknown;
  hookHasCatch?: unknown;
  hp?: unknown;
  hunger?: unknown;
  thirst?: unknown;
  oxygen?: unknown;
  life?: unknown;
  carriedBy?: unknown;
  downedSeconds?: unknown;
  reviveProgress?: unknown;
  lifeEpoch?: unknown;
}

function parseAvatarDnaJson(raw: unknown): AvatarDNA | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  try {
    return sanitizeAvatarDNA(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function parsePosture(raw: unknown): PlayerPosture {
  if (raw === 'crouch' || raw === 'crouch-low' || raw === 'jump' || raw === 'swim') {
    return raw;
  }
  return 'stand';
}

function finiteOr(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

interface PlayersMapLike {
  forEach?: (callback: (player: RemotePlayerLike, key: string) => void) => void;
}

interface RemoteDropLike {
  boxed?: unknown;
  id?: unknown;
  itemId?: unknown;
  count?: unknown;
  x?: unknown;
  y?: unknown;
  z?: unknown;
  onRaft?: unknown;
  createdAt?: unknown;
  phase?: unknown;
  waterImpactAt?: unknown;
  waterImpactSpeed?: unknown;
}

interface DropsMapLike {
  forEach?: (callback: (drop: RemoteDropLike, key: string) => void) => void;
}

interface WorldRoomStateLike {
  players?: PlayersMapLike;
  drops?: DropsMapLike;
  flotsam?: ArrayLike<{ x?: unknown; z?: unknown; kind?: unknown; active?: unknown; generation?: unknown; surfaceOffset?: unknown; emerging?: unknown }>;
  hostUserId?: unknown;
}

const colyseusClient = new Client(WS_BASE_URL);

let activeRoom: Room<WorldRoomStateLike> | null = null;
let roomCheckpoints: RoomCheckpoints | null = null;
let intentionalLeave = false;
let lastBackgroundCheckpointAt = 0;
let resumeIdentity: RoomResumeDescriptor | null = null;
let resumeAttempt: AbortController | null = null;

export function cancelRoomRecovery(): void {
  resumeAttempt?.abort();
  resumeAttempt = null;
  resumeIdentity = null;
  storeResumeIdentity(null);
  useAppStore.getState().setRoomRecovery(null);
}

async function connectResumeRoom(
  descriptor: RoomResumeDescriptor, authToken: string, signal: AbortSignal,
): Promise<Room<WorldRoomStateLike>> {
  const seat = await reserveResumeSeat(descriptor, authToken, signal);
  signal.throwIfAborted();
  const opening = colyseusClient.consumeSeatReservation<WorldRoomStateLike>(seat);
  // A late socket must not leak into the current session after cancellation.
  opening.then((room) => {
    if (signal.aborted) void room.leave(false).catch(() => {});
  }).catch(() => {});
  return await new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    opening.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function resumeLastRoom(): Promise<void> {
  const store = useAppStore.getState();
  if (activeRoom || resumeAttempt || store.connecting || !store.token || !store.user) return;
  const descriptor = resumeIdentity?.userId === store.user.id ? resumeIdentity : readResumeIdentity(store.user.id);
  if (!descriptor) return;
  if (descriptor.planned) {
    store.setRoomRecovery({ phase: 'restart', identity: descriptor, checkpoint: descriptor.planned });
    return;
  }
  const controller = new AbortController();
  resumeAttempt = controller;
  const token = store.token;
  const lostAt = descriptor.lostAt ?? Date.now();
  const recovery = { ...descriptor, lostAt };
  resumeIdentity = recovery;
  storeResumeIdentity(recovery);
  store.setRoomRecovery({ phase: 'reconnecting', identity: recovery });
  try {
    const room = await retryRoomResume({ lostAt, signal: controller.signal,
      connect: (signal) => connectResumeRoom(recovery, token, signal) });
    if (controller.signal.aborted || activeRoom || useAppStore.getState().user?.id !== recovery.userId) {
      void room.leave(false).catch(() => {});
      return;
    }
    const state = useAppStore.getState();
    state.enterRoom(recovery.isHost, state.lastSavedAt, state.activeSnapshot);
    state.setRoomRecovery(null);
    bindRoomEvents(room);
    state.setNotice(t('已重新连接到原房间'));
  } catch (error) {
    if (controller.signal.aborted || useAppStore.getState().user?.id !== recovery.userId) return;
    const status = error instanceof RoomResumeHttpError ? error.status : 410;
    const phase = status === 401 ? 'auth' : status === 426 ? 'update' : 'unavailable';
    if (phase === 'unavailable') {
      resumeIdentity = null;
      storeResumeIdentity(null);
    }
    store.setRoomRecovery({ phase, identity: recovery });
  } finally {
    if (resumeAttempt === controller) resumeAttempt = null;
  }
}


function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return localizeServerText(err.message);
  }
  return fallback;
}

function extractPlayersFromState(
  state: WorldRoomStateLike | undefined,
  knownHostUserId: string | null,
): RoomPlayerItem[] {
  if (!state || !state.players) {
    return [];
  }

  const stateHostUserId =
    typeof state.hostUserId === 'string' && state.hostUserId.length > 0
      ? state.hostUserId
      : knownHostUserId;

  const list: RoomPlayerItem[] = [];
  const pushPlayer = (raw: RemotePlayerLike, key: string): void => {
    const userId = typeof raw.userId === 'string' && raw.userId.length > 0 ? raw.userId : key;
    const sessionId =
      typeof raw.sessionId === 'string' && raw.sessionId.length > 0 ? raw.sessionId : key;
    const username =
      typeof raw.username === 'string' && raw.username.length > 0 ? raw.username : t("未知玩家");
    const isHost =
      typeof raw.isHost === 'boolean'
        ? raw.isHost
        : Boolean(stateHostUserId && userId === stateHostUserId);

    list.push({
      sessionId,
      userId,
      username,
      isHost,
      x: finiteOr(raw.x, 0.75),
      y: finiteOr(raw.y, RAFT_DECK_TOP_Y),
      z: finiteOr(raw.z, 0.75),
      yaw: finiteOr(raw.yaw, 0),
      pitch: finiteOr(raw.pitch, 0),
      posture: parsePosture(raw.posture),
      hp: normalizeVital(raw.hp),
      hunger: normalizeVital(raw.hunger),
      thirst: normalizeVital(raw.thirst),
      oxygen: normalizeVital(raw.oxygen),
      life: raw.life === 'downed' || raw.life === 'dead' ? raw.life : 'alive',
      carriedBy: typeof raw.carriedBy === 'string' ? raw.carriedBy : '',
      downedSeconds: finiteOr(raw.downedSeconds, 0),
      reviveProgress: finiteOr(raw.reviveProgress, 0),
      lifeEpoch: finiteOr(raw.lifeEpoch, 0),
      moving: typeof raw.moving === 'boolean' ? raw.moving : false,
      sprinting: typeof raw.sprinting === 'boolean' ? raw.sprinting : false,
      selectedHotbar: finiteOr(raw.selectedHotbar, 0),
      avatarDna: parseAvatarDnaJson(raw.avatarDnaJson),
      hookPhase: raw.hookPhase === 'air' || raw.hookPhase === 'water' || raw.hookPhase === 'deck' ? raw.hookPhase : undefined,
      hookX: finiteOr(raw.hookX, 0),
      hookY: finiteOr(raw.hookY, 0),
      hookZ: finiteOr(raw.hookZ, 0),
      hookHasCatch: raw.hookHasCatch === true,
    });
  };

  if (typeof state.players.forEach === 'function') {
    state.players.forEach((player, key) => {
      pushPlayer(player, key);
    });
  } else {
    const record = state.players as Record<string, RemotePlayerLike>;
    for (const [key, player] of Object.entries(record)) {
      if (player && typeof player === 'object') {
        pushPlayer(player, key);
      }
    }
  }

  return list.sort((a, b) => {
    if (a.isHost !== b.isHost) {
      return a.isHost ? -1 : 1;
    }
    return a.username.localeCompare(b.username, 'zh-CN');
  });
}

function extractDropsFromState(state: WorldRoomStateLike | undefined): WorldDropData[] {
  if (!state || !state.drops) {
    return [];
  }
  const drops: WorldDropData[] = [];
  const pushDrop = (raw: RemoteDropLike, key: string): void => {
    const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : key;
    const itemId = typeof raw.itemId === 'string' ? raw.itemId : '';
    if (!itemId) return;
    const { phase } = raw;
    const physicsPhase = phase === 'air' || phase === 'raft' || phase === 'floating' ||
      phase === 'sinking' || phase === 'settled' ? phase : undefined;
    drops.push({
      id,
      itemId,
      count: finiteOr(raw.count, 1),
      ...(typeof raw.boxed === 'boolean' ? { boxed: raw.boxed } : {}),
      x: finiteOr(raw.x, 0),
      y: finiteOr(raw.y, 0),
      z: finiteOr(raw.z, 0),
      onRaft: typeof raw.onRaft === 'boolean' ? raw.onRaft : true,
      createdAt: finiteOr(raw.createdAt, 0),
      phase: physicsPhase,
      waterImpactAt: finiteOr(raw.waterImpactAt, 0),
      waterImpactSpeed: finiteOr(raw.waterImpactSpeed, 0),
    });
  };

  if (typeof state.drops.forEach === 'function') {
    state.drops.forEach((drop, key) => pushDrop(drop, key));
  } else {
    const record = state.drops as Record<string, RemoteDropLike>;
    for (const [key, drop] of Object.entries(record)) {
      if (drop && typeof drop === 'object') {
        pushDrop(drop, key);
      }
    }
  }
  return drops;
}

function syncRoomState(state: WorldRoomStateLike | undefined): void {
  const store = useAppStore.getState();
  const hostUserId = store.roomMeta?.hostUserId ?? null;
  const flotsam: FlotsamBody[] = Array.from(state?.flotsam ?? [], (body) => ({
    x: finiteOr(body?.x, 0),
    z: finiteOr(body?.z, 0),
    kind: isFlotsamKind(body?.kind) ? body.kind : 'plank',
    active: body?.active === true && isFlotsamKind(body.kind),
    generation: finiteOr(body?.generation, 0),
    surfaceOffset: Math.min(0, finiteOr(body?.surfaceOffset, 0)),
    emerging: body?.emerging === true,
  }));
  const players = extractPlayersFromState(state, hostUserId);
  const playersUnchanged = players.length === store.players.length && players.every((player, i) => {
    const prev = store.players[i];
    if (!prev) return false;
    return (Object.keys(player) as (keyof RoomPlayerItem)[]).every((key) => {
      if (key === 'avatarDna') {
        return JSON.stringify(player.avatarDna) === JSON.stringify(prev.avatarDna);
      }
      return player[key] === prev[key];
    });
  });
  useAppStore.setState({
    players: playersUnchanged ? store.players : players,
    worldDrops: extractDropsFromState(state),
    flotsam,
  });
}

function setRoomCheckpoint(room: Room<WorldRoomStateLike> | null): void {
  roomCheckpoints?.stop();
  const lastSavedAt = useAppStore.getState().lastSavedAt;
  roomCheckpoints = room ? new RoomCheckpoints(room.roomId, saveWorld, lastSavedAt) : null;
  lastBackgroundCheckpointAt = 0;
}

function saveWhenBackgrounded(): void {
  const state = useAppStore.getState();
  if (document.visibilityState !== 'hidden' || !state.inRoom || !state.isHost) return;
  const now = Date.now();
  if (now - lastBackgroundCheckpointAt < 5000) return;
  lastBackgroundCheckpointAt = now;
  // Best effort only: a browser can close before the server or IndexedDB replies.
  void requestFreshCheckpoint();
}

function bindRoomEvents(room: Room<WorldRoomStateLike>): void {
  activeRoom = room;
  setRoomCheckpoint(room);
  intentionalLeave = false;
  document.addEventListener('visibilitychange', saveWhenBackgrounded);

  room.onStateChange((state) => {
    if (activeRoom === room) syncRoomState(state);
  });

  room.onMessage<RoomMetaPayload>(ServerMessage.ROOM_META, (meta) => {
    if (activeRoom !== room) return;
    const store = useAppStore.getState();
    store.setRoomMeta(meta);
    store.setRoomConstruct(meta.raftConstruct ?? null);
    store.setRaftMotion(meta.raftMotion ?? null);
    store.setRoomClock(meta.clock ?? null);
    if (store.user) {
      const isHost = meta.hostUserId === store.user.id;
      useAppStore.setState({ isHost });
    }
    syncRoomState(room.state);
  });

  room.onMessage<ConstructData>(ServerMessage.RAFT_CONSTRUCT, (construct) => {
    if (activeRoom === room) useAppStore.getState().setRoomConstruct(construct);
  });

  room.onMessage<RaftMotion>(ServerMessage.RAFT_MOTION, (motion) => {
    if (activeRoom === room) useAppStore.getState().setRaftMotion(motion);
  });

  room.onMessage<RoomClockState>(ServerMessage.ROOM_CLOCK, (clock) => {
    if (activeRoom === room) useAppStore.getState().setRoomClock(clock);
  });

  room.onMessage<string>(ROOM_RESUME_TICKET, (token) => {
    if (activeRoom !== room || !/^[A-Za-z0-9_-]{32}$/.test(token)) return;
    const { user, roomMeta } = useAppStore.getState();
    if (!user || !roomMeta || roomMeta.roomId !== room.roomId) return;
    resumeIdentity = {
      userId: user.id, roomId: room.roomId, roomCode: roomMeta.roomCode,
      worldId: roomMeta.worldId, isHost: roomMeta.hostUserId === user.id, token,
    };
    storeResumeIdentity(resumeIdentity);
  });

  room.onMessage<HostReconnectStatus>(ROOM_HOST_RECONNECTING, ({ until }) => {
    if (activeRoom !== room) return;
    const store = useAppStore.getState();
    if (until !== null) {
      // Do not let a late host-status message clear a planned shutdown.
      if (store.roomRecovery?.phase !== 'restart') store.setRoomRecovery({ phase: 'host-wait', until });
    } else if (store.roomRecovery?.phase === 'host-wait') {
      store.setRoomRecovery(null);
    }
  });

  room.onMessage<{ reason: 'restart'; hostCheckpoint: 'saved' | 'unconfirmed' }>(
    ServerMessage.SERVER_UPDATING, (payload) => {
      if (activeRoom !== room || !resumeIdentity || payload.reason !== 'restart') return;
      const checkpoint = payload.hostCheckpoint === 'saved' ? 'saved' : 'unconfirmed';
      resumeIdentity = { ...resumeIdentity, planned: checkpoint };
      storeResumeIdentity(resumeIdentity);
      useAppStore.getState().setRoomRecovery({ phase: 'restart', identity: resumeIdentity, checkpoint });
    },
  );

  room.onMessage<ChatBroadcastPayload>(ServerMessage.CHAT_BROADCAST, (message) => {
    if (activeRoom === room) useAppStore.getState().appendChatMessage(message);
  });

  room.onMessage<InventorySyncPayload>(ServerMessage.INVENTORY_SYNC, (payload) => {
    if (activeRoom === room) {
      useAppStore.getState().setInventory(payload.slots, payload.selectedHotbar, payload.equipment ?? {}, payload.pickedUp);
    }
  });

  room.onMessage<CraftRecipeRejection>(ServerMessage.CRAFT_REJECTED, (reason) => {
    if (activeRoom === room) showCraftRejection(reason);
  });

  room.onMessage<SnapshotSyncPayload>(ServerMessage.SNAPSHOT_SYNC, (payload) => {
    const { isHost, activeSnapshot, roomMeta } = useAppStore.getState();
    const worldId = roomMeta?.worldId ?? activeSnapshot?.worldId;
    if (activeRoom !== room || !isHost || !payload.snapshot || (worldId && payload.snapshot.worldId !== worldId)) return;
    void roomCheckpoints?.accept(payload, (snapshot, savedAt) => {
      const store = useAppStore.getState();
      const saved = { ...snapshot, updatedAt: savedAt };
      store.setWorlds([saved, ...store.worlds.filter((world) => world.worldId !== saved.worldId)]);
      store.setActiveSnapshot(saved);
      store.setLastSavedAt(savedAt);
    }, (key) => {
      room.send(ClientMessage.ACK_SNAPSHOT, key);
    }, (err) => {
      useAppStore.getState().setError(toErrorMessage(err, t("自动保存世界快照失败")));
    });
  });

  room.onError((code, message) => {
    if (activeRoom !== room) return;
    useAppStore
      .getState()
      .setError(t("房间连接出现异常 ({0}){1}", code, message ? `：${message}` : ''));
  });

  room.onLeave((code) => {
    // Explicit exit may detach this room before its socket handler fires. Ignore older sockets.
    if (activeRoom && activeRoom !== room) return;
    if (!activeRoom && !intentionalLeave) return;
    const wasIntentional = intentionalLeave;
    intentionalLeave = false;
    activeRoom = null;
    setRoomCheckpoint(null);
    document.removeEventListener('visibilitychange', saveWhenBackgrounded);

    const store = useAppStore.getState();
    const previous = resumeIdentity;
    store.resetRoomState();
    if (wasIntentional) {
      cancelRoomRecovery();
      return;
    }
    if (previous?.planned) {
      store.setRoomRecovery({ phase: 'restart', identity: previous, checkpoint: previous.planned });
      return;
    }
    // Colyseus WS_CLOSE_CONSENTED: the host closed the room (or the server deliberately ended it).
    if (previous && code === 4000) {
      cancelRoomRecovery();
      store.setRoomRecovery({ phase: 'unavailable', identity: previous });
      return;
    }
    if (previous) {
      resumeIdentity = { ...previous, lostAt: Date.now() };
      storeResumeIdentity(resumeIdentity);
      void resumeLastRoom();
      return;
    }
    store.setError(t("与房间的连接已断开（关闭码: {0}）", code));
  });

  if (room.state) {
    syncRoomState(room.state);
  }
}

/**
 * 房主创建并托管联机世界房间
 */
export async function createHostedRoom(
  token: string,
  snapshot: WorldSnapshot,
  avatarDna?: AvatarDNA,
): Promise<void> {
  const store = useAppStore.getState();
  if (store.connecting || resumeAttempt) return;
  store.clearAlerts();

  if (activeRoom && !(await leaveCurrentRoom())) return;

  store.setConnecting(true);
  const migratedSnapshot = migrateWorldSnapshot(snapshot);

  try {
    const options: CreateWorldRoomOptions = {
      token,
      action: 'create',
      clientVersion: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      snapshot: migratedSnapshot,
      ...(avatarDna ? { avatarDna } : {}),
    };
    const room = await colyseusClient.create<WorldRoomStateLike>(WORLD_ROOM_NAME, options);
    if (store.user) rememberRecentPlay(store.user.id, { kind: 'world', worldId: migratedSnapshot.worldId });
    store.enterRoom(true, migratedSnapshot.updatedAt, migratedSnapshot);
    bindRoomEvents(room);
    store.setNotice(t("已启航进入世界「{0}」", migratedSnapshot.name));
  } catch (err: unknown) {
    store.setConnecting(false);
    store.setError(toErrorMessage(err, t("创建联机房间失败")));
  }
}

/**
 * 访客通过 6 位房间码加入好友房间
 */
export async function joinRoomByCode(
  token: string,
  roomCode: string,
  avatarDna?: AvatarDNA,
): Promise<void> {
  const store = useAppStore.getState();
  if (store.connecting || resumeAttempt) return;
  store.clearAlerts();

  const normalizedCode = roomCode.trim().toUpperCase();
  if (!normalizedCode) {
    store.setError(t("请输入 6 位房间码"));
    return;
  }

  if (activeRoom && !(await leaveCurrentRoom())) return;

  store.setConnecting(true);

  try {
    const resolved = await resolveRoomCode(normalizedCode);
    if (resolved.protocolVersion !== PROTOCOL_VERSION) {
      store.setConnecting(false);
      store.setError(
        t("版本不匹配（本地 {0} / 房间 {1}），请先刷新更新客户端后再加入", APP_VERSION, resolved.serverVersion),
      );
      return;
    }
    const options: JoinWorldRoomOptions = {
      token,
      action: 'join',
      clientVersion: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      roomCode: resolved.roomCode,
      ...(avatarDna ? { avatarDna } : {}),
    };
    const room = await colyseusClient.joinById<WorldRoomStateLike>(resolved.roomId, options);
    if (store.user) rememberRecentPlay(store.user.id, { kind: 'room', roomCode: resolved.roomCode, worldName: resolved.worldName });
    store.enterRoom(false, null, null);
    bindRoomEvents(room);
    store.setNotice(t("已登上好友木筏「{0}」", resolved.worldName));
  } catch (err: unknown) {
    store.setConnecting(false);
    store.setError(toErrorMessage(err, t("加入房间失败")));
  }
}

/**
 * 房主主动向服务端请求一份最新快照用于本地落盘
 */
async function requestFreshCheckpoint(): Promise<CheckpointResult> {
  const room = activeRoom;
  const checkpoints = roomCheckpoints;
  const { lastSavedAt } = useAppStore.getState();
  if (!room || !checkpoints) return { status: 'failed', lastSavedAt, recent: false };
  return checkpoints.request((requestId) => room.send(ClientMessage.REQUEST_SNAPSHOT, { requestId }));
}

export function getLastRoomCheckpoint(): CheckpointResult {
  return roomCheckpoints?.result('failed') ?? {
    status: 'failed', lastSavedAt: useAppStore.getState().lastSavedAt, recent: false,
  };
}

export async function prepareRoomForReload(): Promise<CheckpointResult> {
  const { inRoom, isHost, lastSavedAt } = useAppStore.getState();
  if (!inRoom || !isHost) return { status: 'ready', lastSavedAt, recent: false };
  return await requestFreshCheckpoint();
}

export async function requestManualSave(): Promise<void> {
  const store = useAppStore.getState();
  if (!activeRoom || !store.isHost) {
    store.setError(t("当前未连接到任何房间"));
    return;
  }
  const result = await requestFreshCheckpoint();
  if (result.status === 'saved') {
    store.setNotice(t("世界存档已保存到本地 IndexedDB"));
  } else {
    store.setError(t("未能确认最新进度已保存。"));
  }
}

/**
 * 发送实时聊天消息（Step 1 联机连通性验证）
 */
export function sendChatMessage(text: string): void {
  const trimmed = text.trim();
  if (!trimmed || !activeRoom) {
    return;
  }
  activeRoom.send(ClientMessage.CHAT_MESSAGE, { text: trimmed });
}

/**
 * 20Hz 上报本地玩家位姿与动作状态给服务端同步
 */
export function sendPlayerLife(kind: PlayerLifePayload['kind']): void {
  activeRoom?.send(ClientMessage.PLAYER_LIFE, { kind });
}

export function sendPlayerMove(payload: PlayerMovePayload): void {
  if (!activeRoom) {
    return;
  }
  try {
    activeRoom.send(ClientMessage.PLAYER_MOVE, payload);
  } catch {
    // 房间关闭过渡期忽略残余移动帧
  }
}

export function sendWorldPaused(paused: boolean): void {
  activeRoom?.send(ClientMessage.SET_WORLD_PAUSED, paused);
}

/**
 * 上报当前选中的快捷栏槽位
 */
export function sendSelectHotbar(slot: number): void {
  if (!activeRoom) {
    return;
  }
  const payload: SelectHotbarPayload = { slot };
  activeRoom.send(ClientMessage.SELECT_HOTBAR, payload);
}

export function sendInventoryMove(
  fromSlot: number,
  toSlot: number,
  splitHalf = false,
): void {
  if (!activeRoom) return;
  const payload: InventoryMovePayload = { fromSlot, toSlot, splitHalf };
  activeRoom.send(ClientMessage.INVENTORY_MOVE, payload);
}

function showCraftRejection(reason: CraftRecipeRejection): void {
  const message = reason === 'paused' ? '世界已暂停，继续游戏后再合成'
    : reason === 'materials' ? '材料不足，已同步背包'
    : reason === 'space' ? '背包没有空位'
    : reason === 'recipe' ? '此配方不可用，请检查游戏是否已更新'
    : '当前无法合成，请确认已进入可操作的房间';
  useAppStore.getState().setError(t(message));
}

export function sendCraftRecipe(recipeId: string): void {
  if (!activeRoom || !activeRoom.connection.isOpen) {
    showCraftRejection('unavailable');
    return;
  }
  activeRoom.send(ClientMessage.CRAFT_RECIPE, { recipeId });
}

export function sendInventoryEquipmentMove(payload: InventoryEquipmentMovePayload): void {
  activeRoom?.send(ClientMessage.INVENTORY_EQUIPMENT_MOVE, payload);
}

export function sendInventoryDrop(slot: number, count = 1, chargeLevel: NonNullable<InventoryDropPayload['chargeLevel']> = 1, raw = false): void {
  if (!activeRoom) return;
  const payload: InventoryDropPayload = { slot, count, chargeLevel, raw };
  activeRoom.send(ClientMessage.INVENTORY_DROP, payload);
}

function sendAtHandContact(action: 'pickup' | 'interact', send: () => void): void {
  // If there is no playable gesture, keep the original input path.
  if (typeof window === 'undefined' ||
      window.dispatchEvent(new CustomEvent(`drift:hand-${action}`, { detail: send, cancelable: true }))) send();
}

export function sendSurvivalInteract(action: string, key?: string): void {
  activeRoom?.send(ClientMessage.SURVIVAL_INTERACT, key === undefined ? { action } : { action, key });
}

export function sendEatHeldItem(itemId: string): void {
  activeRoom?.send(ClientMessage.EAT_HELD_ITEM, itemId);
}

export function sendPlasticHook(input: PlasticHookInput): void {
  activeRoom?.send(ClientMessage.PLASTIC_HOOK, input);
}

export function sendPickupDrop(dropId: string): void {
  const room = activeRoom;
  if (!room) return;
  const payload: PickupDropPayload = { dropId };
  sendAtHandContact('pickup', () => { if (activeRoom === room) room.send(ClientMessage.PICKUP_DROP, payload); });
}

export function sendUpdateAvatarDNA(avatarDna: AvatarDNA): void {
  if (!activeRoom) return;
  activeRoom.send(ClientMessage.UPDATE_AVATAR_DNA, {
    avatarDna: sanitizeAvatarDNA(avatarDna),
  });
}

/** Leave only after a new checkpoint, or an explicitly accepted recent one. */
export async function leaveCurrentRoom(options: { allowLastCheckpoint?: boolean } = {}): Promise<boolean> {
  const store = useAppStore.getState();
  const room = activeRoom;
  if (!room) {
    store.resetRoomState();
    return true;
  }

  if (store.isHost) {
    const result = options.allowLastCheckpoint
      ? roomCheckpoints?.result('failed')
      : await requestFreshCheckpoint();
    if (result?.status !== 'saved' && !(options.allowLastCheckpoint && result?.recent)) {
      store.setError(t("未能确认最新进度已保存。"));
      return false;
    }
    if (activeRoom !== room) return false;
  }

  cancelRoomRecovery();
  intentionalLeave = true;
  try {
    await room.leave(true);
  } catch {
    // A disconnected socket may not acknowledge an intentional leave.
  } finally {
    if (activeRoom === room) {
      intentionalLeave = false;
      activeRoom = null;
      setRoomCheckpoint(null);
      document.removeEventListener('visibilitychange', saveWhenBackgrounded);
      store.resetRoomState();
    }
  }
  return true;
}

export async function reopenRecoveredWorld(identity: RoomResumeIdentity): Promise<void> {
  const store = useAppStore.getState();
  if (!identity.isHost || identity.userId !== store.user?.id || !store.token || activeRoom || resumeAttempt || store.connecting) return;
  try {
    const snapshot = await getWorld(identity.worldId);
    if (!snapshot) {
      store.setError(t('找不到这间房的本地存档。'));
      return;
    }
    if (useAppStore.getState().user?.id !== identity.userId) return;
    cancelRoomRecovery();
    await createHostedRoom(store.token, snapshot);
  } catch (error) {
    store.setError(toErrorMessage(error, t('无法读取最近保存的世界。')));
  }
}

export function sendRaftBuild(target: RaftBuildTarget): void {
  const room = activeRoom;
  if (!room) return;
  sendAtHandContact('interact', () => { if (activeRoom === room) room.send(ClientMessage.BUILD_RAFT_PART, target); });
}
