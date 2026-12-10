import { useRaftBuildStore } from '../stores/raft-build-store.js';
import { getHudRaftBuildTarget } from './hud/raft-build-target.js';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { GAME_CONFIG, type WorldSnapshot } from '@drift/shared';
import type { DriftSceneManager } from '../engine/scene-manager.js';
import { sendPlayerMove, sendWorldPaused } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useAvatarStore } from '../stores/avatar-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import type { OceanDebugState } from './OceanDebugPanel.js';

/**
 * 全屏 100vw x 100vh Three.js 海洋、木筏与第一人称操控视口。
 * 支持主菜单、360° 动作预览室轨道检视、与游戏房间第一人称无缝切换。
 */
function syncOceanDebug(manager: DriftSceneManager, debug: OceanDebugState | null) {
  manager.setOceanPreview(debug?.controls ?? null);
  manager.setSplashCloseup(debug?.closeup ?? false);
  manager.setOceanProbe(debug?.probe ?? false);
}

export function GameViewport({ avatarDebug, oceanDebug, previewWorld = null }: { avatarDebug: boolean; oceanDebug: OceanDebugState | null; previewWorld?: WorldSnapshot | null }) {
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
  const dragRef = useRef<{ id: number; x: number; y: number } | null>(null);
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
  const inventoryOpen = useAppStore((s) => s.inventoryOpen);
  const activeModal = useAppStore((s) => s.activeModal);
  const chatOpen = useAppStore((s) => s.chatOpen);
  const inventory = useAppStore((s) => s.inventory);
  const selectedHotbar = useAppStore((s) => s.selectedHotbar);
  const heldItemId = inventory[selectedHotbar]?.itemId ?? null;

  const avatarDna = useAvatarStore((s) => s.dna);
  const previewAction = useAvatarStore((s) => s.previewAction);
  const terrainMode = useAvatarStore((s) => s.terrainMode);
  const previewSpeed = useAvatarStore((s) => s.previewSpeed);
  const previewPaused = useAvatarStore((s) => s.previewPaused);
  const previewHeldItemId = useAvatarStore((s) => s.previewHeldItemId);
  const orbitYaw = useAvatarStore((s) => s.orbitYaw);
  const orbitPitch = useAvatarStore((s) => s.orbitPitch);
  const orbitDistance = useAvatarStore((s) => s.orbitDistance);
  const stepTrigger = useAvatarStore((s) => s.stepTrigger);

  const settings = useSettingsStore((s) => s.settings);
  const studioActive = avatarDebug;
  const debugActive = studioActive || oceanDebug !== null;
  useEffect(() => {
    const view = containerRef.current;
    if (!debugActive || !view) return;
    const release = () => {
      managerRef.current?.releaseDebugCameraKeys();
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag && view.hasPointerCapture(drag.id)) view.releasePointerCapture(drag.id);
    };
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
          (e.target instanceof HTMLElement && (e.target.isContentEditable ||
            e.target.closest('input, textarea, select, [role="textbox"], [role="combobox"]')))) return;
      if (e.code === 'KeyR') {
        if (!e.repeat) managerRef.current?.resetDebugCamera();
        e.preventDefault();
      } else if (managerRef.current?.setDebugCameraKey(e.code, true)) e.preventDefault();
    };
    const up = (e: KeyboardEvent) => { managerRef.current?.setDebugCameraKey(e.code, false); };
    const wheel = (e: globalThis.WheelEvent) => {
      if (e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      managerRef.current?.zoomDebugCamera(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.clientHeight : 1));
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    view.addEventListener('wheel', wheel, { passive: false });
    return () => {
      release();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
      view.removeEventListener('wheel', wheel);
    };
  }, [debugActive, studioActive]);
  useEffect(() => {
    debugRef.current = { avatarDebug, oceanDebug };
    const manager = managerRef.current;
    if (!manager) return;
    syncOceanDebug(manager, oceanDebug);
    const drop = oceanDebug?.drop;
    if (drop && drop.id !== lastDropRequest.current) {
      lastDropRequest.current = drop.id;
      manager.demoOceanSplash(drop.material);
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
        mgr.demoOceanSplash(pendingDrop.material);
      }
      mgr.setWorldClock(state.roomClock);
      if (state.inRoom) mgr.setEnvironmentSeed(state.roomMeta?.worldSeed ?? state.activeSnapshot?.worldSeed ?? 0);
      const firstConstruct = state.roomConstruct ?? state.activeSnapshot?.constructs[0];
      if (firstConstruct) {
        mgr.setConstruct(firstConstruct);
        mgr.setRaftMotion(state.raftMotion);
      }
      mgr.setPlayers(state.players);
      mgr.setWorldDrops(state.worldDrops);
      mgr.setFlotsam(state.flotsam);
      mgr.setLocalHeldItem(state.inventory[state.selectedHotbar]?.itemId ?? null);
      mgr.setInputEnabled(
        state.inRoom &&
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
      if (state.inRoom && state.isHost && state.players.length === 1 && !state.paused) {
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
      orbitYaw,
      orbitPitch,
      orbitDistance,
    });
  }, [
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
        state.activeModal === 'none' && !state.focusedDrop && !state.roomRecovery && !select.open;
      managerRef.current?.setBuildPreview(active ? getHudRaftBuildTarget(state, select.mode, select.rotation) : null);
    };
    const app = useAppStore.subscribe((state, previous) => {
      if (state.players === previous.players && state.inventory === previous.inventory &&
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

    if (inRoom && user && roomMeta && restoredPoseRoomRef.current !== roomMeta.roomId) {
      const me = players.find((p) => p.userId === user.id);
      if (me) {
        restoredPoseRoomRef.current = roomMeta.roomId;
        mgr.setInitialLocalPose({
          x: me.x,
          y: me.y,
          z: me.z,
          yaw: me.yaw,
          pitch: me.pitch,
        });
        useAppStore.getState().setSelectedHotbar(me.selectedHotbar);
      }
    }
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

  // 同步当前快捷栏手持物品到第一人称（仅显示物品本身）
  useEffect(() => {
    managerRef.current?.setLocalHeldItem(heldItemId);
  }, [heldItemId]);

  // 控制输入开关与暂停/背包/弹窗时的 Pointer Lock 释放
  useEffect(() => {
    const mgr = managerRef.current;
    if (!mgr) return;
    const lockAllowed = inRoom && !paused && !inventoryOpen && activeModal === 'none' && !chatOpen;
    mgr.setInputEnabled(lockAllowed && roomClock?.pausedAtMs == null);
    if (!lockAllowed) {
      mgr.exitPointerLock();
    }
  }, [activeModal, chatOpen, inRoom, inventoryOpen, paused, roomClock]);

  // 响应暂停菜单「继续漂流」请求 Pointer Lock
  useEffect(() => {
    const handleRequestLock = () => {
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
      if (pose) {
        sendPlayerMove(pose);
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

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (!debugActive || dragRef.current ||
        (event.button !== 0 && event.button !== 2)) return;
    event.preventDefault();
    if (document.activeElement instanceof HTMLElement &&
        document.activeElement.closest('input, textarea, select, [contenteditable]')) document.activeElement.blur();
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!debugActive || !drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    managerRef.current?.rotateDebugCamera(dx, dy);
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>): void {
    if (dragRef.current?.id !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return (
    <>
      <div
        ref={containerRef}
        className={`game-viewport ${inRoom || debugActive ? 'is-interactive' : ''} ${debugActive ? 'is-orbit' : ''}`}
        onClick={handleCanvasClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        onContextMenu={(event) => { if (debugActive) event.preventDefault(); }}
      />
      <div className="viewport-vignette" aria-hidden="true" />
      {settings.graphics.showFps && <div className="fps-badge">{fps} FPS</div>}
    </>
  );
}
