import { useRaftBuildStore } from '../stores/raft-build-store.js';
import { getHudRaftBuildTarget } from './hud/raft-build-target.js';
import { useEffect, useRef, useState } from 'react';
import { GAME_CONFIG, type WorldSnapshot } from '@drift/shared';
import type { DriftSceneManager } from '../engine/scene-manager.js';
import { sendPlayerMove, sendWorldPaused } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useAvatarStore } from '../stores/avatar-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import type { OceanDebugState } from './OceanDebugPanel.js';
import { bindDebugCamera } from './bind-debug-camera.js';

/**
 * 全屏 100vw x 100vh Three.js 海洋、木筏与第一人称操控视口。
 * 支持主菜单、360° 动作预览室轨道检视、与游戏房间第一人称无缝切换。
 */
function syncOceanDebug(manager: DriftSceneManager, debug: OceanDebugState | null) {
  manager.setOceanPreview(debug?.controls ?? null);
  manager.setSplashCloseup(debug?.closeup ?? false);
  manager.setOceanProbe(debug?.probe ?? false);
  manager.setFlotsamSpawnPreview(debug?.spawn ?? null);
}

export function GameViewport({ avatarDebug, oceanDebug, developerTab, previewWorld = null }: { avatarDebug: boolean; oceanDebug: OceanDebugState | null; developerTab: string; previewWorld?: WorldSnapshot | null }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<DriftSceneManager | null>(null);
  const debugRef = useRef({ avatarDebug, oceanDebug });
  const menuWorldRef = useRef(previewWorld);
  useEffect(() => {
    menuWorldRef.current = previewWorld;
    managerRef.current?.setMenuWorld(previewWorld);
  }, [previewWorld]);
  const lastDropRequest = useRef(0);
  const restoredPoseRoomRef = useRef<string | null>(null);
  const appliedLife = useRef<{ room: string; epoch: number; life: string } | null>(null);
  const [fps, setFps] = useState<number>(60);

  const inRoom = useAppStore((s) => s.inRoom);
  const roomMeta = useAppStore((s) => s.roomMeta);
  const roomClock = useAppStore((s) => s.roomClock);
  const isHost = useAppStore((s) => s.isHost);
  const user = useAppStore((s) => s.user);
  const activeSnapshot = useAppStore((s) => s.activeSnapshot);
  const roomConstruct = useAppStore((s) => s.roomConstruct);
  const firstConstruct = roomConstruct ?? activeSnapshot?.constructs[0];
  const players = useAppStore((s) => s.players);
  const paused = useAppStore((s) => s.paused);
  const localLife = players.find(player => player.userId === user?.id)?.life ?? 'alive';
  const inventoryOpen = useAppStore((s) => s.inventoryOpen);
  const activeModal = useAppStore((s) => s.activeModal);
  const chatOpen = useAppStore((s) => s.chatOpen);

  const avatarDna = useAvatarStore((s) => s.dna);
  const previewAction = useAvatarStore((s) => s.previewAction);
  const terrainMode = useAvatarStore((s) => s.terrainMode);
  const previewSpeed = useAvatarStore((s) => s.previewSpeed);
  const previewPaused = useAvatarStore((s) => s.previewPaused);
  const previewHeldItemId = useAvatarStore((s) => s.previewHeldItemId);
  const gripAngle = useAvatarStore((s) => s.gripAngle);
  const orbitYaw = useAvatarStore((s) => s.orbitYaw);
  const orbitPitch = useAvatarStore((s) => s.orbitPitch);
  const orbitDistance = useAvatarStore((s) => s.orbitDistance);
  const stepTrigger = useAvatarStore((s) => s.stepTrigger);

  const settings = useSettingsStore((s) => s.settings);
  const studioActive = avatarDebug;
  const debugActive = studioActive || oceanDebug !== null;
  const spawnFlight = oceanDebug?.spawn.flight ?? false;
  useEffect(() => {
    // Entering flight is an explicit handoff from the panel to the scene.
    if (spawnFlight) containerRef.current?.focus({ preventScroll: true });
  }, [spawnFlight]);
  useEffect(() => {
    const view = containerRef.current;
    if (debugActive && view) return bindDebugCamera(view, () => managerRef.current, () => debugRef.current.oceanDebug?.spawn.flight ?? false);
  }, [debugActive, developerTab]);
  useEffect(() => {
    debugRef.current = { avatarDebug, oceanDebug };
    const manager = managerRef.current;
    if (!manager) return;
    syncOceanDebug(manager, oceanDebug);
    const drop = oceanDebug?.drop;
    if (drop && drop.id !== lastDropRequest.current) {
      lastDropRequest.current = drop.id;
      manager.demoOceanSplash(drop.spec);
    }
  }, [avatarDebug, oceanDebug]);

  // 懒加载并初始化 Three.js 场景管理器
  useEffect(() => {
    let disposed = false;
    const container = containerRef.current;
    if (!container) return undefined;

    void import('../engine/scene-manager.js').then(({ DriftSceneManager: SceneMgr }) => {
      if (disposed || !containerRef.current) return;
      const currentSettings = useSettingsStore.getState().settings;
      const mgr = new SceneMgr(containerRef.current, {
        fov: currentSettings.graphics.fov,
        quality: currentSettings.graphics.quality,
      });
      managerRef.current = mgr;

      const state = useAppStore.getState();
      const avatarState = useAvatarStore.getState();
      mgr.applyUserSettings(currentSettings);
      mgr.setLocalUserId(state.user?.id ?? null);
      mgr.setMenuAvatarDNA(avatarState.dna);
      mgr.setMenuWorld(menuWorldRef.current);
      mgr.setStudioConfig({
        action: avatarState.previewAction,
        terrainMode: avatarState.terrainMode,
        speed: avatarState.previewSpeed,
        paused: avatarState.previewPaused,
        heldItemId: avatarState.previewHeldItemId,
        gripAngle: avatarState.gripAngle,
        orbitYaw: avatarState.orbitYaw,
        orbitPitch: avatarState.orbitPitch,
        orbitDistance: avatarState.orbitDistance,
      });
      mgr.setOnAnimDebug((debug) => {
        useAvatarStore.getState().setAnimDebug(debug);
      });

      let wasLocked = false;
      mgr.setOnPointerLockChange((locked) => {
        const current = useAppStore.getState();
        current.setPointerLocked(locked);
        if (
          wasLocked &&
          !locked &&
          current.inRoom &&
          !current.players.some(p => p.userId === current.user?.id && p.life !== 'alive') &&
          current.isHost &&
          current.players.length === 1 &&
          !current.chatOpen &&
          !current.inventoryOpen &&
          current.activeModal === 'none'
        ) {
          current.setPaused(true);
        }
        wasLocked = locked;
      });
      mgr.setOnHudUpdate((hud) => {
        useAppStore.getState().setTelemetry(hud);
      });
      mgr.setOnFocusedDropChange((drop) => {
        useAppStore.getState().setFocusedDrop(drop);
      });
      mgr.setMode(
        debugRef.current.avatarDebug ? 'studio' : state.inRoom ? 'room' : 'menu',
      );
      syncOceanDebug(mgr, debugRef.current.oceanDebug);
      const pendingDrop = debugRef.current.oceanDebug?.drop;
      if (pendingDrop && pendingDrop.id !== lastDropRequest.current) {
        lastDropRequest.current = pendingDrop.id;
        mgr.demoOceanSplash(pendingDrop.spec);
      }
      mgr.setWorldClock(state.roomClock);
      if (state.inRoom) mgr.setEnvironmentSeed(state.roomMeta?.worldSeed ?? state.activeSnapshot?.worldSeed ?? 0);
      const firstConstruct = state.roomConstruct ?? state.activeSnapshot?.constructs[0];
      if (firstConstruct) {
        mgr.setConstruct(firstConstruct);
        mgr.setRaftMotion(state.raftMotion);
      }
      mgr.setPlayers(state.players);
      const local = state.players.find(p => p.userId === state.user?.id);
      if (state.inRoom && state.roomMeta && local) {
        mgr.setInitialLocalPose(local);
        restoredPoseRoomRef.current = state.roomMeta.roomId;
        appliedLife.current = { room: state.roomMeta.roomId, epoch: local.lifeEpoch, life: local.life };
        mgr.setLocalLifeBlocked(local.life !== 'alive');
      }
      mgr.setWorldDrops(state.worldDrops);
      mgr.setFlotsam(state.flotsam);
      const held = state.inventory[state.selectedHotbar];
      mgr.setLocalHeldItem(held?.itemId ?? null, held?.compassTarget);
      mgr.setInputEnabled(
        state.inRoom && local?.life !== 'dead' && local?.life !== 'downed' &&
          !state.paused && state.roomClock?.pausedAtMs == null &&
          !state.inventoryOpen &&
          state.activeModal === 'none' &&
          !state.chatOpen,
      );
      window.requestAnimationFrame(() => {
        if (!disposed) window.dispatchEvent(new Event('drift:scene-ready'));
      });
    });

    return () => {
      disposed = true;
      managerRef.current?.dispose();
      managerRef.current = null;
    };
  }, []);

  useEffect(() => {
    managerRef.current?.setWorldClock(roomClock);
  }, [roomClock]);

  useEffect(() => {
    if (inRoom && isHost && roomMeta) sendWorldPaused(paused && players.length === 1);
  }, [inRoom, isHost, roomMeta, paused, players.length]);

  useEffect(() => {
    if (!inRoom) return;
    const pauseSinglePlayer = () => {
      const state = useAppStore.getState();
      if (state.inRoom && state.isHost && state.players.length === 1 && !state.paused
          && !state.players.some(p => p.userId === state.user?.id && p.life !== 'alive')) {
        state.setPaused(true);
      }
    };
    const handleVisibilityChange = () => {
      if (document.hidden) pauseSinglePlayer();
    };
    window.addEventListener('blur', pauseSinglePlayer);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', pauseSinglePlayer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [inRoom]);

  // 同步当前登录用户 ID
  useEffect(() => {
    managerRef.current?.setLocalUserId(user?.id ?? null);
  }, [user?.id]);

  // 切换主菜单 / 动作预览室 / 房间第一人称模式
  useEffect(() => {
    const mgr = managerRef.current;
    if (!mgr) return;
    mgr.setMode(studioActive ? 'studio' : inRoom ? 'room' : 'menu');
    if (!inRoom) {
      restoredPoseRoomRef.current = null;
      mgr.exitPointerLock();
    }
  }, [inRoom, studioActive]);

  // 同步本地角色外观 DNA 到主菜单/预览室角色
  useEffect(() => {
    managerRef.current?.setMenuAvatarDNA(avatarDna);
  }, [avatarDna]);

  // 同步动作预览室配置
  useEffect(() => {
    managerRef.current?.setStudioConfig({
      action: previewAction,
      terrainMode,
      speed: previewSpeed,
      paused: previewPaused,
      heldItemId: previewHeldItemId,
      gripAngle,
      orbitYaw,
      orbitPitch,
      orbitDistance,
    });
  }, [
    gripAngle,
    orbitDistance,
    orbitPitch,
    orbitYaw,
    previewAction,
    previewHeldItemId,
    previewPaused,
    previewSpeed,
    terrainMode,
  ]);

  // 单帧步进
  useEffect(() => {
    if (stepTrigger > 0) {
      managerRef.current?.stepStudioFrame(0.05);
    }
  }, [stepTrigger]);

  useEffect(() => {
    const update = () => {
      const state = useAppStore.getState();
      const select = useRaftBuildStore.getState();
      const active = state.inRoom && state.pointerLocked && !state.paused && !state.chatOpen && !state.inventoryOpen &&
        state.activeModal === 'none' && !state.roomRecovery && !select.open;
      managerRef.current?.setBuildPreview(active ? getHudRaftBuildTarget(state, select.mode, select.rotation) : null);
    };
    const app = useAppStore.subscribe((state, previous) => {
      if (state.telemetry === previous.telemetry && state.players === previous.players && state.inventory === previous.inventory &&
          state.selectedHotbar === previous.selectedHotbar && state.roomConstruct === previous.roomConstruct &&
          state.raftMotion === previous.raftMotion && state.pointerLocked === previous.pointerLocked &&
          state.focusedDrop === previous.focusedDrop && state.inRoom === previous.inRoom && state.roomRecovery === previous.roomRecovery &&
          state.paused === previous.paused && state.activeModal === previous.activeModal &&
          state.chatOpen === previous.chatOpen && state.inventoryOpen === previous.inventoryOpen) return;
      update();
    });
    const build = useRaftBuildStore.subscribe(update);
    update();
    return () => { app(); build(); };
  }, []);

  // 同步当前木筏结构
  useEffect(() => {
    if (inRoom) managerRef.current?.setEnvironmentSeed(roomMeta?.worldSeed ?? activeSnapshot?.worldSeed ?? 0);
    if (firstConstruct) {
      managerRef.current?.setConstruct(firstConstruct);
    }
  }, [firstConstruct, inRoom, roomMeta?.worldSeed, activeSnapshot?.worldSeed]);

  // 同步在线玩家列表，并在刚进入房间拿到服务端初始位姿时恢复本地存档坐标与快捷栏
  useEffect(() => {
    const mgr = managerRef.current;
    if (!mgr) return;
    mgr.setPlayers(players);

    if (!inRoom || !user || !roomMeta) {
      restoredPoseRoomRef.current = null;
      appliedLife.current = null;
      mgr.setLocalLifeBlocked(false);
      return;
    }
    const me = players.find(p => p.userId === user.id);
    if (!me) return;
    const transition = appliedLife.current;
    const newRoom = restoredPoseRoomRef.current !== roomMeta.roomId;
    if (newRoom || transition?.epoch !== me.lifeEpoch || transition?.life !== me.life || me.carriedBy) {
      mgr.setInitialLocalPose(me);
    }
    if (newRoom) {
      restoredPoseRoomRef.current = roomMeta.roomId;
      useAppStore.getState().setSelectedHotbar(me.selectedHotbar);
    }
    mgr.setLocalLifeBlocked(me.life !== 'alive');
    appliedLife.current = { room: roomMeta.roomId, epoch: me.lifeEpoch, life: me.life };
  }, [inRoom, players, roomMeta, user]);

  // 同步全部用户设置
  useEffect(() => {
    const mgr = managerRef.current;
    if (!mgr) return;
    mgr.applyUserSettings(settings);
  }, [settings]);

  // 漂浮物与掉落物同步
  useEffect(
    () =>
      useAppStore.subscribe((state, prev) => {
        if (state.raftMotion !== prev.raftMotion) managerRef.current?.setRaftMotion(state.inRoom ? state.raftMotion : null);
        if (state.worldDrops !== prev.worldDrops) managerRef.current?.setWorldDrops(state.worldDrops);
        if (state.flotsam !== prev.flotsam) managerRef.current?.setFlotsam(state.flotsam);
      }),
    [],
  );

  useEffect(() => {
    const handAction = (action: 'pickup' | 'interact') => (event: Event) => {
      const contact = (event as CustomEvent<() => void>).detail;
      if (typeof contact === 'function' && managerRef.current?.playLocalHandAction(action, contact)) {
        event.preventDefault();
      }
    };
    const pickup = handAction('pickup');
    const interact = handAction('interact');
    window.addEventListener('drift:hand-pickup', pickup);
    window.addEventListener('drift:hand-interact', interact);
    return () => {
      window.removeEventListener('drift:hand-pickup', pickup);
      window.removeEventListener('drift:hand-interact', interact);
    };
  }, []);

  // The selected inventory item drives the local avatar hand, not the camera.
  useEffect(() => useAppStore.subscribe((state, previous) => {
    const selected = state.inventory[state.selectedHotbar];
    const prior = previous.inventory[previous.selectedHotbar];
    if (selected?.itemId === prior?.itemId && selected?.compassTarget === prior?.compassTarget) return;
    const removed = state.selectedHotbar === previous.selectedHotbar && Boolean(prior) && !selected;
    managerRef.current?.setLocalHeldItem(selected?.itemId ?? null, selected?.compassTarget, removed);
  }), []);

  // 控制输入开关与暂停/背包/弹窗时的 Pointer Lock 释放
  useEffect(() => {
    const mgr = managerRef.current;
    if (!mgr) return;
    const lockAllowed = inRoom && localLife === 'alive' && !paused && !inventoryOpen && activeModal === 'none' && !chatOpen;
    mgr.setInputEnabled(lockAllowed && roomClock?.pausedAtMs == null);
    if (!lockAllowed) {
      mgr.exitPointerLock();
    }
  }, [activeModal, chatOpen, inRoom, inventoryOpen, paused, roomClock, localLife]);

  // 响应暂停菜单「继续漂流」请求 Pointer Lock
  useEffect(() => {
    const handleRequestLock = () => {
      const state = useAppStore.getState();
      if (
        state.inRoom && !state.players.some(p => p.userId === state.user?.id && p.life !== 'alive') &&
        !state.paused &&
        !state.inventoryOpen &&
        state.activeModal === 'none' &&
        !state.chatOpen
      ) {
        managerRef.current?.requestPointerLock();
      }
    };
    window.addEventListener('drift:request-pointer-lock', handleRequestLock);
    return () => {
      window.removeEventListener('drift:request-pointer-lock', handleRequestLock);
    };
  }, []);

  // 20Hz 上报本地玩家位姿到服务端
  useEffect(() => {
    if (!inRoom) return undefined;
    const intervalMs = Math.round(1000 / GAME_CONFIG.SERVER_TICK_RATE);
    const timer = window.setInterval(() => {
      const pose = managerRef.current?.getLocalNetworkPose();
      const applied = appliedLife.current;
      if (pose && applied?.life === 'alive') {
        sendPlayerMove({ ...pose, lifeEpoch: applied.epoch });
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [inRoom]);

  // FPS 监控
  useEffect(() => {
    if (!settings.graphics.showFps) return undefined;
    let frames = 0;
    let lastTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      frames += 1;
      if (now - lastTime >= 500) {
        setFps(Math.round((frames * 1000) / (now - lastTime)));
        frames = 0;
        lastTime = now;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [settings.graphics.showFps]);

  function handleCanvasClick(): void {
    const state = useAppStore.getState();
    if (
      state.inRoom &&
      !state.paused &&
      !state.inventoryOpen &&
      state.activeModal === 'none' &&
      !state.chatOpen
    ) {
      managerRef.current?.requestPointerLock();
    }
  }

  return (
    <>
      <div
        ref={containerRef}
        className={`game-viewport ${inRoom || debugActive ? 'is-interactive' : ''} ${debugActive ? 'is-debug-camera' : ''}`}
        onClick={handleCanvasClick}
        tabIndex={debugActive ? -1 : undefined}
      />
      <div className="viewport-vignette" aria-hidden="true" />
      {settings.graphics.showFps && <div className="fps-badge">{fps} FPS</div>}
    </>
  );
}
