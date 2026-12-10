import { useEffect } from 'react';
import { canUseLocalDevLogin, clearStoredToken, fetchMe, getStoredToken, loginLocalDev } from './net/api.js';
import { listWorlds } from './storage/world-db.js';
import { useAppStore } from './stores/app-store.js';
import { ActionStudioDrawer } from './ui/ActionStudioDrawer.js';
import { GameHud } from './ui/GameHud.js';
import { AuthModal, JoinRoomModal, WorldsModal } from './ui/GameModals.js';
import { GameViewport } from './ui/GameViewport.js';
import { SettingsModal } from './ui/SettingsModal.js';
import { TitleMenu } from './ui/TitleMenu.js';
import { CloseIcon } from './ui/icons.js';

export function App() {
  const inRoom = useAppStore((s) => s.inRoom);
  const activeModal = useAppStore((s) => s.activeModal);
  const error = useAppStore((s) => s.error);
  const notice = useAppStore((s) => s.notice);

  const setAuth = useAppStore((s) => s.setAuth);
  const setAuthLoading = useAppStore((s) => s.setAuthLoading);
  const setWorlds = useAppStore((s) => s.setWorlds);
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const setPaused = useAppStore((s) => s.setPaused);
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
          } catch {
            if (cancelled) return;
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
    return () => {
      cancelled = true;
    };
  }, [setAuth, setAuthLoading, setWorlds]);

  // 全局 ESC 控制：优先关闭弹窗，其次在游戏内切换暂停菜单
  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.code !== 'Escape') return;
      const state = useAppStore.getState();
      if (state.activeModal !== 'none') {
        event.preventDefault();
        state.setActiveModal('none');
        return;
      }
      if (state.inventoryOpen) {
        event.preventDefault();
        state.setInventoryOpen(false);
        return;
      }
      if (state.inRoom) {
        event.preventDefault();
        state.setPaused(!state.paused);
      }
    };

    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  // Notice 自动消失
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(timer);
  }, [notice, setNotice]);

  return (
    <div className="game-shell">
      {/* 底层全屏 3D 动态海面与随浪起伏木筏 */}
      <GameViewport />

      {/* 游戏主菜单 或 游戏内 HUD（进入动作预览室时隐藏主菜单避免遮挡角色） */}
      {inRoom ? <GameHud /> : activeModal !== 'studio' && <TitleMenu />}

      {/* 统一二级浮层弹窗 */}
      {activeModal === 'auth' && <AuthModal onClose={() => setActiveModal('none')} />}
      {activeModal === 'worlds' && <WorldsModal onClose={() => setActiveModal('none')} />}
      {activeModal === 'join' && <JoinRoomModal onClose={() => setActiveModal('none')} />}
      {activeModal === 'settings' && (
        <SettingsModal onClose={() => setActiveModal('none')} />
      )}
      {activeModal === 'studio' && (
        <ActionStudioDrawer onClose={() => setActiveModal('none')} />
      )}

      {/* 右上角轻提示 Toast */}
      {(error || notice) && (
        <div className="toast-stack" role="status" aria-live="polite">
          {error && (
            <div className="toast toast--error">
              <span>{error}</span>
              <button
                type="button"
                className="toast-close"
                aria-label="关闭错误提示"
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
                aria-label="关闭通知"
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
