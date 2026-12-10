import { APP_VERSION, PROTOCOL_VERSION } from '@drift/shared';
import { clearStoredToken } from '../net/api.js';
import { createHostedRoom } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useAvatarStore } from '../stores/avatar-store.js';
import { formatTimestamp } from './format.js';
import {
  CompassIcon,
  LogOutIcon,
  PlayIcon,
  SettingsIcon,
  UserIcon,
  UsersIcon,
} from './icons.js';

export function TitleMenu() {
  const token = useAppStore((s) => s.token);
  const user = useAppStore((s) => s.user);
  const authLoading = useAppStore((s) => s.authLoading);
  const worlds = useAppStore((s) => s.worlds);
  const connecting = useAppStore((s) => s.connecting);
  const versionReport = useAppStore((s) => s.versionReport);

  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const logout = useAppStore((s) => s.logout);
  const setNotice = useAppStore((s) => s.setNotice);

  const latestWorld = worlds[0] ?? null;

  async function handleContinue(): Promise<void> {
    if (!token || !user) {
      setActiveModal('auth');
      return;
    }
    if (!latestWorld) {
      setActiveModal('worlds');
      return;
    }
    await createHostedRoom(token, latestWorld, useAvatarStore.getState().dna);
  }

  function handleOpenWorlds(): void {
    if (!token || !user) {
      setActiveModal('auth');
      return;
    }
    setActiveModal('worlds');
  }

  function handleOpenJoin(): void {
    if (!token || !user) {
      setActiveModal('auth');
      return;
    }
    setActiveModal('join');
  }

  function handleLogout(): void {
    clearStoredToken();
    logout();
    setNotice('已退出当前海员账号');
  }

  return (
    <main className="dx-stage dx-stage--title">
      <header className="dx-topbar">
        {user ? (
          <div className="dx-sailor">
            <UserIcon size={15} />
            <span className="dx-sailor-name">{user.username}</span>
            <span className="dx-sailor-sep" aria-hidden="true" />
            <button
              type="button"
              className="dx-sailor-logout"
              aria-label="退出登录"
              title="切换 / 退出账号"
              onClick={handleLogout}
            >
              <LogOutIcon size={14} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="dx-sailor dx-sailor--action"
            disabled={authLoading}
            onClick={() => setActiveModal('auth')}
          >
            <UserIcon size={15} />
            <span>{authLoading ? '正在连接账号…' : '海员登录 / 注册'}</span>
          </button>
        )}
      </header>

      <div className="dx-stage-body">
        <section className="dx-menu-col" aria-label="游戏主菜单">
          <div>
            <h1 className="dx-brand-cn">浮木</h1>
            <div className="dx-brand-sub">
              <i className="dx-brand-diamond" aria-hidden="true" />
              <span>DRIFT</span>
            </div>
          </div>

          <nav className="dx-nav" aria-label="主导航">
            {user && latestWorld ? (
              <button
                type="button"
                className="dx-nav-item dx-nav-item--primary"
                disabled={connecting || authLoading}
                onClick={() => void handleContinue()}
              >
                <span className="dx-nav-icon"><PlayIcon size={17} /></span>
                <span className="dx-nav-text">
                  <strong>{connecting ? '正在启航…' : '继续漂流'}</strong>
                  <small>
                    {latestWorld.name} · {formatTimestamp(latestWorld.updatedAt)}
                  </small>
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="dx-nav-item dx-nav-item--primary"
                disabled={connecting || authLoading}
                onClick={user ? handleOpenWorlds : () => setActiveModal('auth')}
              >
                <span className="dx-nav-icon"><PlayIcon size={17} /></span>
                <span className="dx-nav-text">
                  <strong>{user ? '开始新漂流' : '登船开始'}</strong>
                  <small>{user ? '创建你的第一块 2×2 浮木' : '登录后即可创建或加入木筏'}</small>
                </span>
              </button>
            )}

            <button
              type="button"
              className="dx-nav-item"
              disabled={authLoading}
              onClick={handleOpenWorlds}
            >
              <span className="dx-nav-icon"><CompassIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>选择 / 新建世界</strong>
                <small>本地存档 {worlds.length} 个 · 支持导入导出</small>
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              disabled={authLoading}
              onClick={handleOpenJoin}
            >
              <span className="dx-nav-icon"><UsersIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>加入好友房间</strong>
                <small>输入 6 位房间码登上好友木筏</small>
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('studio')}
            >
              <span className="dx-nav-icon"><UserIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>动作与角色预览</strong>
                <small>检视跑、跳、下蹲与游泳状态</small>
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('settings')}
            >
              <span className="dx-nav-icon"><SettingsIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>游戏设置</strong>
                <small>控制灵敏度、键位、画质与版本</small>
              </span>
            </button>
          </nav>
        </section>
      </div>

      <footer className="dx-stage-footer">
        <span />
        <button
          type="button"
          className="dx-version"
          onClick={() => setActiveModal('settings')}
          title="查看版本与缓存详情"
        >
          <span
            className={`dx-dot${versionReport?.offline ? ' is-offline' : ''}`}
            aria-hidden="true"
          />
          <span>
            v{APP_VERSION} · 协议 v{PROTOCOL_VERSION}
          </span>
        </button>
      </footer>
    </main>
  );
}
