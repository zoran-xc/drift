import { getLanguage, t } from '../i18n/language.js';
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
    setNotice(t("已退出当前海员账号"));
  }

  return (
    <main className="dx-stage dx-stage--title">
      <header className="dx-topbar">
        {user ? (
          <div className="dx-sailor">
            <UserIcon size={15} />
            <span className="dx-sailor-name">{user.id === 'drift-local-developer' ? t('本地海员') : user.username}</span>
            <span className="dx-sailor-sep" aria-hidden="true" />
            <button
              type="button"
              className="dx-sailor-logout"
              aria-label={t("退出登录")}
              title={t("切换 / 退出账号")}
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
            <span>{authLoading ? t("正在连接账号…") : t("海员登录 / 注册")}</span>
          </button>
        )}
      </header>

      <div className="dx-stage-body">
        <section className="dx-menu-col" aria-label={t("游戏主菜单")}>
          <div>
            <h1 className="dx-brand-cn">{t("浮木")}</h1>
            {getLanguage() === 'zh-CN' && (<div className="dx-brand-sub">
              <i className="dx-brand-diamond" aria-hidden="true" />
              <span>DRIFT</span>
            </div>)}
          </div>

          <nav className="dx-nav" aria-label={t("主导航")}>
            {user && latestWorld ? (
              <button
                type="button"
                className="dx-nav-item dx-nav-item--primary"
                disabled={connecting || authLoading}
                onClick={() => void handleContinue()}
              >
                <span className="dx-nav-icon"><PlayIcon size={17} /></span>
                <span className="dx-nav-text">
                  <strong>{connecting ? t("正在启航…") : t("继续漂流")}</strong>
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
                  <strong>{user ? t("开始新漂流") : t("登船开始")}</strong>
                  <small>{user ? t("创建你的第一块 2×2 浮木") : t("登录后即可创建或加入木筏")}</small>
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
                <strong>{t("选择 / 新建世界")}</strong>
                <small>{t('本地存档 {0} 个 · 支持导入导出', worlds.length)}</small>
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
                <strong>{t("加入好友房间")}</strong>
                <small>{t("输入 6 位房间码登上好友木筏")}</small>
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('settings')}
            >
              <span className="dx-nav-icon"><SettingsIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{t("游戏设置")}</strong>
                <small>{t("控制灵敏度、键位、画质与版本")}</small>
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
          title={t("查看版本与缓存详情")}
        >
          <span
            className={`dx-dot${versionReport?.offline ? ' is-offline' : ''}`}
            aria-hidden="true"
          />
          <span>
            {t('v{0} · 协议 v{1}', APP_VERSION, PROTOCOL_VERSION)}
          </span>
        </button>
      </footer>
    </main>
  );
}
