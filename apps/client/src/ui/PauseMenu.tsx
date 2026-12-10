import { t } from '../i18n/language.js';
import { useState } from 'react';
import { getLastRoomCheckpoint, leaveCurrentRoom, requestManualSave } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { formatTimestamp } from './format.js';
import { CopyIcon, LogOutIcon, PlayIcon, SaveIcon, SettingsIcon, UsersIcon } from './icons.js';
import { DxHints, DxPanel, DxRule } from './kit/index.js';

/** ESC 暂停菜单：与主界面统一风格；房间码与船员列表只在这里出现。 */
export function PauseMenu() {
  const roomMeta = useAppStore((s) => s.roomMeta);
  const worldPaused = useAppStore((s) => s.roomClock?.pausedAtMs != null);
  const players = useAppStore((s) => s.players);
  const lastSavedAt = useAppStore((s) => s.lastSavedAt);
  const isHost = useAppStore((s) => s.isHost);
  const user = useAppStore((s) => s.user);
  const setPaused = useAppStore((s) => s.setPaused);
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const setNotice = useAppStore((s) => s.setNotice);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleCopyCode(): Promise<void> {
    if (!roomMeta?.roomCode) return;
    try {
      await navigator.clipboard.writeText(roomMeta.roomCode);
      setNotice(t("已复制房间码 {0}", roomMeta.roomCode));
    } catch {
      setNotice(t("房间码：{0}", roomMeta.roomCode));
    }
  }

  async function handleLeave(): Promise<void> {
    setLeaving(true);
    try {
      const left = await leaveCurrentRoom();
      const checkpoint = getLastRoomCheckpoint();
      if (!left && checkpoint.recent && checkpoint.lastSavedAt !== null &&
          window.confirm(t("没能保存最新进度。仍要退出并使用 {0} 的存档吗？", formatTimestamp(checkpoint.lastSavedAt)))) {
        await leaveCurrentRoom({ allowLastCheckpoint: true });
      }
    } finally {
      setLeaving(false);
    }
  }

  async function handleSave(): Promise<void> {
    setSaving(true);
    try {
      await requestManualSave();
    } finally {
      setSaving(false);
    }
  }

  function handleResume(): void {
    setPaused(false);
    window.dispatchEvent(new CustomEvent('drift:request-pointer-lock'));
  }

  return (
    <div
      className="dx-stage dx-stage--pause"
      role="dialog"
      aria-modal="true"
      aria-label={t("游戏暂停菜单")}
    >
      <div />

      <div className="dx-stage-body">
        <section className="dx-menu-col">
          <div className="dx-pause-head">
            <span className="dx-label">
              {worldPaused ? t('游戏已暂停') : t('暂停菜单')}
            </span>
            <h2 className="dx-title">{roomMeta?.worldName ?? t('漂流海域')}</h2>
            <DxRule />
          </div>

          <nav className="dx-nav" aria-label={t("暂停菜单")}>
            <button
              type="button"
              className="dx-nav-item dx-nav-item--primary"
              onClick={handleResume}
            >
              <span className="dx-nav-icon"><PlayIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{t("继续游戏")}</strong>
              </span>
            </button>

            {isHost && (
              <button
                type="button"
                className="dx-nav-item"
                disabled={saving || leaving}
                onClick={() => void handleSave()}
              >
                <span className="dx-nav-icon"><SaveIcon size={17} /></span>
                <span className="dx-nav-text">
                  <strong>{saving ? t("正在保存…") : t("保存游戏")}</strong>
                  <small>{t('上次落盘：{0}', lastSavedAt ? formatTimestamp(lastSavedAt) : t('等待同步'))}
                  </small>
                </span>
              </button>
            )}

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

            <button
              type="button"
              className="dx-nav-item dx-nav-item--danger"
              disabled={leaving || saving}
              onClick={() => void handleLeave()}
            >
              <span className="dx-nav-icon"><LogOutIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{leaving ? t("正在保存并退房…") : t("返回主菜单")}</strong>
                <small>{isHost ? t("房主退房前将自动落盘存档") : t("离开当前好友木筏")}</small>
              </span>
            </button>
          </nav>
        </section>

        <aside className="dx-crew-aside">
          <DxPanel eyebrow={t("多人游戏")} title={t("在线船员 ({0})", players.length)}>
            <div className="dx-code-block">
              <div>
                <span className="dx-code-label">{t("房间码")}</span>
                <strong className="dx-code-value">{roomMeta?.roomCode ?? '------'}</strong>
              </div>
              <button
                type="button"
                className="dx-ghost-btn"
                onClick={() => void handleCopyCode()}
              >
                <CopyIcon size={13} />{t("复制")}</button>
            </div>

            <ul className="dx-crew-list">
              {players.map((p) => (
                <li key={p.sessionId} className="dx-crew-row">
                  <span>
                    {p.userId === 'drift-local-developer' ? t('本地海员') : p.username}
                    {user && p.userId === user.id && <span className="dx-crew-self">{t("(我)")}</span>}
                  </span>
                  {p.isHost && <span className="dx-crew-host">{t("船长 ◆")}</span>}
                </li>
              ))}
            </ul>
          </DxPanel>
        </aside>
      </div>

      <footer className="dx-stage-footer">
        <DxHints items={[['Escape', t("返回游戏")]]} />
      </footer>
    </div>
  );
}
