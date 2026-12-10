import { useEffect } from 'react';
import { showLoadingScreen } from './loading-screen.js';
import { t } from '../i18n/language.js';
import { cancelRoomRecovery, reopenRecoveredWorld } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';

export function RoomRecoveryNotice() {
  const recovery = useAppStore((state) => state.roomRecovery);
  const inRoom = useAppStore((state) => state.inRoom);
  const open = useAppStore((state) => state.setActiveModal);
  const connecting = useAppStore((state) => state.connecting);
  const reconnecting = recovery?.phase === 'reconnecting';
  useEffect(() => {
    if (!reconnecting) return;
    const text = t('连接断开了，正在尝试回到原房间…');
    const screen = showLoadingScreen(text);
    screen.phase(text, { label: t('取消重连'), run: cancelRoomRecovery });
    return () => screen.dismiss();
  }, [reconnecting]);

  if (!recovery || recovery.phase === 'reconnecting') return null;

  if (recovery.phase === 'host-wait') {
    return <aside className="room-recovery toast toast--notice" role="status">{t('房主掉线了。游戏已暂停，正在等待房主回来。')}</aside>;
  }

  const { identity, phase } = recovery;
  const text = phase === 'auth' ? t('登录已过期。重新登录后可以尝试恢复。')
    : phase === 'update' ? t('当前版本不能恢复这个房间，请先检查更新。')
    : phase === 'restart' && inRoom
      ? t('服务器即将重启，正在关闭房间。')
    : phase === 'restart'
      ? identity.isHost ? (recovery.checkpoint === 'saved'
        ? t('原房间因更新已关闭。新版本就绪后，可以从已保存的世界重新开房。')
        : t('原房间因更新已关闭。最后一次保存未确认，可从最近成功保存的版本重新开房。'))
      : t('原房间因更新已关闭，请等房主发新的房间码。')
    : identity.isHost
      ? t('原房间无法恢复。你可以从最近成功保存的版本重新开房。')
      : t('原房间无法恢复，请联系房主获取新的房间码。');

  return (
    <aside className="room-recovery toast toast--notice" role="status" aria-live="polite">
      <span>{text}</span>
      {(phase === 'unavailable' || (phase === 'restart' && !inRoom)) && identity.isHost && (
        <button type="button" className="boot-action" disabled={connecting}
          onClick={() => void reopenRecoveredWorld(identity)}>{t('从最近存档重新开房')}</button>
      )}
      {phase === 'auth' && (
        <button type="button" className="boot-action" onClick={() => open('auth')}>{t('重新登录')}</button>
      )}
      {phase === 'update' && (
        <button type="button" className="boot-action" onClick={() => open('settings')}>{t('打开设置')}</button>
      )}
      {!(phase === 'restart' && inRoom) && (
        <button type="button" className="boot-action" onClick={cancelRoomRecovery}>
          {t('关闭')}
        </button>
      )}
    </aside>
  );
}
