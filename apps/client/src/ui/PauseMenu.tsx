import { useState } from 'react';
import { leaveCurrentRoom, requestManualSave } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { formatTimestamp } from './format.js';
import { CopyIcon, LogOutIcon, PlayIcon, SaveIcon, SettingsIcon, UsersIcon } from './icons.js';
import { DxHints, DxPanel, DxRule } from './kit/index.js';

/** ESC 暂停菜单：与主界面统一风格；房间码与船员列表只在这里出现。 */
export function PauseMenu() {
  const roomMeta = useAppStore((s) => s.roomMeta);
  const players = useAppStore((s) => s.players);
  const lastSavedAt = useAppStore((s) => s.lastSavedAt);
  const isHost = useAppStore((s) => s.isHost);
  const user = useAppStore((s) => s.user);
  const setPaused = useAppStore((s) => s.setPaused);
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const setNotice = useAppStore((s) => s.setNotice);
  const [leaving, setLeaving] = useState(false);

  async function handleCopyCode(): Promise<void> {
    if (!roomMeta?.roomCode) return;
    try {
      await navigator.clipboard.writeText(roomMeta.roomCode);
      setNotice(`已复制房间码 ${roomMeta.roomCode}`);
    } catch {
      setNotice(`房间码：${roomMeta.roomCode}`);
    }
  }

  async function handleLeave(): Promise<void> {
    setLeaving(true);
    try {
      await leaveCurrentRoom();
    } finally {
      setLeaving(false);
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
      aria-label="游戏暂停菜单"
    >
      <div />

      <div className="dx-stage-body">
        <section className="dx-menu-col">
          <div className="dx-pause-head">
            <span className="dx-label">DRIFT · 已暂停</span>
            <h2 className="dx-title">{roomMeta?.worldName ?? '漂流海域'}</h2>
            <p className="dx-pause-world">种子 {roomMeta?.worldSeed ?? '—'}</p>
            <DxRule />
          </div>

          <nav className="dx-nav" aria-label="暂停菜单">
            <button
              type="button"
              className="dx-nav-item dx-nav-item--primary"
              onClick={handleResume}
            >
              <span className="dx-nav-icon"><PlayIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>继续漂流</strong>
              </span>
            </button>

            {isHost && (
              <button
                type="button"
                className="dx-nav-item"
                onClick={requestManualSave}
              >
                <span className="dx-nav-icon"><SaveIcon size={17} /></span>
                <span className="dx-nav-text">
                  <strong>立即保存本地存档</strong>
                  <small>
                    上次落盘：{lastSavedAt ? formatTimestamp(lastSavedAt) : '等待同步'}
                  </small>
                </span>
              </button>
            )}

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('studio')}
            >
              <span className="dx-nav-icon"><UsersIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>动作与角色预览</strong>
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item"
              onClick={() => setActiveModal('settings')}
            >
              <span className="dx-nav-icon"><SettingsIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>游戏设置与键位</strong>
              </span>
            </button>

            <button
              type="button"
              className="dx-nav-item dx-nav-item--danger"
              disabled={leaving}
              onClick={() => void handleLeave()}
            >
              <span className="dx-nav-icon"><LogOutIcon size={17} /></span>
              <span className="dx-nav-text">
                <strong>{leaving ? '正在保存并退房…' : '返回主菜单'}</strong>
                <small>{isHost ? '房主退房前将自动落盘存档' : '离开当前好友木筏'}</small>
              </span>
            </button>
          </nav>
        </section>

        <aside className="dx-crew-aside">
          <DxPanel eyebrow="联机航程" title={`在线船员 (${players.length})`}>
            <div className="dx-code-block">
              <div>
                <span className="dx-code-label">联机房间码</span>
                <strong className="dx-code-value">{roomMeta?.roomCode ?? '------'}</strong>
              </div>
              <button
                type="button"
                className="dx-ghost-btn"
                onClick={() => void handleCopyCode()}
              >
                <CopyIcon size={13} />
                复制
              </button>
            </div>

            <ul className="dx-crew-list">
              {players.map((p) => (
                <li key={p.sessionId} className="dx-crew-row">
                  <span>
                    {p.username}
                    {user && p.userId === user.id && <span className="dx-crew-self">(我)</span>}
                  </span>
                  {p.isHost && <span className="dx-crew-host">船长 ◆</span>}
                </li>
              ))}
            </ul>
          </DxPanel>
        </aside>
      </div>

      <footer className="dx-stage-footer">
        <DxHints items={[['Escape', '返回游戏']]} />
      </footer>
    </div>
  );
}
