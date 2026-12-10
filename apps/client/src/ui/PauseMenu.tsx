import { t } from '../i18n/language.js';
import { getOceanCalendar, getOceanTimeSec, getRoomTimeMs, OCEAN_SEASON_LABELS } from '@drift/shared';
import { useEffect, useState } from 'react';
import { getLastRoomCheckpoint, leaveCurrentRoom, requestManualSave } from '../net/room-client.js';
import { resumeGameplay } from './resume-gameplay.js';
import { useAppStore } from '../stores/app-store.js';
import { formatTimestamp } from './format.js';
import { CopyIcon, LogOutIcon, PlayIcon, SaveIcon, SettingsIcon, UsersIcon } from './icons.js';
import { DxHints, DxPanel, DxRule } from './kit/index.js';

/** ESC 暂停菜单：与主界面统一风格；房间码与船员列表只在这里出现。 */
export function PauseMenu() {
  const roomMeta = useAppStore((s) => s.roomMeta);
  const clock = useAppStore((s) => s.roomClock);
  const worldPaused = clock?.pausedAtMs != null;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!clock || worldPaused) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [clock, worldPaused]);
  const calendar = clock?.seasonEpochSec !== undefined
    ? getOceanCalendar(getOceanTimeSec(getRoomTimeMs(clock, now)), clock.seasonEpochSec) : null;
  const clockLabel = calendar ? [Math.floor(calendar.hour), Math.floor(calendar.hour * 60) % 60]
    .map(part => String(part).padStart(2, '0')).join(':') : '';
  const players = useAppStore((s) => s.players);
  const lastSavedAt = useAppStore((s) => s.lastSavedAt);
  const isHost = useAppStore((s) => s.isHost);
  const user = useAppStore((s) => s.user);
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
            {calendar && <p className="dx-world-calendar">{t('{0} · {1} 月 {2} 日 · {3}', t(OCEAN_SEASON_LABELS[calendar.season]),
              calendar.month, calendar.day, clockLabel)}</p>}
            <DxRule />
          </div>

          <nav className="dx-nav" aria-label={t("暂停菜单")}>
            <button
              type="button"
              className="dx-nav-item dx-nav-item--primary"
              onClick={resumeGameplay}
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
          <DxPanel title={t("在线玩家 ({0})", players.length)}>
            <div className="dx-code-block">
              <div>
                <span className="dx-code-label">{t("房间码")}</span>
                <strong className="dx-code-value">{roomMeta?.roomCode ?? '------'}</strong>
              </div>
              <button
                type="button"
                className="dx-ghost-btn"
                disabled={!roomMeta?.roomCode}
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
                  {p.isHost && <span className="dx-crew-host">{t("房主")}</span>}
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
