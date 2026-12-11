import { CUP, SURVIVAL_DIFFICULTIES } from '@drift/shared';
import { advanceStations, interactSurvival } from '../systems/station-system.js';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { Room, ServerError, type Client } from '@colyseus/core';
import {
  APP_VERSION,
  ClientMessage,
  DEFAULT_AVATAR_DNA,
  FLOTSAM_SEEDS,
  STARTER_FLOTSAM_PENDING,
  FLOTSAM_SPAWN_CONFIG,
  getFlotsamPhysicalShape,
  getFlotsamVisualIndex,
  GAME_CONFIG,
  PROTOCOL_VERSION,
  ServerMessage,
  RUNNING_ROOM_CLOCK,
  ROOM_HOST_RECONNECTING,
  ROOM_RESUME_GRACE_SEC,
  ROOM_RESUME_TICKET,
  type RoomResumeSeat,
  canPauseRoom,
  getOceanDay,
  getOceanEnvironment,
  getWaveHeight,
  WAVE_PERIOD_SEC,
  getOceanTimeSec,
  getRoomTimeMs,
  getSnapshotWorldTimeMs,
  getSnapshotDayOffsetSec,
  getSnapshotSeasonEpochSec,
  setRoomClockPaused,
  createInitialPlayerSave,
  isPositionOverRaft,
  isCrouching,
  RAFT_DECK_TOP_Y,
  sampleDebrisDrift,
  getTerrainHeight,
  getWorldDropBody,
  migrateWorldSnapshot,
  sanitizeAvatarDNA,
  type AvatarDNA,
  type ChatBroadcastPayload,
  type CraftRecipeRejection,
  type InventorySyncPayload,
  type PickedUpItem,
  type RoomMetaPayload,
  type RoomClockState,
  type SnapshotAckPayload,
  type SnapshotSyncPayload,
  type ServerUpdatingPayload,
  type Vec3,
  type WorldSnapshot,
} from '@drift/shared';
import { verifyAuthToken, type AuthTokenPayload } from '../auth/jwt.js';
import { createFlotsamPassage } from '../systems/flotsam-passage.js';
import { createFlotsamSpawnMemory, mergeTouchingLeaves, refreshNaturalFlotsam, seedStarterFlotsam, stepEmergingFlotsam, stepFloatingBody } from '../systems/flotsam-system.js';
import { floatingResponse } from '../systems/surface-drift-system.js';
import { mergeTouchingParcels, sampleDropDeckWave, saveWorldDrop, stepWorldDrop } from '../systems/world-drop-system.js';
import { PlasticHooks } from '../systems/plastic-hook-system.js';
import { advancePlayerSurvival } from '../systems/player-survival-system.js';
import { detectRaftImpact, RaftReaction } from '../systems/raft-reaction-system.js';
import { applyRaftBuild } from '../systems/raft-build-system.js';
import { tryCraftInventoryRecipe } from '../systems/crafting-system.js';
import { normalizeEquipment } from '../systems/inventory-equipment-system.js';
import { getSafeItemDef, normalizeInventory, removeItemFromSlot } from '../systems/inventory-system.js';
import { findAccountCharacter } from '../auth/db.js';
import { LOCAL_DEV_USER } from '../auth/local-dev.js';
import { serverConfig } from '../config.js';
import { advancePlayerLife, assistPlayer, findReviveTarget, loadPlayerLife, respawnPlayer, reviveOnSite, REVIVE_SECONDS, savePlayerLife } from '../systems/player-life-system.js';
import { applyValidatedMovement, getValidatedMovementVelocity, parsePlayerMovePayload } from '../systems/movement-system.js';
import {
  allocateRoomCode,
  registerRoom,
  unregisterRoom,
  updateRoomPlayerCount,
} from './room-directory.js';
import {
  assertCompatibleClient,
  isRecord,
  validateInitialRaftBounds,
} from './room-validation.js';
import {
  processInventoryDrop,
  processInventoryEquipmentMove,
  processInventoryMove,
  processPickupDrop,
  type RoomInventoryContext,
} from './world-room-inventory.js';
import { isRoomDrainActive, registerRoomCheckpoint, unregisterRoomCheckpoint } from './checkpoint-drain.js';
import { FlotsamRoomState, PlayerRoomState, WorldRoomState, WorldDropState } from './world-state.js';

type RoomIdentity = AuthTokenPayload & { accountCharacter?: AvatarDNA };

const MAX_CHAT_LENGTH = 200;
const MOVE_SAMPLE_MAX_AGE_MS = 150;
const hostedWorlds = new Map<string, string>();

export class WorldRoom extends Room<WorldRoomState> {
  private snapshot!: WorldSnapshot;
  private readonly plasticHooks = new PlasticHooks();
  private readonly raftReaction = new RaftReaction();
  private readonly lastRaftImpact = new Map<string, number>();
  private creatorUserId = '';
  private snapshotRevision = 0;
  private draining = false;
  private drainAck: { key: SnapshotAckPayload; finish: (saved: boolean) => void } | null = null;
  private hostedWorldKey: string | null = null;
  private hostReconnectUntil: number | null = null;
  private readonly resumeTickets = new Map<string, string>();
  private readonly disconnected = new Map<string, { readonly token: string; readonly until: number }>();
  private closingRoom = false;
  private worldClock: RoomClockState = RUNNING_ROOM_CLOCK;
  private readonly sessionToUser = new Map<string, RoomIdentity>();
  private readonly userToClient = new Map<string, Client>();
  private readonly lastMove = new Map<string, { at: number; velocity?: Vec3 }>();
  private readonly lastFoodAt = new Map<string, number>();
  private readonly revives = new Map<string, { target: string; seconds: number; lastSignal: number }>();

  override async onAuth(_client: Client, options: unknown): Promise<RoomIdentity> {
    if (isRoomDrainActive()) throw new ServerError(503, '服务器正在更新，请稍后重试');
    assertCompatibleClient(options);

    if (!isRecord(options) || typeof options.token !== 'string') {
      throw new ServerError(401, '缺少认证令牌');
    }

    const auth = verifyAuthToken(options.token);
    if (!auth) {
      throw new ServerError(401, '认证令牌无效或已过期');
    }

    if (options.action === 'join') {
      if (this.hostReconnectUntil !== null || this.closingRoom) {
        throw new ServerError(503, '房主正在重连，请稍后再加入');
      }
      if (
        typeof options.roomCode !== 'string' ||
        options.roomCode.trim().toUpperCase() !== this.state.roomCode
      ) {
        throw new ServerError(400, '房间码不匹配');
      }
    } else if (options.action === 'create') {
      if (auth.userId !== this.creatorUserId || this.state.hostUserId || this.closingRoom) {
        throw new ServerError(403, '仅房主本人可初始化新建房间');
      }
    } else {
      throw new ServerError(400, '无效的房间加入方式');
    }

    if (this.state.players.has(auth.userId)) {
      throw new ServerError(409, '该账号已在当前房间中');
    }

    if (!serverConfig.databaseUrl || auth.userId === LOCAL_DEV_USER.id) return auth;
    const accountCharacter = await findAccountCharacter(auth.userId);
    if (accountCharacter === undefined) throw new ServerError(401, '用户不存在或已失效');
    return accountCharacter ? { ...auth, accountCharacter } : auth;
  }

  override onCreate(options: unknown): void {
    if (isRoomDrainActive()) throw new ServerError(503, '服务器正在更新，请稍后重试');
    assertCompatibleClient(options);

    if (!isRecord(options) || options.action !== 'create') {
      throw new ServerError(400, '创建房间需要提供有效的 create 选项');
    }
    if (typeof options.token !== 'string') {
      throw new ServerError(401, '创建房间缺少认证令牌');
    }

    const creatorAuth = verifyAuthToken(options.token);
    if (!creatorAuth) {
      throw new ServerError(401, '创建房间认证令牌无效或已过期');
    }

    this.creatorUserId = creatorAuth.userId;
    this.snapshot = migrateWorldSnapshot(options.snapshot);
    validateInitialRaftBounds(this.snapshot);
    const hostedWorldKey = JSON.stringify([creatorAuth.userId, this.snapshot.worldId]);
    if (hostedWorlds.has(hostedWorldKey)) {
      throw new ServerError(409, '这个存档已开启房间，请返回原房间或等待关闭');
    }
    this.hostedWorldKey = hostedWorldKey;
    hostedWorlds.set(hostedWorldKey, this.roomId);
    this.worldClock = { pausedAtMs: null, pausedTotalMs: Date.now() - getSnapshotWorldTimeMs(this.snapshot),
      dayOffsetSec: getSnapshotDayOffsetSec(this.snapshot), seasonEpochSec: getSnapshotSeasonEpochSec(this.snapshot) };

    const roomCode = allocateRoomCode();
    const state = new WorldRoomState();
    state.roomCode = roomCode;
    state.worldId = this.snapshot.worldId;
    state.worldName = this.snapshot.name;
    state.worldSeed = this.snapshot.worldSeed;
    state.hostUserId = '';
    for (const saved of this.snapshot.drops ?? []) {
      // Existing drops have already made their entry splash in the previous room generation.
      const restored = Object.assign(new WorldDropState(), saved, {
        onRaft: saved.phase === 'raft', waterImpactAt: 0, waterImpactSpeed: 0,
      });
      state.drops.set(restored.id, restored);
    }
    this.setState(state);
    this.patchRate = Math.round(1000 / GAME_CONFIG.SERVER_TICK_RATE);

    registerRoom({
      roomId: this.roomId,
      roomCode,
      worldName: this.snapshot.name,
      hostUsername: creatorAuth.username,
      playerCount: 0,
    });

    this.clock.setInterval(() => {
      this.sendSnapshotToHost('interval');
    }, GAME_CONFIG.SNAPSHOT_SYNC_INTERVAL_MS);

    this.startSurfaceDrift();
    this.registerMessageHandlers();
    registerRoomCheckpoint(this);
  }

  private startSurfaceDrift(): void {
    const construct = this.snapshot.constructs[0];
    const seed = this.state.worldSeed;
    const startedAt = getRoomTimeMs(this.worldClock, Date.now());
    const seasonAt = (now: number) => getOceanTimeSec(now) - (this.worldClock.seasonEpochSec ?? 0);
    for (let index = 0; index < FLOTSAM_SPAWN_CONFIG.roomCap; index++) {
      const body = new FlotsamRoomState();
      body.kind = FLOTSAM_SEEDS[index % FLOTSAM_SEEDS.length]!.kind;
      const saved = this.snapshot.flotsam?.[index];
      if (saved) {
        Object.assign(body, saved);
        // Old lane velocities could exceed 1 m/s; do not replay that conveyor on load.
        if (saved.passingShipId && !saved.emerging) {
          const drift = sampleDebrisDrift(seed, body.x, body.z, seasonAt(startedAt));
          body.vx = drift.x;
          body.vz = drift.z;
        }
      } else body.active = false;
      this.state.flotsam.push(body);
    }
    if (this.snapshot.worldFlags[STARTER_FLOTSAM_PENDING] === true) {
      // New-world creation sets this marker; legacy/imported rooms without it are never restocked.
      this.snapshot.worldFlags = { ...this.snapshot.worldFlags, [STARTER_FLOTSAM_PENDING]: false };
      if (construct && !this.snapshot.flotsam?.length) {
        seedStarterFlotsam(this.state.flotsam, construct, seed,
          [...this.state.drops.values()].filter(drop => drop.phase === 'floating'), seasonAt(startedAt));
      }
    }
    const ships = this.snapshot.constructs.filter(item => item.kind === 'ship');
    const otherHulls = ships.filter(item => item !== construct);
    const spawnMemory = createFlotsamSpawnMemory(seed, startedAt, this.snapshot.nextFlotsamEmergenceAt);
    let lanes: NonNullable<ReturnType<typeof createFlotsamPassage>>[] = [];
    let nextSpawnAt = startedAt + FLOTSAM_SPAWN_CONFIG.spawnIntervalMs;

    const canFloatAt = (x: number, z: number) => getTerrainHeight(seed, x, z) < GAME_CONFIG.SEA_LEVEL;
    let supportCheckSec = 0;
    let survivalStepSec = 0;
    this.setSimulationInterval((dtMs) => {
      if (this.worldClock.pausedAtMs !== null) return;
      const dt = Math.min(0.1, dtMs / 1000);
      if (dt <= 0) return;
      const now = getRoomTimeMs(this.worldClock, Date.now());
      const seasonSec = seasonAt(now);
      const swimmers = [...this.state.players.values()];
      const living = swimmers.filter(player => player.life === 'alive' && player.hp > 0);
      let hullVx = 0, hullVz = 0;
      if (construct) {
        const { motion, dx, dz, riders } = this.raftReaction.step(construct, living, dt, seed, seasonSec);
        hullVx = dx / dt;
        hullVz = dz / dt;
        for (const player of riders) {
          player.x += dx; player.z += dz;
          const save = this.snapshot.players[player.userId];
          if (save) { save.position.x = player.x; save.position.z = player.z; }
        }
        if (dx || dz) this.state.drops.forEach(drop => {
          if (drop.phase === 'raft') { drop.x += dx; drop.z += dz; }
        });
        if (motion) this.broadcast(ServerMessage.RAFT_MOTION, motion);
      }

      this.state.flotsam.forEach((body, index) => {
        if (!body.active) return;
        const { radius, waterBody: { massKg, volumeM3 } } = getFlotsamPhysicalShape(body.kind, getFlotsamVisualIndex(index, body.generation));
        const response = floatingResponse(volumeM3, massKg);
        if (body.emerging) stepEmergingFlotsam(body, radius, ships, seed, dt, response, seasonSec);
        else stepFloatingBody(body, radius, living, construct, sampleDebrisDrift(seed, body.x, body.z, seasonSec), dt,
          response, canFloatAt, otherHulls);
      });
      mergeTouchingLeaves(this.state.flotsam, now);
      const dropConstruct = this.snapshot.constructs[0];
      supportCheckSec += dt;
      const checkRaftSupports = supportCheckSec >= 0.25;
      if (checkRaftSupports) supportCheckSec = 0;
      const deckWave = dropConstruct?.kind === 'ship' && [...this.state.drops.values()].some(body => body.phase === 'raft')
        ? sampleDropDeckWave(dropConstruct, seed, now, living.filter(p =>
            p.posture !== 'swim' && Math.abs(p.y - dropConstruct.origin.y - RAFT_DECK_TOP_Y) <= .32
            && isPositionOverRaft(dropConstruct, p.x, p.z, .06)).length,
          hullVx, hullVz, this.raftReaction.sample(dropConstruct)) : undefined;
      this.state.drops.forEach((body) => {
        if (body.phase !== 'raft' || checkRaftSupports || (deckWave?.chop ?? 0) > .53 || body.vx || body.vz) {
          stepWorldDrop(body, dropConstruct, this.state.worldSeed, dt, now, deckWave);
        }
        if (body.phase === 'floating' && Math.abs(body.y - GAME_CONFIG.SEA_LEVEL) < 0.25) {
          const { radius, waterBody: { massKg, volumeM3 } } = getWorldDropBody(body.itemId, body.count, body.boxed);
          stepFloatingBody(body, radius, living, dropConstruct, sampleDebrisDrift(seed, body.x, body.z, seasonSec), dt,
            floatingResponse(volumeM3, massKg), canFloatAt);
        }
      });
      mergeTouchingParcels(this.state.drops.values(), id => this.state.drops.delete(id), now);
      const spawnAllowed = now >= nextSpawnAt;
      const manualFloating = spawnAllowed ? [...this.state.drops.values()].filter(body => body.phase === 'floating') : [];
      if (spawnAllowed) {
        nextSpawnAt = now + FLOTSAM_SPAWN_CONFIG.spawnIntervalMs;
        lanes = ships.flatMap(ship => {
          const lane = createFlotsamPassage(ship, seed, seasonSec);
          return lane ? [lane] : [];
        });
      }
      refreshNaturalFlotsam(this.state.flotsam, { ships: this.snapshot.constructs, observers: swimmers },
        now, seed, spawnMemory, manualFloating, spawnAllowed, undefined, undefined, lanes, seasonSec);
      this.snapshot.nextFlotsamEmergenceAt = spawnMemory.nextEmergenceAt;
      const connected = new Set(this.userToClient.keys());
      if (swimmers.some(player => player.hookPhase)) {
        const oceanTime = getOceanTimeSec(now);
        const waves = getOceanEnvironment(oceanTime, seed, this.worldClock.dayOffsetSec ?? 0).sea.waveScale;
        this.plasticHooks.step(dt, {
          state: this.state, saves: this.snapshot.players, raft: construct, now,
          water: (x, z) => getWaveHeight(x, z, oceanTime % WAVE_PERIOD_SEC, waves),
          available: id => this.userToClient.has(id) && this.canPlay(id),
          changed: (id, pickedUp) => {
            const client = this.userToClient.get(id);
            if (client) this.sendInventoryToClient(client, id, pickedUp);
            this.sendSnapshotToHost('player_change');
          },
        });
      }
      if (construct && advanceStations(construct, dt)) {
        this.broadcast(ServerMessage.RAFT_CONSTRUCT, construct);
        this.sendSnapshotToHost('player_change');
      }
      survivalStepSec += dt;
      if (survivalStepSec >= .2) {
        const oceanTime = getOceanTimeSec(now);
        const waveScale = getOceanEnvironment(oceanTime, seed, this.worldClock.dayOffsetSec ?? 0).sea.waveScale;
        for (const player of living) {
          if (!connected.has(player.userId) || this.snapshot.players[player.userId]?.mode === 'creative') continue;
          advancePlayerSurvival(player, this.snapshot.mode, survivalStepSec,
            getWaveHeight(player.x, player.z, oceanTime % WAVE_PERIOD_SEC, waveScale));
          savePlayerLife(player, this.snapshot.players[player.userId]);
        }
        survivalStepSec = 0;
      }
      advancePlayerLife(swimmers, connected, player => {
        const save = this.snapshot.players[player.userId];
        const changedLife = save?.life !== player.life;
        savePlayerLife(player, save);
        if (changedLife) this.sendSnapshotToHost('player_change');
      }, dt);
      for (const player of swimmers) if (player.life === 'downed') {
        const save = this.snapshot.players[player.userId];
        if (save) save.downedSeconds = player.downedSeconds;
      }
      const patients = new Set<string>();
      for (const [rescuerId, revive] of this.revives) {
        const rescuer = this.state.players.get(rescuerId);
        const target = this.state.players.get(revive.target);
        if (!rescuer || !target || !connected.has(rescuerId) || !connected.has(target.userId)
          || now - revive.lastSignal > 650 || findReviveTarget(rescuer, [target]) !== target) {
          if (target) target.reviveProgress = 0;
          this.revives.delete(rescuerId);
          continue;
        }
        if (patients.has(target.userId)) continue;
        patients.add(target.userId);
        revive.seconds += dt;
        target.reviveProgress = Math.min(1, revive.seconds / REVIVE_SECONDS);
        if (revive.seconds < REVIVE_SECONDS) continue;
        reviveOnSite(target);
        savePlayerLife(target, this.snapshot.players[target.userId]);
        this.lastMove.delete(target.userId);
        this.revives.delete(rescuerId);
        this.sendSnapshotToHost('player_change');
      }
    }, this.patchRate);
  }

  private getInventoryContext(): RoomInventoryContext {
    return {
      state: this.state,
      snapshot: this.snapshot,
      worldTimeMs: getRoomTimeMs(this.worldClock, Date.now()),
      sendInventoryToClient: (client, userId, pickedUp) => this.sendInventoryToClient(client, userId, pickedUp),
      sendSystemMessageToClient: (client, text) => this.sendSystemMessageToClient(client, text),
    };
  }

  private registerMessageHandlers(): void {
    this.onMessage(ClientMessage.REQUEST_SNAPSHOT, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (this.draining || !sender || sender.userId !== this.state.hostUserId) return;
      const requestId = isRecord(raw) && typeof raw.requestId === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(raw.requestId)
        ? raw.requestId : undefined;
      this.trySendSnapshot(client, 'manual', requestId);
    });

    this.onMessage(ClientMessage.ACK_SNAPSHOT, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      const expected = this.drainAck;
      if (!expected || sender?.userId !== this.state.hostUserId || this.userToClient.get(sender.userId) !== client || !isRecord(raw)) return;
      const key = expected.key;
      if (raw.requestId === key.requestId && raw.roomGeneration === key.roomGeneration && raw.revision === key.revision) {
        expected.finish(true);
      }
    });

    this.onMessage(ClientMessage.CHAT_MESSAGE, (client, payload: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (!sender) return;
      const rawText =
        typeof payload === 'string'
          ? payload
          : isRecord(payload) && typeof payload.text === 'string'
            ? payload.text
            : '';
      const trimmed = rawText.trim();
      if (!trimmed) return;
      const message: ChatBroadcastPayload = {
        id: randomUUID(),
        userId: sender.userId,
        username: sender.username,
        text: trimmed.slice(0, MAX_CHAT_LENGTH),
        timestamp: Date.now(),
      };
      this.broadcast(ServerMessage.CHAT_BROADCAST, message);
    });

    this.onMessage(ClientMessage.SET_WORLD_PAUSED, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (this.draining || !sender || typeof raw !== 'boolean'
        || !canPauseRoom(sender.userId, this.state.hostUserId, this.sessionToUser.size)) return;
      this.changeWorldPause(raw);
    });

    this.onMessage(ClientMessage.PLAYER_LIFE, (client, raw: unknown) => {
      if (this.draining || this.hostReconnectUntil !== null || this.worldClock.pausedAtMs !== null || !isRecord(raw)) return;
      const userId = this.sessionToUser.get(client.sessionId)?.userId;
      const player = userId ? this.state.players.get(userId) : undefined;
      if (!player) return;
      const participants = [...this.state.players.values()].filter(p => this.userToClient.has(p.userId));
      const raft = this.snapshot.constructs[0];
      if (raw.kind === 'revive_stop') {
        const pending = this.revives.get(player.userId);
        const patient = pending ? this.state.players.get(pending.target) : undefined;
        if (patient) patient.reviveProgress = 0;
        this.revives.delete(player.userId);
        return;
      } else if (raw.kind === 'revive_start') {
        const target = findReviveTarget(player, participants);
        if (!target) return;
        const previous = this.revives.get(player.userId);
        if (previous?.target !== target.userId && [...this.revives.values()].some(r => r.target === target.userId)) return;
        if (previous?.target !== target.userId && previous) {
          const old = this.state.players.get(previous.target);
          if (old) old.reviveProgress = 0;
        }
        const now = getRoomTimeMs(this.worldClock, Date.now());
        this.revives.set(player.userId, { target: target.userId, seconds: previous?.target === target.userId ? previous.seconds : 0, lastSignal: now });
        return;
      } else if (raw.kind === 'give_up' && player.life === 'downed') {
        player.life = 'dead';
        player.carriedBy = '';
        player.reviveProgress = 0;
        savePlayerLife(player, this.snapshot.players[player.userId]);
      } else if (raw.kind === 'debug_zero_health' && serverConfig.localDevLogin && player.userId === LOCAL_DEV_USER.id && player.life === 'alive') {
        player.hp = 0;
        advancePlayerLife(participants, new Set(this.userToClient.keys()), p => savePlayerLife(p, this.snapshot.players[p.userId]));
      } else if (raw.kind === 'respawn') {
        if (player.life !== 'dead') return;
        const save = this.snapshot.players[player.userId];
        const mode = this.snapshot.mode;
        if (save && (mode === 'standard' || mode === 'hard')) {
          const ctx = this.getInventoryContext();
          for (let slot = mode === 'hard' ? 0 : GAME_CONFIG.HOTBAR_SIZE; slot < save.inventory.length; slot++) {
            const item = save.inventory[slot];
            if (!item || getSafeItemDef(item.itemId)?.category !== 'resource') continue;
            const target = item.count * .30;
            const count = mode === 'hard' ? item.count : Math.floor(target) + Number(Math.random() < target % 1);
            if (count > 0) processInventoryDrop(ctx, client, player.userId, { slot, count, chargeLevel: 1 });
          }
        }
        if (!respawnPlayer(player, raft)) return;
        savePlayerLife(player, save);
        this.lastMove.delete(player.userId);
      } else if (raw.kind === 'rescue') {
        const assisted = assistPlayer(player, participants, raft);
        if (!assisted) return;
        savePlayerLife(assisted, this.snapshot.players[assisted.userId]);
        this.lastMove.delete(assisted.userId);
      } else return;
      this.sendSnapshotToHost('player_change');
    });

    this.onMessage(ClientMessage.PLAYER_MOVE, (client, raw: unknown) => {
      if (this.worldClock.pausedAtMs === null) this.handlePlayerMove(client, raw);
    });

    this.onMessage(ClientMessage.PLASTIC_HOOK, (client, raw: unknown) => {
      const id = this.sessionToUser.get(client.sessionId)?.userId;
      if (!id || this.draining || this.hostReconnectUntil !== null || this.worldClock.pausedAtMs !== null || !this.canPlay(id)) return;
      const player = this.state.players.get(id);
      const save = this.snapshot.players[id];
      const last = this.lastMove.get(id);
      const velocity = last && Date.now() - last.at <= MOVE_SAMPLE_MAX_AGE_MS ? last.velocity : undefined;
      if (player && save && this.plasticHooks.input(player, save, raw, velocity)) {
        this.snapshot.updatedAt = Date.now();
        this.sendInventoryToClient(client, id);
        this.sendSnapshotToHost('player_change');
      }
    });

    this.onMessage(ClientMessage.SELECT_HOTBAR, (client, raw: unknown) => {
      if (this.worldClock.pausedAtMs === null) this.handleSelectHotbar(client, raw);
    });

    this.onMessage(ClientMessage.INVENTORY_MOVE, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (sender && this.canPlay(sender.userId) && this.worldClock.pausedAtMs === null) processInventoryMove(this.getInventoryContext(), client, sender.userId, raw);
    });

    this.onMessage(ClientMessage.INVENTORY_EQUIPMENT_MOVE, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (sender && this.canPlay(sender.userId) && this.worldClock.pausedAtMs === null) {
        processInventoryEquipmentMove(this.getInventoryContext(), client, sender.userId, raw);
      }
    });

    this.onMessage(ClientMessage.SURVIVAL_INTERACT, (client, raw: unknown) => {
      const id = this.sessionToUser.get(client.sessionId)?.userId;
      if (!id || this.draining || this.hostReconnectUntil !== null || this.worldClock.pausedAtMs !== null || !this.canPlay(id)) return;
      const player = this.state.players.get(id);
      const save = this.snapshot.players[id];
      const raft = this.snapshot.constructs[0];
      if (!player || !save || !raft || !interactSurvival(raft, save, player, raw)) return;
      this.snapshot.updatedAt = Date.now();
      this.sendInventoryToClient(client, id);
      this.broadcast(ServerMessage.RAFT_CONSTRUCT, raft);
      this.sendSnapshotToHost('player_change');
    });

    this.onMessage(ClientMessage.EAT_HELD_ITEM, (client, expectedItem: unknown) => {
      const id = this.sessionToUser.get(client.sessionId)?.userId;
      if (!id || this.draining || this.hostReconnectUntil !== null || this.worldClock.pausedAtMs !== null || !this.canPlay(id)) return;
      const player = this.state.players.get(id);
      const save = this.snapshot.players[id];
      if (!player || !save || typeof expectedItem !== 'string') return;
      const slot = player.selectedHotbar;
      if (save.inventory[slot]?.itemId !== expectedItem) return;
      const item = getSafeItemDef(expectedItem);
      const food = item?.hungerRestore ?? 0, drink = item?.thirstRestore ?? 0;
      if (!(food && player.hunger < 100 || drink > 0 && player.thirst < 100 || drink < 0)) return;
      const now = getRoomTimeMs(this.worldClock, Date.now());
      if (now - (this.lastFoodAt.get(id) ?? -Infinity) < 800) return;
      const reusable = expectedItem === CUP.salt || expectedItem === CUP.fresh;
      if (reusable) save.inventory[slot] = { itemId: CUP.empty, count: 1 };
      else if (!removeItemFromSlot(save.inventory, slot, 1)) return;
      this.lastFoodAt.set(id, now);
      player.hunger = Math.min(100, player.hunger + food);
      player.thirst = Math.min(100, Math.max(0, player.thirst + drink));
      savePlayerLife(player, save);
      this.snapshot.updatedAt = Date.now();
      this.sendInventoryToClient(client, id);
      this.sendSnapshotToHost('player_change');
    });

    this.onMessage(ClientMessage.CRAFT_RECIPE, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (!sender || !isRecord(raw) || typeof raw.recipeId !== 'string') return;
      const save = this.snapshot.players[sender.userId];
      let reason: CraftRecipeRejection | null;
      if (!save || !this.canPlay(sender.userId) || this.draining || this.hostReconnectUntil !== null) {
        reason = 'unavailable';
      } else if (this.worldClock.pausedAtMs !== null) {
        reason = 'paused';
      } else {
        reason = tryCraftInventoryRecipe(save.inventory, raw.recipeId);
      }
      if (reason !== null) {
        if (reason === 'materials' || reason === 'space') this.sendInventoryToClient(client, sender.userId);
        client.send(ServerMessage.CRAFT_REJECTED, reason);
        return;
      }
      this.snapshot.updatedAt = Date.now();
      this.sendInventoryToClient(client, sender.userId);
      this.sendSnapshotToHost('player_change');
    });

    this.onMessage(ClientMessage.INVENTORY_DROP, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (sender && this.canPlay(sender.userId) && this.worldClock.pausedAtMs === null) processInventoryDrop(this.getInventoryContext(), client, sender.userId, raw);
    });

    this.onMessage(ClientMessage.PICKUP_DROP, (client, raw: unknown) => {
      const sender = this.sessionToUser.get(client.sessionId);
      if (sender && this.canPlay(sender.userId) && this.worldClock.pausedAtMs === null) processPickupDrop(this.getInventoryContext(), client, sender.userId, raw);
    });

    this.onMessage(ClientMessage.BUILD_RAFT_PART, (client, raw: unknown) => {
      if (this.draining || this.hostReconnectUntil !== null || this.worldClock.pausedAtMs !== null) return;
      const userId = this.sessionToUser.get(client.sessionId)?.userId;
      if (!userId || !this.canPlay(userId)) return;
      const raft = this.snapshot.constructs[0];
      const player = this.state.players.get(userId);
      const save = this.snapshot.players[userId];
      if (!raft || !player || !save || !applyRaftBuild(raft, save.inventory, player.selectedHotbar, player, raw, [...this.state.players.values()])) return;
      this.raftReaction.invalidateHull();
      this.snapshot.updatedAt = Date.now();
      this.sendInventoryToClient(client, userId);
      this.broadcast(ServerMessage.RAFT_CONSTRUCT, raft);
      this.sendSnapshotToHost('player_change');
    });

    this.onMessage(ClientMessage.UPDATE_AVATAR_DNA, (client, raw: unknown) => {
      if (!this.draining && this.hostReconnectUntil === null) this.handleUpdateAvatarDna(client, raw);
    });
  }

  private changeWorldPause(paused: boolean): void {
    const next = setRoomClockPaused(this.worldClock, paused, Date.now());
    if (next === this.worldClock) return;
    this.worldClock = next;
    if (paused) {
      this.plasticHooks.stopReeling();
      this.revives.clear();
      this.state.players.forEach(player => player.reviveProgress = 0);
    }
    this.lastMove.clear();
    this.broadcast(ServerMessage.ROOM_CLOCK, next);
  }

  private canPlay(userId: string): boolean {
    const player = this.state.players.get(userId);
    return !!player && player.life === 'alive' && player.hp > 0;
  }

  private handlePlayerMove(client: Client, raw: unknown): void {
    const sender = this.sessionToUser.get(client.sessionId);
    if (!sender || !this.canPlay(sender.userId)) return;
    const playerState = this.state.players.get(sender.userId);
    if (!playerState) return;
    const payload = parsePlayerMovePayload(raw);
    if (!payload || (payload.lifeEpoch ?? 0) !== playerState.lifeEpoch) return;

    const now = Date.now();
    const last = this.lastMove.get(sender.userId);
    const dtMs = last ? now - last.at : 50;
    const dtSec = dtMs / 1000;

    const raft = this.snapshot.constructs[0];
    const before = { x: playerState.x, y: playerState.y, z: playerState.z, posture: playerState.posture };
    if (!applyValidatedMovement(playerState, payload, dtSec, raft)) return;
    const velocity = last && dtMs <= MOVE_SAMPLE_MAX_AGE_MS ? getValidatedMovementVelocity(before, playerState, dtSec) : undefined;
    this.lastMove.set(sender.userId, { at: now, velocity });
    if ((before.posture === 'stand' || isCrouching(before.posture)) && playerState.posture === 'jump' && playerState.y > before.y + .02) {
      const factor = SURVIVAL_DIFFICULTIES[this.snapshot.mode];
      playerState.thirst = Math.max(0, playerState.thirst - .35 * factor);
      playerState.hunger = Math.max(0, playerState.hunger - .25 * factor);
    }
    playerState.fov = payload.fov;
    playerState.aspect = payload.aspect;
    playerState.eyeHeight = payload.eyeHeight;
    if (raft && now - (this.lastRaftImpact.get(sender.userId) ?? 0) >= 300) {
      const impact = detectRaftImpact(raft, before, playerState, payload, Math.max(.05, Math.min(.15, dtSec)));
      if (impact) {
        this.lastRaftImpact.set(sender.userId, now);
        const riders = [...this.state.players.values()].filter(p =>
          (p.posture === 'stand' || isCrouching(p.posture)) && Math.abs(p.y - raft.origin.y - RAFT_DECK_TOP_Y) < .12
          && isPositionOverRaft(raft, p.x, p.z, .06)).length;
        this.raftReaction.hit(raft, before, impact, riders);
      }
    }

    const playerSave = this.snapshot.players[sender.userId];
    if (playerSave) {
      playerSave.position.x = playerState.x;
      playerSave.position.y = playerState.y;
      playerSave.position.z = playerState.z;
      playerSave.yaw = playerState.yaw;
      playerSave.pitch = playerState.pitch;
    }
  }

  private handleSelectHotbar(client: Client, raw: unknown): void {
    const sender = this.sessionToUser.get(client.sessionId);
    if (!sender || !this.canPlay(sender.userId)) return;
    const playerState = this.state.players.get(sender.userId);
    if (!playerState) return;

    if (
      !isRecord(raw) ||
      typeof raw.slot !== 'number' ||
      !Number.isInteger(raw.slot) ||
      raw.slot < 0 ||
      raw.slot >= GAME_CONFIG.HOTBAR_SIZE
    ) {
      return;
    }

    playerState.selectedHotbar = raw.slot;
    const playerSave = this.snapshot.players[sender.userId];
    if (playerSave) {
      playerSave.selectedHotbar = raw.slot;
    }
  }

  private handleUpdateAvatarDna(client: Client, raw: unknown): void {
    const sender = this.sessionToUser.get(client.sessionId);
    if (!sender || sender.accountCharacter) return;
    const playerState = this.state.players.get(sender.userId);
    if (!playerState) return;
    if (!isRecord(raw) || !isRecord(raw.avatarDna)) return;

    const dna = sanitizeAvatarDNA(raw.avatarDna);
    playerState.avatarDnaJson = JSON.stringify(dna);
    const playerSave = this.snapshot.players[sender.userId];
    if (playerSave) {
      playerSave.avatarDna = dna;
    }
  }

  override onJoin(client: Client, options?: unknown, auth?: RoomIdentity): void {
    if (!auth) {
      throw new ServerError(401, '缺少用户认证信息');
    }

    if (this.draining || this.hostReconnectUntil !== null) {
      throw new ServerError(503, '当前暂不能加入该房间');
    }
    if (this.state.players.has(auth.userId)) {
      throw new ServerError(409, '该账号已在当前房间中');
    }
    if (!this.state.hostUserId) {
      this.state.hostUserId = auth.userId;
    }
    const isHost = auth.userId === this.state.hostUserId;

    let playerSave = this.snapshot.players[auth.userId];
    if (!playerSave) {
      const occupants = [...this.state.players.values()].filter(player => player.life !== 'dead');
      playerSave = createInitialPlayerSave(auth.userId, auth.username, this.snapshot.constructs[0], occupants);
      this.snapshot.players[auth.userId] = playerSave;
      this.snapshot.updatedAt = Date.now();
    }

    playerSave.inventory = normalizeInventory(playerSave.inventory);
    if (playerSave.equipment !== undefined) playerSave.equipment = normalizeEquipment(playerSave.equipment);
    const validHotbar =
      Number.isInteger(playerSave.selectedHotbar) &&
      playerSave.selectedHotbar >= 0 &&
      playerSave.selectedHotbar < GAME_CONFIG.HOTBAR_SIZE
        ? playerSave.selectedHotbar
        : 0;
    playerSave.selectedHotbar = validHotbar;
    const dna = auth.accountCharacter ?? (
      isRecord(options) && isRecord(options.avatarDna)
        ? sanitizeAvatarDNA(options.avatarDna)
        : playerSave.avatarDna
          ? sanitizeAvatarDNA(playerSave.avatarDna)
          : structuredClone(DEFAULT_AVATAR_DNA)
    );
    playerSave.avatarDna = dna;

    const playerState = new PlayerRoomState();
    playerState.userId = auth.userId;
    playerState.username = auth.username;
    playerState.isHost = isHost;
    playerState.joinedAt = Date.now();
    playerState.x = playerSave.position.x;
    playerState.y = playerSave.position.y;
    playerState.z = playerSave.position.z;
    playerState.yaw = playerSave.yaw;
    playerState.pitch = playerSave.pitch;
    loadPlayerLife(playerState, playerSave);
    playerState.selectedHotbar = validHotbar;
    playerState.avatarDnaJson = JSON.stringify(dna);

    this.state.players.set(auth.userId, playerState);
    this.sessionToUser.set(client.sessionId, auth);
    this.userToClient.set(auth.userId, client);
    if (this.sessionToUser.size > 1) this.changeWorldPause(false);

    updateRoomPlayerCount(this.state.roomCode, this.userToClient.size);

    this.sendCurrentRoomInfo(client, auth.userId);

    this.broadcastSystemMessage(`${auth.username} 加入了海域`);
    this.sendSnapshotToHost('player_change');
  }

  private sendCurrentRoomInfo(client: Client, userId: string): void {
    const roomMeta: RoomMetaPayload = {
      roomCode: this.state.roomCode,
      roomId: this.roomId,
      hostUserId: this.state.hostUserId,
      worldId: this.state.worldId,
      worldName: this.state.worldName,
      worldSeed: this.state.worldSeed,
      clock: this.worldClock,
      raftConstruct: this.snapshot.constructs[0],
      raftMotion: this.snapshot.constructs[0] ? this.raftReaction.sample(this.snapshot.constructs[0]) : undefined,
      serverVersion: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
    };
    client.send(ServerMessage.ROOM_META, roomMeta);
    this.sendInventoryToClient(client, userId);
    client.send(ROOM_HOST_RECONNECTING, { until: this.hostReconnectUntil });
    const token = randomBytes(24).toString('base64url');
    this.resumeTickets.set(userId, token);
    client.send(ROOM_RESUME_TICKET, token);
  }

  /** Native matchmaking would accept only the bearer. Our HTTP route also requires the same authenticated account. */
  override checkReconnectionToken(_token: string): string {
    throw new ServerError(403, 'Authenticated room resume required');
  }

  public reserveAuthenticatedResume(userId: string, token: string): RoomResumeSeat | 'still-connected' | null {
    if (this.closingRoom) return null;
    const awaiting = this.disconnected.get(userId);
    const expected = this.resumeTickets.get(userId);
    if (!expected || expected.length !== token.length
      || !timingSafeEqual(Buffer.from(expected), Buffer.from(token))) return null;
    if (!awaiting || awaiting.until <= Date.now()) return awaiting ? null : 'still-connected';
    const sessionId = super.checkReconnectionToken(awaiting.token);
    if (!sessionId) return null;
    const { roomId, processId, name, publicAddress } = this.listing;
    return { sessionId, reconnectionToken: awaiting.token, room: { roomId, processId, name, publicAddress } };
  }

  override async onLeave(client: Client, consented: boolean): Promise<void> {
    const user = this.sessionToUser.get(client.sessionId);
    if (!user || this.userToClient.get(user.userId) !== client) return;
    const player = this.state.players.get(user.userId);
    if (player?.hookPhase) this.plasticHooks.cancel(player);

    const isHost = user.userId === this.state.hostUserId;
    const wasPaused = this.worldClock.pausedAtMs !== null;
    this.userToClient.delete(user.userId);
    this.lastFoodAt.delete(user.userId);
    this.lastMove.delete(user.userId);
    this.lastRaftImpact.delete(user.userId);
    updateRoomPlayerCount(this.state.roomCode, this.userToClient.size);

    if (!consented && !this.closingRoom && !this.draining) {
      const until = Date.now() + ROOM_RESUME_GRACE_SEC * 1000;
      this.disconnected.set(user.userId, { token: client._reconnectionToken, until });
      if (isHost) {
        this.hostReconnectUntil = until;
        this.changeWorldPause(true);
        this.broadcast(ROOM_HOST_RECONNECTING, { until });
      }
      try {
        const resumed = await this.allowReconnection(client, ROOM_RESUME_GRACE_SEC);
        if (this.closingRoom) return;
        this.userToClient.set(user.userId, resumed);
        if (isHost) {
          this.hostReconnectUntil = null;
          this.changeWorldPause(this.draining || (wasPaused && this.userToClient.size === 1));
          this.broadcast(ROOM_HOST_RECONNECTING, { until: null });
        }
        updateRoomPlayerCount(this.state.roomCode, this.userToClient.size);
        this.sendCurrentRoomInfo(resumed, user.userId);
        if (isHost) this.sendSnapshotToHost('player_change');
        return;
      } catch {
        // A temporary disconnect that outlasts the reserved seat becomes a real leave.
      } finally {
        this.disconnected.delete(user.userId);
      }
    }

    this.sessionToUser.delete(client.sessionId);
    this.resumeTickets.delete(user.userId);
    this.state.players.delete(user.userId);
    if (isHost && !this.closingRoom) {
      this.closingRoom = true;
      this.trySendSnapshot(client, 'host_leave');
      this.broadcastSystemMessage(`房主 ${user.username} 已离开，房间已关闭`);
      // Colyseus disconnect waits for its in-flight onLeave callbacks.
      void this.disconnect().catch(() => {});
      return;
    }
    if (!this.closingRoom) {
      this.broadcastSystemMessage(`${user.username} 离开了海域`);
      this.sendSnapshotToHost('player_change');
    }
  }

  override onDispose(): void {
    this.drainAck?.finish(false);
    unregisterRoomCheckpoint(this);
    if (this.hostedWorldKey && hostedWorlds.get(this.hostedWorldKey) === this.roomId) {
      hostedWorlds.delete(this.hostedWorldKey);
    }
    if (this.state?.roomCode) {
      unregisterRoom(this.state.roomCode);
    }
  }

  private sendInventoryToClient(client: Client, userId: string, pickedUp?: PickedUpItem[]): void {
    const playerSave = this.snapshot.players[userId];
    if (!playerSave) return;
    const payload: InventorySyncPayload = {
      slots: playerSave.inventory,
      selectedHotbar: playerSave.selectedHotbar,
      equipment: playerSave.equipment ?? {},
      ...(pickedUp ? { pickedUp } : {}),
    };
    try {
      client.send(ServerMessage.INVENTORY_SYNC, payload);
    } catch {
      // 忽略已断开连接的发送异常
    }
  }

  private sendSnapshotToHost(reason: SnapshotSyncPayload['reason']): void {
    if (this.draining || !this.state.hostUserId) return;
    const hostClient = this.userToClient.get(this.state.hostUserId);
    if (!hostClient) return;
    this.trySendSnapshot(hostClient, reason);
  }

  public async checkpointForShutdown(timeoutMs: number): Promise<boolean | null> {
    this.draining = true;
    this.changeWorldPause(true);
    const host = this.userToClient.get(this.state.hostUserId);
    if (!this.state.hostUserId) return null;
    const saved = host ? await new Promise<boolean>((resolve) => {
      const requestId = randomUUID();
      const key = { requestId, roomGeneration: this.roomId, revision: this.snapshotRevision + 1 };
      const finish = (success: boolean) => {
        if (this.drainAck?.key !== key) return;
        this.drainAck = null;
        clearTimeout(timer);
        resolve(success);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      this.drainAck = { key, finish };
      if (!this.trySendSnapshot(host, 'shutdown', requestId)) finish(false);
    }) : false;
    const update: ServerUpdatingPayload = { reason: 'restart', hostCheckpoint: saved ? 'saved' : 'unconfirmed' };
    this.broadcast(ServerMessage.SERVER_UPDATING, update);
    return saved;
  }

  private trySendSnapshot(client: Client, reason: SnapshotSyncPayload['reason'], requestId?: string): boolean {
    if (this.draining && reason !== 'shutdown') return false;
    this.snapshot.updatedAt = Date.now();
    this.snapshot.drops = [...this.state.drops.values()].map(saveWorldDrop);
    const flotsam: NonNullable<WorldSnapshot['flotsam']> = [];
    this.state.flotsam.forEach(({ x, z, vx, vz, kind, active, generation, respawnAt, emerging, surfaceOffset, passingShipId }) =>
      flotsam.push({ x, z, vx, vz, kind, active, generation, respawnAt, ...(emerging ? { emerging, surfaceOffset } : {}),
        ...(passingShipId ? { passingShipId } : {}) }));
    this.snapshot.flotsam = flotsam;
    this.snapshot.worldTimeMs = getRoomTimeMs(this.worldClock, this.snapshot.updatedAt);
    this.snapshot.dayOffsetSec = this.worldClock.dayOffsetSec ?? 0;
    this.snapshot.seasonEpochSec = this.worldClock.seasonEpochSec;
    const clockPhase = getOceanDay(getOceanTimeSec(this.snapshot.worldTimeMs), this.snapshot.worldSeed, this.snapshot.dayOffsetSec);
    this.snapshot.dayTime = (clockPhase + 0.75) % 1;
    const payload: SnapshotSyncPayload = {
      reason, roomGeneration: this.roomId, revision: ++this.snapshotRevision, requestId, snapshot: this.snapshot,
    };
    try {
      client.send(ServerMessage.SNAPSHOT_SYNC, payload);
      return true;
    } catch {
      return false;
    }
  }

  private sendSystemMessageToClient(client: Client, text: string): void {
    const message: ChatBroadcastPayload = {
      id: randomUUID(),
      userId: 'system',
      username: '系统',
      text,
      timestamp: Date.now(),
    };
    try {
      client.send(ServerMessage.CHAT_BROADCAST, message);
    } catch {
      // 忽略已断开连接的发送异常
    }
  }

  private broadcastSystemMessage(text: string): void {
    const message: ChatBroadcastPayload = {
      id: randomUUID(),
      userId: 'system',
      username: '系统',
      text,
      timestamp: Date.now(),
    };
    this.broadcast(ServerMessage.CHAT_BROADCAST, message);
  }
}
