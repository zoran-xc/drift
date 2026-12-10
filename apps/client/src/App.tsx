import { getLanguage, subscribeLanguage, t } from './i18n/language.js';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { canUseLocalDevLogin, clearStoredToken, fetchMe, HttpError, getStoredToken, loginLocalDev } from './net/api.js';
import { resumeLastRoom } from './net/room-client.js';
import { RoomRecoveryNotice } from './ui/RoomRecoveryNotice.js';
import { verifyClientVersion } from './net/version.js';
import { listWorlds } from './storage/world-db.js';
import { useAppStore } from './stores/app-store.js';
import { ActionStudioDrawer, type DeveloperTab } from './ui/ActionStudioDrawer.js';
import { DEFAULT_OCEAN_DEBUG, type OceanDebugState } from './ui/OceanDebugPanel.js';
import { GameHud } from './ui/GameHud.js';
import { AuthModal, JoinRoomModal, WorldsModal } from './ui/GameModals.js';
import { GameViewport } from './ui/GameViewport.js';
import { SettingsModal } from './ui/SettingsModal.js';
import { TitleMenu } from './ui/TitleMenu.js';
import { resumeGameplay } from './ui/resume-gameplay.js';
import { CloseIcon } from './ui/icons.js';

export function App() {
  useSyncExternalStore(subscribeLanguage, getLanguage);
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

  const setAuth = useAppStore((s) => s.setAuth);
  const setAuthLoading = useAppStore((s) => s.setAuthLoading);
  const setVersionReport = useAppStore((s) => s.setVersionReport);
  const setWorlds = useAppStore((s) => s.setWorlds);
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const setError = useAppStore((s) => s.setError);
  const setNotice = useAppStore((s) => s.setNotice);

  // 启动时静默恢复会话 + 读取本机 IndexedDB 存档列表
  useEffect(() => {
    let cancelled = false;

    async function bootstrapSession(): Promise<void> {
      const savedToken = getStoredToken();
      const localDev = canUseLocalDevLogin();
      if (!savedToken && !localDev) return;

      setAuthLoading(true);
      try {
        if (savedToken) {
          try {
            const { user } = await fetchMe(savedToken);
            if (!cancelled) setAuth(savedToken, user);
            return;
          } catch (error) {
            if (cancelled || !(error instanceof HttpError) || error.status !== 401) return;
            clearStoredToken();
          }
        }
        if (localDev) {
          const { token, user } = await loginLocalDev();
          if (!cancelled) setAuth(token, user);
        }
      } catch {
        // 无本地开发服务时仍可用普通账号登录。
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }

    void listWorlds().then((localWorlds) => {
      if (!cancelled) setWorlds(localWorlds);
    }).catch(() => {});
    void bootstrapSession();
    const retrySession = () => { if (!useAppStore.getState().user) void bootstrapSession(); };
    window.addEventListener('online', retrySession);
    return () => {
      cancelled = true;
      window.removeEventListener('online', retrySession);
    };
  }, [setAuth, setAuthLoading, setWorlds]);

  useEffect(() => {
    if (token && userId) void resumeLastRoom();
  }, [token, userId]);

  // 全局 ESC 控制：优先关闭弹窗，其次在游戏内切换暂停菜单
  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.code !== 'Escape' || event.repeat || event.defaultPrevented) return;
      const state = useAppStore.getState();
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
      <GameViewport previewWorld={previewWorld} avatarDebug={activeModal === 'studio' && developerTab !== 'ocean'}
        oceanDebug={activeModal === 'studio' && developerTab === 'ocean' ? oceanDebug : null} />

      {/* 游戏主菜单 或 游戏内 HUD（进入动作预览室时隐藏主菜单避免遮挡角色） */}
      {inRoom ? <GameHud /> : (activeModal === 'none' || activeModal === 'auth') && <TitleMenu />}

      {/* 统一二级浮层弹窗 */}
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
        <div className="toast-stack" role="status" aria-live="polite">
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
  );
}
