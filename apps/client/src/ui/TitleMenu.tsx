import { getLanguage, t } from '../i18n/language.js';
import { APP_VERSION, PROTOCOL_VERSION } from '@drift/shared';
import { clearStoredToken } from '../net/api.js';
import { cancelRoomRecovery, createHostedRoom, joinRoomByCode } from '../net/room-client.js';
import { readRecentPlay } from '../storage/recent-play.js';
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

  const lastPlay = user ? readRecentPlay(user.id) : null;
  const lastWorld = (lastPlay?.kind === 'world' ? worlds.find((world) => world.worldId === lastPlay.worldId) : null) ?? worlds[0];
  const lastRoom = lastPlay?.kind === 'room' ? lastPlay : null;
  const canContinue = Boolean(lastRoom || lastWorld);

  async function handleContinue(): Promise<void> {
    if (!token || !user) {
      setActiveModal('auth');
      return;
    }
    if (lastRoom) {
      await joinRoomByCode(token, lastRoom.roomCode, useAvatarStore.getState().dna);
      return;
    }
    if (!lastWorld) {
      setActiveModal('worlds');
      return;
    }
    await createHostedRoom(token, lastWorld, useAvatarStore.getState().dna);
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
    cancelRoomRecovery();
    clearStoredToken();
    logout();
    setNotice(t("已退出登录"));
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
            <span>{authLoading ? t("正在连接账号…") : t("登录 / 注册")}</span>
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
            <button
              type="button"
              className="dx-nav-item dx-nav-item--primary"
              disabled={connecting || authLoading}
              onClick={() => void handleContinue()}
            >
              <span className="dx-nav-icon"><PlayIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{connecting ? t("正在进入…") : canContinue ? t("继续游玩") : t("开始游戏")}</strong>
                {lastRoom ? <small>{lastRoom.worldName} · {t("好友房间")}</small> : lastWorld ? (
                  <small>{lastWorld.name} · {formatTimestamp(lastWorld.updatedAt)}</small>
                ) : null}
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              disabled={authLoading}
              onClick={handleOpenWorlds}
            >
              <span className="dx-nav-icon"><CompassIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{t("选择世界")}</strong>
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
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('character')}
            >
              <span className="dx-nav-icon"><UserIcon size={17} /></span>
              <span className="dx-nav-text"><strong>{t('角色外观')}</strong></span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('settings')}
            >
              <span className="dx-nav-icon"><SettingsIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{t("游戏设置")}</strong>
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
