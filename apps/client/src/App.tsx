import { getLanguage, subscribeLanguage, t } from './i18n/language.js';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuthSession } from './use-auth-session.js';
import { resumeLastRoom } from './net/room-client.js';
import { RoomRecoveryNotice } from './ui/RoomRecoveryNotice.js';
import { verifyClientVersion } from './net/version.js';
import { listWorlds } from './storage/world-db.js';
import { useAppStore } from './stores/app-store.js';
import { ActionStudioDrawer, type DeveloperTab } from './ui/ActionStudioDrawer.js';
import { DEFAULT_OCEAN_DEBUG, type OceanDebugState } from './ui/OceanDebugPanel.js';
import { useAccountCharacterStore } from './stores/account-character-store.js';
import { CharacterEditor } from './ui/CharacterEditor.js';
import { GameHud } from './ui/GameHud.js';
import { PickupNotices } from './ui/hud/PickupNotices.js';
import { AuthModal, JoinRoomModal, WorldsModal } from './ui/GameModals.js';
import { GameViewport } from './ui/GameViewport.js';
import { SettingsModal } from './ui/SettingsModal.js';
import { TitleMenu } from './ui/TitleMenu.js';
import { resumeGameplay } from './ui/resume-gameplay.js';
import { CloseIcon } from './ui/icons.js';

export function App() {
  useSyncExternalStore(subscribeLanguage, getLanguage);
  const [worldsLoaded, setWorldsLoaded] = useState(false);
  const [worldPreviewId, setWorldPreviewId] = useState<string | null>(null);
  const [developerTab, setDeveloperTab] = useState<DeveloperTab>('ocean');
  const [oceanDebug, setOceanDebug] = useState<OceanDebugState>(DEFAULT_OCEAN_DEBUG);
  const token = useAppStore((s) => s.token);
  const userId = useAppStore((s) => s.user?.id);
  const inRoom = useAppStore((s) => s.inRoom);
  const activeModal = useAppStore((s) => s.activeModal);
  const worlds = useAppStore((s) => s.worlds);
  const selectedWorld = worlds.find((world) => world.worldId === worldPreviewId) ?? worlds[0] ?? null;
  const previewWorld = inRoom ? null : activeModal === 'worlds' ? selectedWorld
    : activeModal === 'none' ? worlds[0] ?? null : null;
  const error = useAppStore((s) => s.error);
  const notice = useAppStore((s) => s.notice);

  const setVersionReport = useAppStore((s) => s.setVersionReport);
  const setWorlds = useAppStore((s) => s.setWorlds);
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const setError = useAppStore((s) => s.setError);
  const setNotice = useAppStore((s) => s.setNotice);

  const gui = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const overlay = gui.current!;
    const fit = () => {
      const { width, height } = overlay.parentElement!.getBoundingClientRect();
      overlay.style.setProperty('--gui-scale', String(Math.min(1, width / 960, height / 540)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(overlay.parentElement!);
    return () => observer.disconnect();
  }, []);

  useAuthSession();

  useEffect(() => {
    void useAccountCharacterStore.getState().load(userId ?? null, useAppStore.getState().token);
  }, [userId]);

  useEffect(() => {
    let cancelled = false;
    void listWorlds().then((localWorlds) => {
      if (!cancelled) setWorlds(localWorlds);
    }).catch(() => {}).finally(() => {
      if (!cancelled) setWorldsLoaded(true);
    });
    return () => { cancelled = true; };
  }, [setWorlds]);

  useEffect(() => {
    if (token && userId) void resumeLastRoom();
  }, [token, userId]);

  // 全局 ESC 控制：优先关闭弹窗，其次在游戏内切换暂停菜单
  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.code !== 'Escape' || event.repeat || event.defaultPrevented) return;
      const state = useAppStore.getState();
      if (state.players.some(p => p.userId === state.user?.id && p.life !== 'alive')) return;
      if (state.activeModal !== 'none') {
        event.preventDefault();
        state.setActiveModal(state.activeModal === 'studio' ? 'settings' : 'none');
        return;
      }
      if (state.inRoom && state.paused) {
        event.preventDefault();
        resumeGameplay();
        return;
      }
      if (state.inventoryOpen) {
        event.preventDefault();
        state.setInventoryOpen(false);
        return;
      }
      if (state.inRoom) {
        event.preventDefault();
        state.setPaused(true);
      }
    };

    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  useEffect(() => {
    if (activeModal !== 'worlds') setWorldPreviewId(null);
  }, [activeModal]);

  useEffect(() => {
    let disposed = false;
    let last = '';
    let reported = '';
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== 'visible') return;
      checking = true;
      try {
        const report = await verifyClientVersion();
        if (disposed) return;
        const candidate = report.check.needsUpdate
          ? report.availableBuildId ?? [report.server?.appVersion, report.server?.protocolVersion, report.server?.assetVersion].join('/')
          : '';
        // Static index and manifest are published together, but may briefly straddle a request.
        if (candidate && candidate === last && candidate !== reported) {
          reported = candidate;
          setVersionReport(report);
          setNotice(useAppStore.getState().inRoom
            ? t('更新已就绪，返回主菜单后安装。')
            : t('有可用更新'));
        } else if (!candidate && !report.offline) {
          setVersionReport(report);
        }
        last = candidate;
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void check(), 45_000);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [setNotice, setVersionReport]);

  // Notice 自动消失
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(timer);
  }, [notice, setNotice]);

  return (
    <div className="game-shell">
      {/* 底层全屏 3D 动态海面与随浪起伏木筏 */}
      {(worldsLoaded || inRoom) && <GameViewport developerTab={developerTab} previewWorld={previewWorld} avatarDebug={activeModal === 'studio' && developerTab !== 'ocean'}
        oceanDebug={activeModal === 'studio' && developerTab === 'ocean' ? oceanDebug : null} />}

      <div className="game-gui" ref={gui}>
        {/* 游戏主菜单 或 游戏内 HUD（进入动作预览室时隐藏主菜单避免遮挡角色） */}
        {inRoom ? <GameHud /> : activeModal === 'none' && <TitleMenu />}

        {/* 统一二级浮层弹窗 */}
        {activeModal === 'character' && !inRoom && <CharacterEditor onClose={() => setActiveModal('none')} />}
        {activeModal === 'auth' && <AuthModal onClose={() => setActiveModal('none')} />}
        {activeModal === 'worlds' && <WorldsModal previewWorldId={selectedWorld?.worldId ?? null} onPreview={setWorldPreviewId}
          onClose={() => { setWorldPreviewId(null); setActiveModal('none'); }} />}
        {activeModal === 'join' && <JoinRoomModal onClose={() => setActiveModal('none')} />}
        {activeModal === 'settings' && (
          <SettingsModal onClose={() => setActiveModal('none')} onOpenDeveloper={() => {
            setDeveloperTab('ocean');
            setActiveModal('studio');
          }} />
        )}
        {activeModal === 'studio' && (
          <ActionStudioDrawer tab={developerTab} onTabChange={setDeveloperTab} ocean={oceanDebug}
            onOceanChange={setOceanDebug} onClose={() => setActiveModal('settings')} />
        )}

        <RoomRecoveryNotice />

        {/* 右上角轻提示 Toast */}
        {(error || notice) && (
          <div className="toast-stack" data-inventory-safe role="status" aria-live="polite">
            {error && (
              <div className="toast toast--error">
                <span>{error}</span>
                <button
                  type="button"
                  className="toast-close"
                  aria-label={t("关闭错误提示")}
                  onClick={() => setError(null)}
                >
                  <CloseIcon size={14} />
                </button>
              </div>
            )}
            {notice && (
              <div className="toast toast--notice">
                <span>{notice}</span>
                <button
                  type="button"
                  className="toast-close"
                  aria-label={t("关闭通知")}
                  onClick={() => setNotice(null)}
                >
                  <CloseIcon size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {inRoom && <PickupNotices />}
    </div>
  );
}
